// @vitest-environment node
// End-to-end scheduled task in isolation: the same chain server.ts builds, with every external part
// replaced by an in-process stand-in (memory schedule store instead of Upstash, a memory lease
// instead of Redis, a scripted model instead of NVIDIA, SQLite in memory with a random key).
// command boundary → store → worker → lease guard → result delivery → agent executor → encrypted
// task result → notification label. No network, no quota.
import {describe,expect,it} from 'vitest';
import {randomBytes,randomUUID} from 'node:crypto';
import {createTaskScheduleStore} from './task-schedule-store.ts';
import {createScheduleCommandBoundary} from './schedule-command-boundary.ts';
import {createScheduleWorker} from './schedule-worker.ts';
import {createScheduleExecutionRuntime} from './schedule-execution-runtime.ts';
import {createScheduleResultDelivery} from './schedule-result-delivery.ts';
import {createScheduledAgentExecutor} from './scheduled-agent-executor.ts';
import {createTaskResults} from './task-results.ts';
import {openHafizeDb} from './hafize-db.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {checkLabel} from '../public/typed/task-notifications.ts';

const agent={id:'a1',name:'A',description:'d',toolPolicy:{default:'deny' as const,allow:[],deny:[],approvalRequired:[]}};
const registry={schemaVersion:1 as const,defaultAgent:'a1',agents:[agent],policy:{externalWritesRequireApproval:true as const,secretsNeverEnterAgentContext:true as const,sharedTraceIdRequired:true as const}};
const owner=(subject:string)=>({authenticated:true as const,subject});

function memoryLease(){
  const held=new Map<string,string>(),done=new Set<string>();
  return {held,done,lease:{
    leaseMs:5000,
    acquire:async(id:string)=>done.has(id)?{status:'completed' as const}:held.has(id)?{status:'busy' as const,retryAt:new Date(Date.now()+60_000).toISOString()}:(held.set(id,randomUUID()),{status:'acquired' as const,fence:held.get(id)!}),
    renew:async({scheduleId,fence}:{scheduleId:string;fence:string})=>({status:held.get(scheduleId)===fence?'renewed':'stale'}),
    complete:async({scheduleId,fence}:{scheduleId:string;fence:string})=>{if(held.get(scheduleId)!==fence)return{status:'stale'};held.delete(scheduleId);done.add(scheduleId);return{status:'completed'};},
    release:async({scheduleId,fence}:{scheduleId:string;fence:string})=>{if(held.get(scheduleId)!==fence)return{status:'stale'};held.delete(scheduleId);return{status:'released'};}
  }};
}

function pipeline(model:(payload:unknown)=>Promise<unknown>,clock:{t:number}){
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});
  const results=createTaskResults({db,cipherFor:id=>crypto.forOwner(id)});
  const store=createTaskScheduleStore({now:()=>new Date(clock.t)});
  const commands=createScheduleCommandBoundary({store,registry,createTraceId:()=>randomUUID()});
  const executor=createScheduledAgentExecutor({registry,model:'test/model',complete:async payload=>model(payload)});
  const delivery=createScheduleResultDelivery({results,execute:input=>executor.executeAgentTask(input as never)});
  const {lease,held,done}=memoryLease();
  const runtime=createScheduleExecutionRuntime({executor:{configured:true,executeAgentTask:input=>delivery.run(input as never)},lease,renewIntervalMs:1000});
  const worker=createScheduleWorker({store,registry,executeAgentTask:runtime.executeAgentTask,now:()=>new Date(clock.t),retryDelayMs:60_000});
  return {db,results,store,commands,worker,held,done};
}
const answer=(content:string)=>({choices:[{message:{role:'assistant',content},finish_reason:'stop'}]});

