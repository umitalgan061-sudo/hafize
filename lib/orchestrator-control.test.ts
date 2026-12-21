import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { createOrchestrator } from './orchestrator.ts';

const tools = [{ name: 'web_search', description: 'arama', risk: 'low' as const }];
const models = { chatJson: async () => ({ decision: 'continue', reason: 'ok' }), chatText: async () => 'SONUÇ' };
const plan = [
  { id: 's1', title: 'Kaynakları bul', tool: 'web_search', args: { query: 'a' } },
  { id: 's2', title: 'Ayrıntıları oku', tool: 'web_search', args: { query: 'b' }, dependsOn: ['s1'] },
  { id: 's3', title: 'Karşılaştır', tool: 'web_search', args: { query: 'c' }, dependsOn: ['s2'] }
];
const settle = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 5)); };

describe('pausing, resuming and following a background task', () => {
  it('pauses at a checkpoint, shows where it stands, keeps a new instruction and resumes without redoing finished steps', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models });
    const calls: string[] = [];
    let runId = '';
    const executeTool = async (_name: string, args: Record<string, unknown>) => {
      calls.push(String(args.query));
      if (args.query === 'b' && calls.filter(query => query === 'b').length === 1) orchestrator.pause(runId, 'u1');
      return { ok: true, value: 'sonuç-' + args.query };
    };
    ({ runId } = await orchestrator.startDetached({ ownerId: 'u1', traceId: 't1', goal: 'üç adımlı araştırma', tools, initialPlan: plan, executeTool: executeTool as never }));
    await settle(() => orchestrator.get(runId, 'u1').status !== 'running');
    const paused = orchestrator.get(runId, 'u1');
    expect(paused).toMatchObject({ status: 'aborted', abortReason: 'paused' });
    expect(paused.progress).toMatchObject({ total: 3, paused: true, resumable: true, resumeBlockedBy: null, current: [], failed: [] });
    expect(paused.progress.done.map(step => step.title)).toEqual(['Kaynakları bul']);
    expect(paused.progress.next.map(step => step.id)).toEqual(['s2']);
    expect(paused.progress.lifecycle).toEqual({ state: 'paused', reason: 'paused', terminal: false });
    expect(orchestrator.list('u1')[0]).toMatchObject({ progress: { done: 1, total: 3, paused: true, resumable: true, lifecycle: { state: 'paused' } } });
    expect(orchestrator.instruct(runId, 'u1', 'Yalnızca 2026 verisi')).toMatchObject({ status: 'saved' });

    // A server restart: a new orchestrator over the same database continues the same run.
    const restarted = createOrchestrator({ db, models });
    expect(restarted.get(runId, 'u1').progress.resumable).toBe(true);
    expect(() => restarted.get(runId, 'someone-else')).toThrow('RUN_NOT_FOUND');
    await expect(restarted.resumeDetached({ ownerId: 'someone-else', runId, tools, executeTool: executeTool as never })).rejects.toThrow('RUN_NOT_FOUND');
    expect(await restarted.resumeDetached({ ownerId: 'u1', runId, tools, executeTool: executeTool as never })).toEqual({ runId, resumed: true });
    await settle(() => restarted.get(runId, 'u1').status !== 'running');
    const finished = restarted.get(runId, 'u1');
    expect(finished.status).toBe('succeeded');
    expect(finished.constraints).toEqual(['Yalnızca 2026 verisi']);
    expect(finished.progress).toMatchObject({ resumable: false, resumeBlockedBy: 'RUN_FINISHED', lifecycle: { state: 'completed', terminal: true } });
    expect(finished.progress.done).toHaveLength(3);
    expect(calls.filter(query => query === 'a')).toHaveLength(1);
    expect(calls.filter(query => query === 'c')).toHaveLength(1);
    const types = restarted.events(runId, 'u1').map(event => event.type);
    expect(types).toEqual(expect.arrayContaining(['run.pause_requested', 'run.aborted', 'run.resumed', 'run.succeeded']));
    await expect(restarted.resumeDetached({ ownerId: 'u1', runId, tools, executeTool: executeTool as never })).rejects.toThrow('RUN_FINISHED');
  });

  it('refuses to resume a run that may have written something or ran out of its budget', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models });
    const controller = new AbortController();
    const foreground = await orchestrator.run({
      ownerId: 'u1', traceId: 't2', goal: 'ön planda görev', tools, initialPlan: [plan[0]!], signal: controller.signal,
      executeTool: async () => { controller.abort('cancelled'); return { ok: true, value: 'x' }; }
    });
    expect(foreground.status).toBe('aborted');
    expect(orchestrator.get(foreground.runId, 'u1').progress.resumeBlockedBy).toBe('RESUME_NOT_SUPPORTED');
    await expect(orchestrator.resumeDetached({ ownerId: 'u1', runId: foreground.runId, tools, executeTool: async () => ({ ok: true }) })).rejects.toThrow('RESUME_NOT_SUPPORTED');

    let runId = '';
    ({ runId } = await orchestrator.startDetached({ ownerId: 'u1', traceId: 't3', goal: 'kısa bütçe', tools, initialPlan: plan, budget: { maxToolCalls: 1 }, executeTool: async () => ({ ok: true, value: 'x' }) }));
    await settle(() => orchestrator.get(runId, 'u1').status !== 'running');
    const exhausted = orchestrator.get(runId, 'u1');
    expect(exhausted.abortReason).toBe('budget:maxSkillCalls');
    expect(exhausted.progress).toMatchObject({ resumable: false, resumeBlockedBy: 'BUDGET_EXHAUSTED' });
    expect(orchestrator.pause(runId, 'u1')).toBe(false);
  });
});

