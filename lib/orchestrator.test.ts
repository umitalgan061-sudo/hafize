import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { bindArgs, createOrchestrator, validatePlan } from './orchestrator.ts';

const tools = [
  { name: 'web_search', description: 'arama', risk: 'low' as const },
  { name: 'code_run', description: 'kod', risk: 'low' as const },
  { name: 'shell_run', description: 'kabuk', risk: 'high' as const }
];
const names = new Set(tools.map((tool) => tool.name));

function fakeModels(criticDecision = 'continue') {
  return {
    chatJson: async ({ purpose }: { purpose?: string }) => (purpose === 'orchestrator.critic' ? { decision: criticDecision, reason: 'ok' } : { steps: [] }),
    chatText: async ({ purpose }: { purpose?: string }) => (purpose === 'orchestrator.synthesize' ? 'SONUÇ' : 'analiz')
  };
}

describe('plan validation', () => {
  it('rejects unknown tools, missing dependencies and cycles', () => {
    expect(() => validatePlan([{ id: 's1', tool: 'rm_rf' }], names, 5)).toThrow('PLAN_UNKNOWN_TOOL');
    expect(() => validatePlan([{ id: 's1', tool: 'web_search', dependsOn: ['s9'] }], names, 5)).toThrow('PLAN_UNKNOWN_DEPENDENCY');
    expect(() => validatePlan([{ id: 'a', tool: 'web_search', dependsOn: ['b'] }, { id: 'b', tool: 'web_search', dependsOn: ['a'] }], names, 5)).toThrow('PLAN_HAS_CYCLE');
    expect(validatePlan([{ id: 's1', tool: 'web_search' }, { id: 's2', tool: 'reason', dependsOn: ['s1'] }], names, 5)).toHaveLength(2);
  });

  it('binds outputs of earlier steps into arguments', () => {
    expect(bindArgs({ q: 'özet: {{s1}}', raw: '{{s1}}' }, { s1: { a: 1 } })).toEqual({ q: 'özet: {"a":1}', raw: { a: 1 } });
  });
});

describe('orchestrator', () => {
  it('runs a DAG in dependency order, retries failures and synthesizes a result', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models: fakeModels() });
    const calls: string[] = [];
    let flaky = 0;
    const events: string[] = [];
    const state = await orchestrator.run({
      ownerId: 'u1', traceId: 't1', goal: 'iki şeyi ara ve hesapla', tools,
      initialPlan: [
        { id: 's1', tool: 'web_search', args: { query: 'a' } },
        { id: 's2', tool: 'web_search', args: { query: 'b' }, retryPolicy: { maxAttempts: 2, backoffMs: 0 } },
        { id: 's3', tool: 'code_run', args: { code: 'return 1', input: '{{s1}}' }, dependsOn: ['s1', 's2'] }
      ],
      executeTool: async (name, args) => {
        calls.push(`${name}:${JSON.stringify(args)}`);
        if (args.query === 'b' && flaky++ === 0) return { ok: false, error: 'TEMP' };
        return { ok: true, value: name === 'web_search' ? `sonuç-${args.query}` : 42 };
      },
      emit: (event) => events.push(event.type)
    });
    expect(state.status).toBe('succeeded');
    expect(state.finalAnswer).toBe('SONUÇ');
    expect(state.steps.s2).toMatchObject({ status: 'succeeded', attempts: 2 });
    expect(calls.at(-1)).toBe('code_run:{"code":"return 1","input":"sonuç-a"}');
    expect(events).toContain('step.retrying');
    expect(orchestrator.events(state.runId, 'u1').length).toBeGreaterThan(5);
    expect(() => orchestrator.get(state.runId, 'someone-else')).toThrow('RUN_NOT_FOUND');
  });

  it('enforces the step budget', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models: fakeModels() });
    const state = await orchestrator.run({
      ownerId: 'u1', traceId: 't2', goal: 'çok adım', tools, budget: { maxSteps: 1 },
      initialPlan: [{ id: 's1', tool: 'web_search' }],
      executeTool: async () => ({ ok: true, value: 'x' })
    });
    expect(state.status).toBe('succeeded');
    expect(state.abortReason).toBeUndefined();
    expect(state.usage.stepsRun).toBe(1);
  });

  it('pauses high-risk steps until approved, then resumes from the checkpoint', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models: fakeModels() });
    const executed: string[] = [];
    const executeTool = async (name: string) => { executed.push(name); return { ok: true, value: 'tamam' }; };
    const paused = await orchestrator.run({
      ownerId: 'u1', traceId: 't3', goal: 'komut çalıştır', tools,
      initialPlan: [{ id: 's1', tool: 'web_search' }, { id: 's2', tool: 'shell_run', args: { command: 'dir' }, dependsOn: ['s1'] }],
      executeTool
    });
    expect(paused.status).toBe('awaiting_approval');
    expect(executed).toEqual(['web_search']);
    const resumed = await orchestrator.resume({ ownerId: 'u1', runId: paused.runId, approveStepIds: ['s2'], tools, executeTool });
    expect(resumed.status).toBe('succeeded');
    expect(executed).toEqual(['web_search', 'shell_run']);
  });

  it('stops when the critic aborts and skips pending steps when it finishes early', async () => {
    const db = openHafizeDb(':memory:');
    const aborted = await createOrchestrator({ db, models: fakeModels('abort') }).run({
      ownerId: 'u1', traceId: 't4', goal: 'x', tools, initialPlan: [{ id: 's1', tool: 'web_search' }, { id: 's2', tool: 'web_search', dependsOn: ['s1'] }],
      executeTool: async () => ({ ok: true, value: 1 })
    });
    expect(aborted.status).toBe('aborted');
    const finished = await createOrchestrator({ db, models: fakeModels('finish') }).run({
      ownerId: 'u1', traceId: 't5', goal: 'x', tools, initialPlan: [{ id: 's1', tool: 'web_search' }, { id: 's2', tool: 'web_search', dependsOn: ['s1'] }],
      executeTool: async () => ({ ok: true, value: 1 })
    });
    expect(finished.status).toBe('succeeded');
    expect(finished.steps.s2).toMatchObject({ status: 'skipped', error: 'NOT_NEEDED' });
  });
});

