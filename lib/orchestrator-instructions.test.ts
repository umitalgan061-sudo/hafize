import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { createOrchestrator, MAX_RUN_INSTRUCTIONS } from './orchestrator.ts';

const tools = [{ name: 'web_search', description: 'arama', risk: 'low' as const }];

describe('adding instructions to an existing run', () => {
  it('folds an instruction sent mid-run into the constraints the critic reads, once', async () => {
    const db = openHafizeDb(':memory:');
    const criticPrompts: string[] = [];
    const orchestrator = createOrchestrator({ db, models: {
      chatJson: async ({ purpose, user }: { purpose?: string; user?: string }) => { if (purpose === 'orchestrator.critic') criticPrompts.push(String(user)); return { decision: 'continue', reason: 'ok' }; },
      chatText: async () => 'SONUÇ'
    } });
    let runId = '';
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const results: unknown[] = [];
    const work = orchestrator.run({
      ownerId: 'u1', traceId: 't1', goal: 'iki konuyu araştır', constraints: ['Türkçe kaynak'], tools,
      initialPlan: [{ id: 's1', tool: 'web_search', args: { query: 'a' } }, { id: 's2', tool: 'web_search', args: { query: 'b' }, dependsOn: ['s1'] }],
      onCreated: state => { runId = state.runId; },
      executeTool: async (_name, args) => {
        if (args.query === 'a') {
          results.push(orchestrator.instruct(runId, 'u1', '  Yalnızca 2026 verisini   kullan '));
          results.push(orchestrator.instruct(runId, 'u1', 'Yalnızca 2026 verisini kullan'));
          results.push(orchestrator.instruct(runId, 'u1', 'Türkçe kaynak'));
          release();
        }
        await gate;
        return { ok: true, value: 'sonuç-' + args.query };
      }
    });
    const state = await work;
    expect(results.map(item => (item as { status: string }).status)).toEqual(['queued', 'duplicate', 'duplicate']);
    expect(state.status).toBe('succeeded');
    expect(state.constraints).toEqual(['Türkçe kaynak', 'Yalnızca 2026 verisini kullan']);
    // The very next critic round after the instruction arrives already sees it.
    expect(criticPrompts[0]).toContain('Yalnızca 2026 verisini kullan');
    const types = orchestrator.events(state.runId, 'u1').map(event => event.type);
    expect(types).toContain('run.instruction_queued');
    expect(types.filter(type => type === 'run.instruction_added')).toHaveLength(1);
    // Completed steps are not run again, and a finished run takes no more instructions.
    expect(() => orchestrator.instruct(state.runId, 'u1', 'bir şey daha')).toThrow('RUN_FINISHED');
  });

  it('checkpoints accepted mid-run instructions before the executing loop can finish', async () => {
    const db = openHafizeDb(':memory:');
    const prompts: string[] = [];
    const models = { chatJson: async ({ user }: {user?: string}) => { prompts.push(String(user)); return {decision:'continue',reason:'ok'}; }, chatText: async () => 'SONUÇ' };
    const o = createOrchestrator({ db, models });
    let id = '', checkpoint = '';
    await o.run({ ownerId:'u1',traceId:'t-crash',goal:'araştır',tools,constraints:['Türkçe kaynak'],
      initialPlan:[{id:'s1',tool:'web_search'},{id:'s2',tool:'web_search',dependsOn:['s1']}],
      onCreated: state => {id=state.runId;},
      executeTool: async () => {
        if (!checkpoint) {
          expect(o.instruct(id,'u1','Yalnızca 2026')).toMatchObject({status:'queued',constraints:2});
          expect(o.instruct(id,'u1','Resmi kaynaklar')).toMatchObject({status:'queued',constraints:3});
          expect(o.instruct(id,'u1','Yalnızca 2026')).toMatchObject({status:'duplicate',constraints:3});
          checkpoint=String((db.prepare('SELECT state FROM orchestrator_runs WHERE id=?').get(id) as {state:string}).state);
          expect(JSON.parse(checkpoint).constraints).toEqual(['Türkçe kaynak','Yalnızca 2026','Resmi kaynaklar']);
        }
        return {ok:true,value:'kanıt'};
      }
    });
    // Recreate the exact saved checkpoint from immediately after acceptance,
    // using a new runtime without the original process-local pending map.
    db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(checkpoint,'running',id);
    const restarted=createOrchestrator({db,models});
    const resumed=await restarted.resume({ownerId:'u1',runId:id,tools,executeTool:async()=>({ok:true,value:'kanıt'})});
    expect(resumed.status).toBe('succeeded');
    expect(resumed.constraints).toEqual(['Türkçe kaynak','Yalnızca 2026','Resmi kaynaklar']);
    expect(prompts.at(-1)).toContain('Resmi kaynaklar');
    db.close();
  });

  it('keeps an instruction for a paused run, checks the owner and caps the list', async () => {
    const db = openHafizeDb(':memory:');
    const orchestrator = createOrchestrator({ db, models: { chatJson: async () => ({ decision: 'continue', reason: 'ok' }), chatText: async () => 'SONUÇ' } });
    const controller = new AbortController();
    const state = await orchestrator.run({
      ownerId: 'u1', traceId: 't2', goal: 'uzun görev', tools,
      initialPlan: [{ id: 's1', tool: 'web_search', args: { query: 'a' } }],
      signal: controller.signal,
      executeTool: async () => { controller.abort('cancelled'); return { ok: true, value: 'x' }; }
    });
    expect(state.status).toBe('aborted');
    expect(orchestrator.instruct(state.runId, 'u1', 'Raporu madde madde yaz')).toMatchObject({ status: 'saved', constraints: 1 });
    expect(orchestrator.get(state.runId, 'u1').constraints).toEqual(['Raporu madde madde yaz']);
    expect(() => orchestrator.instruct(state.runId, 'someone-else', 'x')).toThrow('RUN_NOT_FOUND');
    expect(() => orchestrator.instruct(state.runId, 'u1', '   ')).toThrow('INSTRUCTION_EMPTY');
    for (let index = 1; index < MAX_RUN_INSTRUCTIONS; index++) orchestrator.instruct(state.runId, 'u1', 'kural ' + index);
    expect(() => orchestrator.instruct(state.runId, 'u1', 'fazladan')).toThrow('INSTRUCTIONS_FULL');
  });
});