describe('planning cancellation and durable budget accounting',()=>{
  it('cancels in-flight planning before any detached task or tool can be admitted',async()=>{
    const db=openHafizeDb(':memory:');
    let started!:()=>void;const entered=new Promise<void>(resolve=>{started=resolve;});
    let finish!:(value:unknown)=>void;
    const orchestrator=createOrchestrator({db,models:{
      chatJson:async()=>{started();return new Promise(resolve=>{finish=resolve;});},chatText:async()=> 'x'
    } as never});
    let calls=0;
    const pending=orchestrator.startDetached({ownerId:'u',traceId:'planning-stop',goal:'araştır',tools,executeTool:async()=>{calls++;return{ok:true,value:'x'};}});
    const rejected=expect(pending).rejects.toThrow('ORCHESTRATOR_PLANNING_CANCELLED');
    await entered;
    expect(orchestrator.cancelAll()).toBe(1);
    await rejected;
    finish({steps:plan});
    const saved=orchestrator.list('u')[0]!;
    expect(saved).toMatchObject({status:'aborted',phase:'planning',progress:{lifecycle:{state:'cancelled',terminal:true}}});
    expect(orchestrator.list('u')).toHaveLength(1);
    expect(calls).toBe(0);
    expect(orchestrator.cancelAll()).toBe(0);
    db.close();
  });
  it('includes final synthesis time and newly measured tokens after a restored checkpoint',async()=>{
    const db=openHafizeDb(':memory:');
    let clock=1000;
    const usage=(tokens:number)=>db.prepare('INSERT INTO usage(trace_id,model,purpose,prompt_tokens,completion_tokens,created_at) VALUES(?,?,?,?,?,?)').run('budget-restore','fake','test',tokens,0,clock);
    const runtime=createOrchestrator({db,now:()=>clock,models});
    const first=await runtime.run({ownerId:'u',traceId:'budget-restore',goal:'araştır',tools,initialPlan:[plan[0]!],executeTool:async()=>{clock+=200;usage(50);return{ok:true,value:'x'};}});
    expect(first.usage).toMatchObject({tokens:50,wallMs:200});
    // Model a restored interrupted, read-only checkpoint with an empty usage table.
    db.prepare('DELETE FROM usage WHERE trace_id=?').run('budget-restore');
    const restored={...first,status:'aborted',detachedReadOnly:true,abortReason:'paused',steps:{s1:{status:'pending',attempts:0}},usage:{...first.usage,stepsRun:0,toolCalls:0,tokens:300,wallMs:400}};
    db.prepare('UPDATE orchestrator_runs SET status=?,state=? WHERE id=?').run('aborted',JSON.stringify(restored),first.runId);
    const next=createOrchestrator({db,now:()=>clock,models:{...models,chatText:async()=>{clock+=80;usage(30);return 'sonuç';}}});
    const result=await next.resume({ownerId:'u',runId:first.runId,tools,executeTool:async()=>{clock+=120;usage(20);return{ok:true,value:'y'};}});
    expect(result.usage).toMatchObject({tokens:350,wallMs:600});
    expect(next.get(first.runId,'u').usage).toMatchObject({tokens:350,wallMs:600});
    db.close();
  });
});

describe('remaining model completion budget',()=>{
 it('does not dispatch another reasoning call or synthesis after measured consumption reaches the limit',async()=>{
  const db=openHafizeDb(':memory:');
  const calls:Array<{purpose:string;maxTokens:number}>=[];
  const models={chatJson:async()=>({decision:'continue'}),chatText:async(input:{purpose:string;maxTokens:number})=>{
    calls.push({purpose:input.purpose,maxTokens:input.maxTokens});
    db.prepare('INSERT INTO usage(trace_id,model,purpose,prompt_tokens,completion_tokens,created_at) VALUES(?,?,?,?,?,?)').run('tight','fake',input.purpose,100,900,Date.now());
    return 'kanıt';
  }};
  const o=createOrchestrator({db,models:models as never});
  const state=await o.run({ownerId:'u',traceId:'tight',goal:'iki analiz',tools:[],budget:{maxTokens:1000},initialPlan:[{id:'a',tool:'reason'},{id:'b',tool:'reason'}],executeTool:async()=>({ok:true})});
  expect(calls).toEqual([{purpose:'orchestrator.reason',maxTokens:1000}]);
  expect(state).toMatchObject({status:'aborted',abortReason:'budget:maxTokenCost',usage:{tokens:1000}});
  db.close();
 });
 it('caps planner, critic and final synthesis completions at the measured remainder',async()=>{
  const db=openHafizeDb(':memory:');
  const calls:Array<[string,number]>=[];
  const account=(input:{purpose:string;maxTokens:number},amount:number)=>{
    calls.push([input.purpose,input.maxTokens]);db.prepare('INSERT INTO usage(trace_id,model,purpose,prompt_tokens,completion_tokens,created_at) VALUES(?,?,?,?,?,?)').run('cap','fake',input.purpose,amount,0,Date.now());
  };
  const models={chatJson:async(input:{purpose:string;maxTokens:number})=>{account(input,200);return input.purpose==='orchestrator.plan'?{steps:[plan[0]!]}:{decision:'continue'};},chatText:async(input:{purpose:string;maxTokens:number})=>{account(input,100);return 'sonuç';}};
  const o=createOrchestrator({db,models:models as never});
  const result=await o.run({ownerId:'u',traceId:'cap',goal:'araştır',tools,budget:{maxTokens:1000},executeTool:async()=>({ok:true,value:'x'})});
  expect(calls).toEqual([['orchestrator.plan',1000],['orchestrator.critic',800],['orchestrator.synthesize',600]]);
  expect(result.usage.tokens).toBe(500);
  expect(result.status).toBe('succeeded');
  db.close();
 });
});