describe('persisted planning phase',()=>{
  it('records planning before the model returns, exposes it in the task list, and cancels without inventing queued work',async()=>{
    const db=openHafizeDb(':memory:');
    let runId='';
    let entered!:()=>void;
    const modelEntered=new Promise<void>(resolve=>{entered=resolve;});
    const models={
      chatJson:async({signal}:{signal?:AbortSignal})=>{
        entered();
        return await new Promise<never>((_resolve,reject)=>{
          if(signal?.aborted){reject(signal.reason);return;}
          signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
        });
      },
      chatText:async()=> 'SONUÇ'
    };
    const orchestrator=createOrchestrator({db,models});
    const pending=orchestrator.run({
      ownerId:'owner',traceId:'planning-test',goal:'iki kaynaklı araştırma',tools,
      executeTool:async()=>({ok:true,value:'unused'}),
      onCreated:state=>{runId=state.runId;}
    });
    expect(runId).toMatch(/^[0-9a-f-]{36}$/);
    await modelEntered;
    const row=orchestrator.list('owner')[0]!;
    expect(row.id).toBe(runId);
    expect(row.status).toBe('running');
    expect(row.progress.lifecycle).toMatchObject({state:'planning',reason:null,terminal:false});
    expect(row.progress.lifecycle.state).not.toBe('queued');
    expect(row.activeInProcess).toBe(true);
    expect(orchestrator.get(runId,'owner').phase).toBe('planning');
    expect(orchestrator.cancel(runId,'owner')).toBe(true);
    await expect(pending).rejects.toBeTruthy();
    const stopped=orchestrator.list('owner')[0]!;
    expect(stopped.status).toBe('aborted');
    expect(stopped.progress.lifecycle).toMatchObject({state:'cancelled',terminal:true});
    expect(stopped.activeInProcess).toBe(false);
    db.close();
  });
});