describe('scheduled task end to end (isolated)',()=>{
  it('runs a due task once, stores the encrypted result for its owner and labels it honestly',async()=>{
    const clock={t:Date.parse('2026-12-16T05:00:00Z')};let calls=0;
    const p=pipeline(async()=>{calls++;return answer('Bugünkü özet: üç toplantı var.');},clock);
    const created=await p.commands.create({principal:owner('alice'),input:{agentId:'a1',task:'Günlük özet hazırla',runAt:'2026-12-16T06:00:00Z'}});
    expect(created).toMatchObject({ok:true,schedule:{status:'scheduled'}});
    // Not due yet: nothing runs.
    expect((await p.worker.runDue()).claimed).toBe(0);
    clock.t=Date.parse('2026-12-16T06:00:01Z');
    const run=await p.worker.runDue();
    expect(run.claimed).toBe(1);expect(calls).toBe(1);
    const list=await p.commands.list({principal:owner('alice')});
    expect(list).toMatchObject({ok:true,schedules:[{status:'completed'}]});
    const stored=p.results.list('alice');
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ok:true,task:'Günlük özet hazırla',content:expect.stringContaining('üç toplantı')});
    expect(stored[0]!.check).toMatchObject({state:'answer_only'});
    expect(checkLabel(stored[0] as never)).toContain('Yalnız model yanıtı');
    expect(checkLabel(stored[0] as never)).not.toContain('doğrulandı');
    // The encrypted body never holds the answer in plain text.
    const raw=JSON.stringify(p.db.prepare('SELECT * FROM task_results').all());
    expect(raw).not.toContain('üç toplantı');
    // Another owner sees nothing, and running again neither repeats the task nor duplicates the result.
    expect(p.results.list('bob')).toEqual([]);
    expect((await p.worker.runDue()).claimed).toBe(0);
    expect(calls).toBe(1);expect(p.results.list('alice')).toHaveLength(1);
    expect(p.held.size).toBe(0);
    p.db.close();
  });

  it('retries a failing model, then records one failure after the last attempt',async()=>{
    const clock={t:Date.parse('2026-12-16T05:00:00Z')};let calls=0;
    const p=pipeline(async()=>{calls++;throw new Error('upstream 503');},clock);
    await p.commands.create({principal:owner('alice'),input:{agentId:'a1',task:'Haber özeti',runAt:'2026-12-16T05:00:00Z',maxAttempts:2}});
    const first=await p.worker.runDue();
    expect(first.results[0]).toMatchObject({ok:false,retryScheduled:true});
    expect(p.results.list('alice')).toEqual([]);
    clock.t+=61_000;
    const second=await p.worker.runDue();
    expect(second.claimed).toBe(1);expect(calls).toBe(2);
    const stored=p.results.list('alice');
    expect(stored).toHaveLength(1);expect(stored[0]).toMatchObject({ok:false});
    expect((await p.commands.list({principal:owner('alice')}))).toMatchObject({schedules:[{status:'failed'}]});
    p.db.close();
  });

  it('does not run a cancelled task and keeps owners apart when cancelling',async()=>{
    const clock={t:Date.parse('2026-12-16T05:00:00Z')};let calls=0;
    const p=pipeline(async()=>{calls++;return answer('x');},clock);
    const created=await p.commands.create({principal:owner('alice'),input:{agentId:'a1',task:'Hatırlatma',runAt:'2026-12-16T05:30:00Z'}});
    const id=(created as {schedule:{scheduleId:string}}).schedule.scheduleId;
    expect(await p.commands.cancel({principal:owner('bob'),scheduleId:id})).toMatchObject({ok:false,error:'SCHEDULE_NOT_FOUND'});
    expect(await p.commands.cancel({principal:owner('alice'),scheduleId:id})).toMatchObject({ok:true,schedule:{status:'cancelled'}});
    clock.t=Date.parse('2026-12-16T06:00:00Z');
    expect((await p.worker.runDue()).claimed).toBe(0);
    expect(calls).toBe(0);expect(p.results.list('alice')).toEqual([]);
    p.db.close();
  });

  it('refuses a task that carries a plaintext credential before it is stored',async()=>{
    const clock={t:Date.parse('2026-12-16T05:00:00Z')};
    const p=pipeline(async()=>answer('x'),clock);
    expect(await p.commands.create({principal:owner('alice'),input:{agentId:'a1',task:'NVIDIA_API_KEY=nvapi-abcdefghijklmnop ile özet çıkar'}})).toMatchObject({ok:false,error:'SCHEDULE_TASK_CREDENTIAL_NOT_ALLOWED'});
    expect((await p.commands.list({principal:owner('alice')}))).toMatchObject({ok:true,schedules:[]});
    p.db.close();
  });
});
