import { describe, expect, it } from 'vitest';
import { loadAgentRegistry } from './agent-runtime.ts';
import { createAgentDelegator, independentTeamAgent } from './agent-delegation.ts';
import { createAgentRunLedger } from './agent-run-ledger.ts';
import { createAgentCallBudget } from './agent-call-budget.ts';
import { executeNvidiaToolCall } from './tool-runtime.ts';

// Fixed offline acceptance fixtures using the actual registry, delegator,
// ledger and tool boundary. The executor is synthetic: this is orchestration
// correctness, not language-model intelligence or live latency.
async function fixture(traceId: string) {
  const registry=await loadAgentRegistry();
  const root=registry.agents.find(a=>a.kind==='primary')!;
  const experts=registry.agents.filter(independentTeamAgent).slice(0,4);
  expect(experts).toHaveLength(4);
  const ledger=createAgentRunLedger({traceId,agentId:root.id,maxEntries:256});
  const tasks=experts.map(agent=>({agentId:agent.id,task:'Verilen bulguyu değerlendir.',successCriteria:['Sonucu açıkla'],constraints:['Salt okunur kal'],evidenceRequired:['Kanıtı belirt']}));
  return {registry,root,experts,ledger,tasks,traceId};
}

describe('offline cognitive acceptance: expert execution and evidence',()=>{
  it.each([
    {caseId:'complete',responses:['report','report','report','report'],completed:4,failed:0,state:'complete',ok:true},
    {caseId:'partial',responses:['report','empty','promise','error'],completed:1,failed:3,state:'partial',ok:true},
    {caseId:'zero',responses:['error','empty','promise','error'],completed:0,failed:4,state:'failed',ok:false}
  ])('classifies $caseId and reconciles each ledger receipt',async({caseId,responses,completed,failed,state,ok})=>{
    const f=await fixture('cognitive-'+caseId);
    const d=createAgentDelegator({registry:f.registry,traceId:f.traceId,parentAgent:f.root,parentTaskId:f.ledger.rootTaskId,runLedger:f.ledger,executeAgent:async({agent,task})=>{
      expect(task).toContain('Beklenen kanıt:');
      const response=responses[f.experts.findIndex(a=>a.id===agent.id)];
      if(response==='error')return {ok:false,error:'PROVIDER_RATE_LIMITED'};
      return {ok:true,content:response==='empty'?'  ':response==='promise'?'Şimdi kod değişikliklerine başlıyorum.':'Somut bulgu ve kanıt.'};
    }});
    const result=await d.delegateBatch(f.tasks);
    expect(result).toMatchObject({ok,value:{requested:4,completed,failed,cancelled:0,state,deliveryVerified:false}});
    if(!ok)expect(result).toMatchObject({error:'TEAM_NO_SUCCESS'});
    const rows=f.ledger.snapshot().entries.filter(e=>e.action==='agent.delegate');
    expect(rows).toHaveLength(4);
    expect(rows.filter(e=>e.status==='completed')).toHaveLength(completed);
    expect(rows.filter(e=>e.status==='failed')).toHaveLength(failed);
    if(caseId==='partial')expect(result).toMatchObject({value:{results:[{ok:true,content:'Somut bulgu ve kanıt.'},{ok:false,error:'INCOMPLETE_DELEGATED_ANSWER'},{ok:false,error:'INCOMPLETE_DELEGATED_ANSWER'},{ok:false,error:'PROVIDER_RATE_LIMITED'}]}});
  });

  it('classifies a pre-cancelled team without starting any expert',async()=>{
    const f=await fixture('cognitive-cancel');
    const abort=new AbortController();abort.abort();
    let calls=0;
    const d=createAgentDelegator({registry:f.registry,traceId:f.traceId,parentAgent:f.root,parentTaskId:f.ledger.rootTaskId,runLedger:f.ledger,executeAgent:async()=>{calls++;return {ok:true,content:'late'};}});
    expect(await d.delegateBatch(f.tasks,abort.signal)).toMatchObject({ok:false,error:'TEAM_CANCELLED',value:{state:'cancelled',completed:0,failed:0,cancelled:4,deliveryVerified:false}});
    expect(calls).toBe(0);
    expect(f.ledger.snapshot().entries.filter(e=>e.action==='agent.delegate')).toHaveLength(0);
  });

  it('shares the hard model budget across experts and preserves only admitted results',async()=>{
    const f=await fixture('cognitive-budget');
    const budget=createAgentCallBudget(2);
    let calls=0;
    const d=createAgentDelegator({registry:f.registry,traceId:f.traceId,parentAgent:f.root,parentTaskId:f.ledger.rootTaskId,runLedger:f.ledger,executeAgent:async()=>{
      await Promise.resolve();budget.charge();calls++;return {ok:true,content:'Geçerli rapor'};
    }});
    await budget.run(async()=>{
      const result=await d.delegateBatch(f.tasks);
      expect(result).toMatchObject({ok:true,value:{state:'partial',completed:2,failed:2,cancelled:0,deliveryVerified:false}});
      if(!('value' in result)||!result.value)throw Error('missing team evidence');
      expect(result.value.results.filter(r=>!r.ok)).toMatchObject([{error:'AGENT_NVIDIA_CALL_BUDGET_EXHAUSTED'},{error:'AGENT_NVIDIA_CALL_BUDGET_EXHAUSTED'}]);
      expect(budget.current()).toEqual({limit:2,calls:2});
    });
    expect(calls).toBe(2);
  });

  it('does not advertise a fully failed team as a successful tool execution',async()=>{
    const f=await fixture('cognitive-tool');
    const d=createAgentDelegator({registry:f.registry,traceId:f.traceId,parentAgent:f.root,parentTaskId:f.ledger.rootTaskId,runLedger:f.ledger,executeAgent:async()=>({ok:false,error:'PROVIDER_RATE_LIMITED'})});
    const result=await executeNvidiaToolCall(f.root,{id:'team',type:'function',function:{name:'agent_delegate',arguments:JSON.stringify({tasks:f.tasks})}},
      {traceId:f.traceId,agent:f.root,delegateAgent:(args,signal)=>d.delegate(args,{signal}),delegateTeam:(tasks,signal)=>d.delegateBatch(tasks,signal)});
    expect(result).toMatchObject({ok:false,tool:'agent_delegate',error:'TEAM_NO_SUCCESS'});
    expect(f.ledger.snapshot().entries.filter(e=>e.action==='agent.delegate'&&e.status==='failed')).toHaveLength(4);
  });
});