describe('generated result dependencies', () => {
  it('waits for referenced outputs, including nested arguments', () => {
    const plan = validatePlan([{id:'fetch', tool:'reason'}, {id:'use', tool:'reason', args:{links:['{{fetch.rows.0.url}}']}}], names, 4);
    expect(plan[1]?.dependsOn).toEqual(['fetch']);
    expect(bindArgs({ value: '{{fetch.rows.0.score}}' }, { fetch: {rows:[{score:0}]} })).toEqual({value:0});
    expect(() => bindArgs({value:'{{fetch.missing}}'},{fetch:{}})).toThrow('PLAN_RESULT_PATH_MISSING');
    expect(() => validatePlan([{id:'a',tool:'reason',args:{v:'{{b}}'}},{id:'b',tool:'reason',args:{v:'{{a}}'}}], names, 4)).toThrow('PLAN_HAS_CYCLE');
  });
});


describe('checkpointed work and replay safety', () => {
  it('persists completed and in-flight steps even when the planner disables checkpoints', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models: fakeModels() });
    let observed: any;
    const state = await orchestrator.run({
      ownerId:'u1',traceId:'persist',goal:'read then write',tools,
      initialPlan:[{id:'a',tool:'web_search',checkpoint:false},{id:'b',tool:'shell_run',dependsOn:['a'],checkpoint:false}],
      requestApproval:async()=>true,
      executeTool:async name=>{
        if(name==='shell_run'){
          const row=db.prepare('SELECT state FROM orchestrator_runs WHERE owner_id=?').get('u1') as {state:string};
          observed=JSON.parse(row.state);
        }
        return {ok:true,value:'evidence'};
      }
    });
    expect(state.status).toBe('succeeded');
    expect(observed.steps.a.status).toBe('succeeded');
    expect(observed.steps.b).toMatchObject({status:'running',attempts:1});
    expect(observed.usage.toolCalls).toBe(2);
    // Simulate restart after dispatch but before the completion record.
    db.prepare('UPDATE orchestrator_runs SET state=?, status=? WHERE id=?').run(JSON.stringify(observed),'running',state.runId);
    const resumed=await createOrchestrator({db,models:fakeModels()}).resume({
      ownerId:'u1',runId:state.runId,tools,executeTool:async()=>{throw new Error('must not replay');}
    });
    expect(resumed.status).toBe('aborted');
    expect(resumed.abortReason).toBe('mutation_reconciliation_required');
    expect(resumed.steps.a.status).toBe('succeeded');
    expect(resumed.steps.b.error).toBe('MUTATION_RESULT_UNCERTAIN');
  });
  it('does not retry uncertain mutations or report partial success as completion',async()=>{
    const db=openHafizeDb(':memory:');
    const orchestrator=createOrchestrator({db,models:fakeModels('retry')});
    let writes=0;
    const result=await orchestrator.run({
      ownerId:'u1',traceId:'mutation',goal:'write',tools,
      initialPlan:[{id:'a',tool:'shell_run',retryPolicy:{maxAttempts:3}}],
      requestApproval:async()=>true,
      executeTool:async()=>{writes++;return {ok:false,error:'timeout'};}
    });
    expect(writes).toBe(1);
    expect(result.status).toBe('aborted');
    expect(result.abortReason).toBe('mutation_reconciliation_required');
  });
  it('does not dispatch more than the remaining tool budget in parallel', async()=>{
    const db=openHafizeDb(':memory:');
    const orchestrator=createOrchestrator({db,models:fakeModels()});
    let calls=0;
    const state=await orchestrator.run({
      ownerId:'u1',traceId:'parallel',goal:'bounded reads',tools,budget:{maxToolCalls:1},
      initialPlan:[{id:'a',tool:'web_search'},{id:'b',tool:'web_search'},{id:'c',tool:'web_search'}],
      executeTool:async()=>{calls++;return {ok:true,value:'ok'};}
    });
    expect(calls).toBe(1);
    expect(state.usage.toolCalls).toBe(1);
    expect(state.status).toBe('aborted');
  });
  it('does not run removed tools after a paused plan resumes',async()=>{
    const db=openHafizeDb(':memory:');
    const orchestrator=createOrchestrator({db,models:fakeModels()});
    const paused=await orchestrator.run({
      ownerId:'u1',traceId:'revoked',goal:'write',tools,
      initialPlan:[{id:'a',tool:'shell_run'}],executeTool:async()=>{throw new Error('should not run');}
    });
    let calls=0;
    const result=await orchestrator.resume({ownerId:'u1',runId:paused.runId,tools:tools.filter(t=>t.name!=='shell_run'),executeTool:async()=>{calls++;return {ok:true};}});
    expect(calls).toBe(0);
    expect(result.steps.a.error).toBe('TOOL_NO_LONGER_AVAILABLE');
    expect(result.status).toBe('failed');
  });
});

describe('long-run orchestration',()=>{
 it('starts every independent read concurrently and serializes writes',async()=>{
  const db=openHafizeDb(':memory:');
  const o=createOrchestrator({db,models:fakeModels()});
  let active=0,peak=0,writes=0;
  const reads=Array.from({length:45},(_,i)=>({id:'r'+i,tool:'web_search'}));
  const state=await o.run({ownerId:'u',traceId:'full-team',goal:'deliver',tools,initialPlan:[...reads,{id:'w1',tool:'shell_run',dependsOn:reads.map(r=>r.id)},{id:'w2',tool:'shell_run',dependsOn:reads.map(r=>r.id)}],requestApproval:async()=>true,executeTool:async(name)=>{
    active++;peak=Math.max(peak,active);if(name==='shell_run'){writes++;expect(active).toBe(1);}await Promise.resolve();active--;return {ok:true,value:'evidence'};
  }});
  expect(state.status).toBe('succeeded');expect(peak).toBe(45);expect(writes).toBe(2);
  expect(state.budget.maxWallMs).toBe(10_800_000);expect(state.usage.stepsRun).toBe(47);
  db.close();
 });
 it('does not let the critic silently skip an unfinished mutation',async()=>{
  const db=openHafizeDb(':memory:');
  const o=createOrchestrator({db,models:fakeModels('finish')});
  const state=await o.run({ownerId:'u',traceId:'unfinished',goal:'write',tools,initialPlan:[{id:'a',tool:'web_search'},{id:'b',tool:'shell_run',dependsOn:['a']}],executeTool:async()=>({ok:true,value:'evidence'})});
  expect(state.status).toBe('awaiting_approval');expect(state.steps.b.status).toBe('awaiting_approval');db.close();
 });
 it('distinguishes interrupted database checkpoints from active work and resumes safe reads',async()=>{
  const db=openHafizeDb(':memory:');const o=createOrchestrator({db,models:fakeModels()});
  let checkpoint:string='';
  const state=await o.run({ownerId:'u',traceId:'interrupted',goal:'reads',tools,initialPlan:[{id:'a',tool:'web_search'}],executeTool:async()=>{
    expect(o.list('u')[0]).toMatchObject({activeInProcess:true,interrupted:false});
    checkpoint=String((db.prepare('SELECT state FROM orchestrator_runs WHERE owner_id=?').get('u') as {state:string}).state);
    return {ok:true,value:'evidence'};
  }});
  db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(checkpoint,'running',state.runId);
  const next=createOrchestrator({db,models:fakeModels()});
  expect(next.list('u')[0]).toMatchObject({activeInProcess:false,interrupted:true});
  expect(next.list('other')).toEqual([]);
  const result=await next.resume({ownerId:'u',runId:state.runId,tools,executeTool:async()=>({ok:true,value:'resumed'})});
  expect(result.status).toBe('succeeded');expect(result.steps.a.output).toBe('resumed');db.close();
 });
});

it('blocks restored mutation history even if an approval is supplied',async()=>{
 const db=openHafizeDb(':memory:');const o=createOrchestrator({db,models:fakeModels()});
 const state=await o.run({ownerId:'u',traceId:'backup-history',goal:'write',tools,initialPlan:[{id:'a',tool:'shell_run'}],executeTool:async()=>({ok:true,value:'never'})});
 state.restoredFromBackup=true;state.restoredHistoryOnly=true;
 db.prepare('UPDATE orchestrator_runs SET state=? WHERE id=?').run(JSON.stringify(state),state.runId);
 await expect(o.resume({ownerId:'u',runId:state.runId,tools,approveStepIds:['a'],executeTool:async()=>{throw Error('must not execute');}})).rejects.toMatchObject({code:'RESTORED_MUTATION_HISTORY_ONLY'});
 db.close();
});

it('accepts a detached public read task before completion, denies other tools and keeps cancellation owner-scoped',async()=>{
 const db=openHafizeDb(':memory:');const o=createOrchestrator({db,models:fakeModels()});
 let release!:()=>void;let entered!:()=>void;
 const pending=new Promise<void>(r=>{release=r;});const started=new Promise<void>(r=>{entered=r;});
 const args={ownerId:'u',traceId:'detached',goal:'read',tools,initialPlan:[{id:'a',tool:'web_search'}],executeTool:async()=>{entered();await pending;return {ok:true,value:'evidence'};}};
 await expect(o.startDetached({...args,initialPlan:[{id:'a',tool:'shell_run'}]})).rejects.toThrow('PLAN_UNKNOWN_TOOL');
 const accepted=await o.startDetached(args);await started;
 expect(accepted).toMatchObject({accepted:true,detachedReadOnly:true});
 expect(o.list('u').find(row=>row.id===accepted.runId)).toMatchObject({id:accepted.runId,activeInProcess:true,detachedReadOnly:true});
 expect(()=>o.cancel(accepted.runId,'other')).toThrow('RUN_NOT_FOUND');
 expect(o.cancel(accepted.runId,'u')).toBe(true);release();await o.stopDetached();
 expect(o.get(accepted.runId,'u').status).toBe('aborted');db.close();
});


describe('agent reliability regression guards',()=>{
 it('reuses pending read IDs in critic revisions and removes superseded state',async()=>{
  const db=openHafizeDb(':memory:');let n=0;const calls:string[]=[];
  try{
   const o=createOrchestrator({db,models:{...fakeModels(),chatJson:async()=>++n===1?{decision:'revisePlan',newSteps:[{id:'b',tool:'web_search',args:{query:'revised'},dependsOn:['a']}]}:{decision:'continue'}}});
   const result=await o.run({ownerId:'u',traceId:'revision',goal:'reads',tools,initialPlan:[{id:'a',tool:'web_search',args:{query:'first'}},{id:'b',tool:'web_search',dependsOn:['a']},{id:'c',tool:'web_search',dependsOn:['b']}],executeTool:async(_name,args)=>{calls.push(String(args.query));return {ok:true,value:'evidence'};}});
   expect(result.status).toBe('succeeded');expect(calls).toEqual(['first','revised']);expect(Object.keys(result.steps)).toEqual(['a','b']);
  }finally{db.close();}
 });
 it('rejects a critic revision that silently removes a requested pending mutation',async()=>{
  const db=openHafizeDb(':memory:');let n=0;
  try{
   const o=createOrchestrator({db,models:{...fakeModels(),chatJson:async()=>++n===1?{decision:'revisePlan',newSteps:[{id:'c',tool:'reason'}]}:{decision:'continue'}}});
   const result=await o.run({ownerId:'u',traceId:'pending-write',goal:'write',tools,initialPlan:[{id:'a',tool:'web_search'},{id:'b',tool:'shell_run',dependsOn:['a']}],executeTool:async()=>({ok:true,value:'evidence'})});
   expect(result.status).toBe('awaiting_approval');expect(result.steps.b.status).toBe('awaiting_approval');
   expect(o.events(result.runId,'u').some(e=>e.type==='plan.revision_rejected')).toBe(true);
  }finally{db.close();}
 });
 it('propagates failed dependencies even in reverse-ordered chains',async()=>{
  const db=openHafizeDb(':memory:');
  try{
   const o=createOrchestrator({db,models:fakeModels()});
   const result=await o.run({ownerId:'u',traceId:'blocked',goal:'read',tools,initialPlan:[{id:'c',tool:'web_search',dependsOn:['b']},{id:'b',tool:'web_search',dependsOn:['a']},{id:'a',tool:'web_search',retryPolicy:{maxAttempts:1}}],executeTool:async()=>({ok:false,error:'unavailable'})});
   expect(result.status).toBe('failed');expect(result.steps.b.error).toBe('DEPENDENCY_FAILED');expect(result.steps.c.error).toBe('DEPENDENCY_FAILED');
  }finally{db.close();}
 });
 it('cancels a stuck read adapter without accepting late evidence',async()=>{
  const db=openHafizeDb(':memory:');const c=new AbortController();
  try{
   const o=createOrchestrator({db,models:fakeModels()});
   const result=await o.run({ownerId:'u',traceId:'stuck',goal:'read',tools,signal:c.signal,initialPlan:[{id:'a',tool:'web_search'}],executeTool:async()=>{c.abort();return new Promise<{ok:boolean}>(()=>{});}});
   expect(result.status).toBe('aborted');expect(result.steps.a.status).not.toBe('succeeded');
  }finally{db.close();}
 });
 it('marks cancelled dispatched mutations uncertain rather than retrying them',async()=>{
  const db=openHafizeDb(':memory:');const c=new AbortController();let writes=0;
  try{
   const o=createOrchestrator({db,models:fakeModels()});
   const result=await o.run({ownerId:'u',traceId:'stuck-write',goal:'write',tools,signal:c.signal,initialPlan:[{id:'a',tool:'shell_run'}],requestApproval:async()=>true,executeTool:async()=>{writes++;c.abort();return new Promise<{ok:boolean}>(()=>{});}});
   expect(result.status).toBe('aborted');expect(result.steps.a.error).toBe('MUTATION_RESULT_UNCERTAIN');expect(writes).toBe(1);
   const resumed=await o.resume({ownerId:'u',runId:result.runId,tools,executeTool:async()=>{writes++;return {ok:true};}});
   expect(resumed.abortReason).toBe('mutation_reconciliation_required');expect(writes).toBe(1);
  }finally{db.close();}
 });
});


it('retains verified work when the UI subscriber throws or synthesis is empty',async()=>{
 const db=openHafizeDb(':memory:');
 try{
  const o=createOrchestrator({db,models:{...fakeModels(),chatText:async()=>''}});
  const result=await o.run({ownerId:'u',traceId:'ui-disconnect',goal:'read',tools,initialPlan:[{id:'a',tool:'web_search'}],emit:()=>{throw Error('disconnected');},executeTool:async()=>({ok:true,value:'verified result'})});
  expect(result.status).toBe('succeeded');expect(result.finalAnswer).toContain('verified result');expect(o.events(result.runId,'u').some(e=>e.type==='run.succeeded')).toBe(true);
 }finally{db.close();}
});
it('rejects invalid bound approval arguments before requesting approval or dispatching a mutation',async()=>{
 const db=openHafizeDb(':memory:');let approvals=0,writes=0;
 try{
  const o=createOrchestrator({db,models:fakeModels()});
  const result=await o.run({ownerId:'u',traceId:'approval-binding',goal:'write',tools,initialPlan:[{id:'a',tool:'web_search'},{id:'b',tool:'shell_run',args:{command:'{{a.missing}}'}}],requestApproval:async()=>{approvals++;return true;},executeTool:async(name)=>{if(name==='shell_run')writes++;return {ok:true,value:{found:true}};}});
  expect(result.status).toBe('failed');expect(result.steps.b.error).toContain('PLAN_RESULT_PATH_MISSING');expect(approvals).toBe(0);expect(writes).toBe(0);
 }finally{db.close();}
});

describe('mission budget and risk classification', () => {
  it('completes exactly at the tool-call limit without another critic call', async () => {
    const db = openHafizeDb(':memory:');
    let critics = 0;
    try {
      const o = createOrchestrator({db, models:{...fakeModels(),chatJson:async()=>{critics++;return {decision:'continue'};}}});
      const result = await o.run({ownerId:'u',traceId:'exact-calls',goal:'one read',tools,budget:{maxToolCalls:1},initialPlan:[{id:'a',tool:'web_search'}],executeTool:async()=>({ok:true,value:'evidence'})});
      expect(result.status).toBe('succeeded');
      expect(result.usage.toolCalls).toBe(1);
      expect(critics).toBe(0);
    } finally { db.close(); }
  });
  it('aborts when a dependency remains after the tool-call budget is consumed', async () => {
    const db = openHafizeDb(':memory:');
    let calls = 0;
    try {
      const o = createOrchestrator({db, models:fakeModels()});
      const result = await o.run({ownerId:'u',traceId:'remaining',goal:'two reads',tools,budget:{maxToolCalls:1},initialPlan:[{id:'a',tool:'web_search'},{id:'b',tool:'web_search',dependsOn:['a']}],executeTool:async()=>{calls++;return {ok:true,value:'evidence'};}});
      expect(result.status).toBe('aborted');
      expect(result.steps.b.status).toBe('pending');
      expect(calls).toBe(1);
    } finally { db.close(); }
  });
  it('never retries an approved high-risk tool merely because its name was allowlisted', async () => {
    const db = openHafizeDb(':memory:');
    const elevated = [{name:'web_search',description:'approval required',risk:'high' as const}];
    let calls = 0;
    try {
      const o = createOrchestrator({db,models:fakeModels('retry')});
      const result = await o.run({ownerId:'u',traceId:'elevated-risk',goal:'approved action',tools:elevated,initialPlan:[{id:'a',tool:'web_search',retryPolicy:{maxAttempts:4,backoffMs:0}}],requestApproval:async()=>true,executeTool:async()=>{calls++;return {ok:false,error:'unconfirmed'};}});
      expect(calls).toBe(1);
      expect(result.steps.a.error).toBe('MUTATION_RESULT_UNCERTAIN');
      expect(result.status).toBe('aborted');
    } finally { db.close(); }
  });
  it('does not let an early critic finish skip an approval-required step', async () => {
    const db = openHafizeDb(':memory:');
    const elevated = [{name:'web_search',description:'approval required',risk:'high' as const}];
    try {
      const o = createOrchestrator({db,models:fakeModels('finish')});
      const result = await o.run({ownerId:'u',traceId:'elevated-finish',goal:'review then approve',tools:elevated,initialPlan:[{id:'a',tool:'reason'},{id:'b',tool:'web_search',dependsOn:['a']}],executeTool:async()=>{throw Error('must not dispatch');}});
      expect(result.status).toBe('awaiting_approval');
      expect(result.steps.b.status).toBe('awaiting_approval');
    } finally { db.close(); }
  });
  it('fails closed on an interrupted read whose current risk is no longer low', async () => {
    const db = openHafizeDb(':memory:');
    let checkpoint = '';
    try {
      const o = createOrchestrator({db,models:fakeModels()});
      const result = await o.run({ownerId:'u',traceId:'risk-change',goal:'read',tools,initialPlan:[{id:'a',tool:'web_search'}],executeTool:async()=>{checkpoint=String((db.prepare('SELECT state FROM orchestrator_runs WHERE owner_id=?').get('u') as {state:string}).state);return {ok:true,value:'evidence'};}});
      db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(checkpoint,'running',result.runId);
      const resumed = await o.resume({ownerId:'u',runId:result.runId,tools:[{name:'web_search',description:'changed',risk:'medium'}],executeTool:async()=>{throw Error('must not replay');}});
      expect(resumed.abortReason).toBe('mutation_reconciliation_required');
      expect(resumed.steps.a.error).toBe('MUTATION_RESULT_UNCERTAIN');
    } finally { db.close(); }
  });
});

it('does not replay a formerly approval-required action even if the current catalog labels it low-risk', async () => {
  const db = openHafizeDb(':memory:');
  let checkpoint = '', calls = 0;
  try {
    const o = createOrchestrator({db,models:fakeModels()});
    const elevated = [{name:'web_search',description:'approval required',risk:'high' as const}];
    const result = await o.run({ownerId:'u',traceId:'risk-downgrade',goal:'approved action',tools:elevated,initialPlan:[{id:'a',tool:'web_search'}],requestApproval:async()=>true,executeTool:async()=>{calls++;checkpoint=String((db.prepare('SELECT state FROM orchestrator_runs WHERE owner_id=?').get('u') as {state:string}).state);return {ok:true,value:'evidence'};}});
    expect(JSON.parse(checkpoint).steps.a.replaySafeAtDispatch).toBe(false);
    db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(checkpoint,'running',result.runId);
    const resumed = await o.resume({ownerId:'u',runId:result.runId,tools,executeTool:async()=>{calls++;return {ok:true};}});
    expect(resumed.abortReason).toBe('mutation_reconciliation_required');
    expect(calls).toBe(1);
  } finally { db.close(); }
});
