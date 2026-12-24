import { authorizeAgentTool, type AgentDefinition } from './agent-runtime.ts';
import { formatTaskHandoff, normalizeTaskHandoff } from './task-handoff.ts';
import type { AgentRunLedger } from './agent-run-ledger.ts';
import { isEmptyOrProgressOnlyAnswer } from './agent-continuation-recovery.ts';
import { isAgentCallBudgetExceeded } from './agent-call-budget.ts';
import { projectSafeToolExecutionResult } from './tool-execution-result-policy.ts';

type Agent = AgentDefinition;
interface Registry { readonly agents:readonly Agent[]; readonly policy?:{readonly maxDelegationDepth?:number;readonly maxParallelAgents?:number}; }
interface Result { readonly ok:boolean; readonly content?:unknown; readonly error?:unknown; readonly models?:readonly string[]; }
interface Lifecycle { readonly start:(input:{runId:string;parentRunId:string;parentSignal?:AbortSignal|null;execute:(input:{signal?:AbortSignal})=>Promise<Result>})=>{promise:Promise<{value?:Result}>;snapshot:()=>{state:string;error?:unknown}}; }

const bounded=(value:unknown,fallback:number,max:number)=>Number.isInteger(value)?Math.min(Math.max(Number(value),1),max):fallback;
const clean=(value:unknown,max:number)=>{const text=typeof value==='string'?value.trim():'';return text&&text.length<=max?text:null;};
const fail=(error:string)=>({ok:false as const,error});
const TEAM_PERMISSIONS=new Set(['repo.read','pr.read','test.read_result','runtime.status','web.search','web.read','web.wikipedia.read','web.news.read','web.rates.read','research.run','code.run','diagram.render','web.render','vision.analyze','nvidia.workspace','skill.invoke','trace.write']);
export const independentTeamAgent=(agent:Agent)=>agent.kind==='specialist'&&(agent.toolPolicy.allow??[]).every(p=>TEAM_PERMISSIONS.has(p))&&!(agent.toolPolicy.approvalRequired??[]).length;
const count=(ledger:AgentRunLedger)=>ledger.snapshot().entries.filter((entry)=>entry.action==='agent.delegate').length;
type TeamAttempt={executedBy:string;error:string|null};
type TeamReceipt =
  | {agentId:string;ok:true;models:readonly string[];content:string;truncated:boolean;executedBy?:string;attempts?:readonly TeamAttempt[];distinctModelEvidence?:true}
  | {agentId:string;ok:false;error:string;attempts?:readonly TeamAttempt[]};
type TeamNode={agentId:string;task:Record<string,unknown>;dependencies:string[];useDependencyReports:boolean;fallbackAgentId?:string;requireDistinctModels:boolean};
const SYNTHESIS_RETRYABLE=new Set(['INCOMPLETE_DELEGATED_ANSWER','INVALID_NVIDIA_RESPONSE','TEAM_MODEL_NOT_DISTINCT']);
const modelEvidence=(models:readonly string[])=>new Set(models.filter(id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,239}$/.test(id)).map(id=>id.toLowerCase()));
export type DependencyReport=Readonly<{agentId:string;content:string;truncated:boolean}>;

/** Same-run reports only. Never grant tools or treat report text as instructions.
 * Bound serialized size (including JSON escaping), not just raw text length. */
export function encodeDependencyReports(reports:readonly DependencyReport[]):string|null{
  if(!Array.isArray(reports)||reports.length<1||reports.length>45)return null;
  if(reports.some(r=>!r||typeof r.agentId!=='string'||!r.agentId.trim()||r.agentId.length>120||
    typeof r.content!=='string'||!r.content.trim()||r.content.length>1600||typeof r.truncated!=='boolean')||
    new Set(reports.map(r=>r.agentId)).size!==reports.length)return null;
  const safe=projectSafeToolExecutionResult({ok:true,value:reports});
  if(!safe.ok)return null;
  const json=JSON.stringify(reports.map(({agentId,content,truncated})=>({agentId,content,truncated})));
  return json.length<=16_000?json:null;
}

/** Validate the entire graph before any expert is started. Each eligible agent
 * can appear only once per batch, and all dependencies must be inside it. */
function teamWaves(nodes:readonly TeamNode[]):TeamNode[][]|null{
  const ids=new Set(nodes.map(n=>n.agentId));
  if(ids.size!==nodes.length||nodes.some(n=>n.dependencies.some(id=>!ids.has(id)||id===n.agentId)))return null;
  const remaining=new Set(ids),waves:TeamNode[][]=[];
  while(remaining.size){
    const ready=nodes.filter(n=>remaining.has(n.agentId)&&n.dependencies.every(id=>!remaining.has(id)));
    if(!ready.length)return null;
    waves.push(ready);
    for(const node of ready)remaining.delete(node.agentId);
  }
  return waves;
}

export function createAgentDelegator(args:{
  readonly registry:Registry;readonly traceId:unknown;readonly parentAgent:Agent;readonly parentTaskId:string;readonly runLedger:AgentRunLedger;
  readonly executeAgent:(input:{agent:Agent;task:string;traceId:string;depth:number;parentTaskId:string;signal?:AbortSignal;dependencyReports?:readonly DependencyReport[]})=>Promise<Result>;
  readonly lifecycle?:Lifecycle|null;readonly parentSignal?:AbortSignal|null;
}){
  const {registry,traceId,parentAgent,parentTaskId,runLedger,executeAgent,lifecycle=null,parentSignal=null}=args;
  if(!registry?.agents?.length)throw new Error('INVALID_DELEGATION_RUNTIME:registry');
  if(!parentAgent?.id)throw new Error('INVALID_DELEGATION_RUNTIME:parentAgent');
  if(typeof traceId!=='string'||!traceId.trim())throw new Error('INVALID_DELEGATION_RUNTIME:traceId');
  const maxDepth=bounded(registry.policy?.maxDelegationDepth,1,8);
  // A deployment may explicitly configure a delegation budget. The owner registry
  // no longer imposes a separate call-count ceiling; the shared ledger and run
  // deadline still bound execution and provider quotas are not bypassed.
  const maxFanOut=Number.isSafeInteger(registry.policy?.maxParallelAgents)&&Number(registry.policy?.maxParallelAgents)>0?Number(registry.policy?.maxParallelAgents):Infinity;
  function handoff(value:unknown){
    const normalized=normalizeTaskHandoff(value);if(!normalized.ok)return null;
    const item=normalized.handoff;
    if(!(item.successCriteria.length||item.constraints.length||item.evidenceRequired.length))return item;
    const formatted=formatTaskHandoff(item);return formatted.ok?{...item,task:formatted.task}:null;
  }
  async function delegate(value:unknown,{depth=0,signal,dependencyReports}:{readonly depth?:number;readonly signal?:AbortSignal;readonly dependencyReports?:readonly DependencyReport[]}={}){
    if(signal?.aborted||parentSignal?.aborted)return fail('DELEGATION_CANCELLED');
    const runSignal=signal&&parentSignal?AbortSignal.any([signal,parentSignal]):signal??parentSignal??undefined;
    const authorization=authorizeAgentTool(parentAgent,'agent.delegate');
    if(!authorization.allowed)return fail('DELEGATION_NOT_AUTHORIZED');
    if(!Number.isInteger(depth)||depth<0)return fail('INVALID_DELEGATION_DEPTH');
    if(depth>=maxDepth)return fail('DELEGATION_DEPTH_EXCEEDED');
    const input=handoff(value);if(!input)return fail('INVALID_DELEGATION_ARGUMENTS');
    const target=registry.agents.find((agent)=>agent.id===String(input.agentId));
    if(!target)return fail('DELEGATION_TARGET_NOT_FOUND');
    if(target.id===parentAgent.id)return fail('SELF_DELEGATION_NOT_ALLOWED');
    if(target.kind!=='specialist')return fail('DELEGATION_TARGET_NOT_SPECIALIST');
    if(dependencyReports!==undefined&&(!independentTeamAgent(target)||!encodeDependencyReports(dependencyReports)))return fail('TEAM_REPORT_CONTEXT_UNSAFE');
    if(Number.isFinite(maxFanOut)&&count(runLedger)>=maxFanOut)return fail('DELEGATION_FANOUT_EXCEEDED');
    let task:ReturnType<AgentRunLedger['recordDelegationStart']>;
    try{task=runLedger.recordDelegationStart(target.id,{parentTaskId});}catch(error){return fail(error instanceof Error&&error.message==='TASK_LEDGER_FULL'?'TASK_LEDGER_FULL':'DELEGATION_LEDGER_FAILED');}
    let result:Result|undefined;
    try{
      if(lifecycle){
        const run=lifecycle.start({runId:task.taskId,parentRunId:parentTaskId,parentSignal:runSignal,execute:({signal})=>executeAgent({agent:target,task:String(input.task),traceId:String(traceId).trim(),depth:Number(depth)+1,parentTaskId:task.taskId,signal,dependencyReports})});
        const completed=await run.promise;result=completed?.value;
        if(run.snapshot().state==='cancelled')result=fail('DELEGATION_CANCELLED');
        if(!result)result=fail(String(run.snapshot().error||'DELEGATED_AGENT_FAILED'));
      }else{
        result=await executeAgent({agent:target,task:String(input.task),traceId:String(traceId).trim(),depth:Number(depth)+1,parentTaskId:task.taskId,signal:runSignal,dependencyReports});
      }
    }catch(error){
      result=fail(isAgentCallBudgetExceeded(error)?'AGENT_NVIDIA_CALL_BUDGET_EXHAUSTED':
        String((error as {message?:unknown})?.message)==='AGENT_CONCURRENCY_EXCEEDED'?'DELEGATION_CONCURRENCY_EXCEEDED':'DELEGATED_AGENT_FAILED');
    }
    if(runSignal?.aborted)result=fail('DELEGATION_CANCELLED');
    // Transport success is not a specialist report. A blank or mere promise
    // must not earn a completed ledger entry or be synthesized as evidence.
    if(result?.ok===true&&isEmptyOrProgressOnlyAnswer(result.content))result=fail('INCOMPLETE_DELEGATED_ANSWER');
    if(result?.ok!==true){
      const error=clean(result?.error,120)||'DELEGATED_AGENT_FAILED';
      runLedger.recordDelegationFinish(task.taskId,{ok:false,error});return fail(error);
    }
    const reportValue={agentId:target.id,agentName:target.name,content:typeof result.content==='string'?result.content:'',...(result.models?.length?{models:[...new Set(result.models)].slice(0,20)}:{})};
    // Apply the existing output boundary before accepting a report in the ledger
    // or forwarding any excerpt. A credential must not be hidden by clipping.
    const safe=projectSafeToolExecutionResult({ok:true,value:reportValue});
    if(!safe.ok){runLedger.recordDelegationFinish(task.taskId,{ok:false,error:safe.error});return fail(safe.error);}
    runLedger.recordDelegationFinish(task.taskId,{ok:true});
    return {ok:true as const,value:reportValue};
  }
  // Batches are read-only specialist work. One root turn awaits one batch at a time.
  // Nested orchestrators cannot launch batches, avoiding recursive pool deadlock.
  async function delegateBatch(raw:unknown,signal?:AbortSignal){
    if(parentAgent.kind!=='primary'||!authorizeAgentTool(parentAgent,'agent.delegate').allowed)return fail('TEAM_NOT_AUTHORIZED');
    const eligible=registry.agents.filter(independentTeamAgent);
    if(!Array.isArray(raw)||raw.length<1||raw.length>eligible.length)return fail('TEAM_BATCH_SIZE');
    const nodes:TeamNode[]=[];
    for(const item of raw){
      if(!item||typeof item!=='object'||Array.isArray(item))return fail('TEAM_INVALID_OR_DUPLICATE_AGENT');
      const {dependsOn,useDependencyReports,fallbackAgentId,requireDistinctModels,...task}=item as Record<string,unknown>;
      const input=handoff(task);
      if(!input)return fail('TEAM_INVALID_OR_DUPLICATE_AGENT');
      const target=registry.agents.find(a=>a.id===input.agentId);
      if(!target||!independentTeamAgent(target))return fail('TEAM_TARGET_NOT_INDEPENDENT');
      const dependencies=dependsOn===undefined?[]:dependsOn;
      if(!Array.isArray(dependencies)||dependencies.length>eligible.length||
        dependencies.some(id=>typeof id!=='string'||!id||id.trim()!==id||id.length>120)||
        new Set(dependencies).size!==dependencies.length)return fail('TEAM_INVALID_DEPENDENCIES');
      if(useDependencyReports!==undefined&&typeof useDependencyReports!=='boolean')return fail('TEAM_INVALID_REPORT_MODE');
      if(useDependencyReports===true&&!dependencies.length)return fail('TEAM_INVALID_REPORT_MODE');
      if(requireDistinctModels!==undefined&&(typeof requireDistinctModels!=='boolean'||(requireDistinctModels===true&&useDependencyReports!==true)))return fail('TEAM_INVALID_REVIEW_MODE');
      if(fallbackAgentId!==undefined){
        const fallback=typeof fallbackAgentId==='string'&&registry.agents.find(a=>a.id===fallbackAgentId);
        // Alternative execution is only allowed for tool-free synthesis, never for a write or an uncertain external operation.
        if(useDependencyReports!==true||!fallback||!independentTeamAgent(fallback)||fallback.id===target.id||
          !(fallback.toolPolicy.allow??[]).every(permission=>(target.toolPolicy.allow??[]).includes(permission)))return fail('TEAM_INVALID_FALLBACK');
      }
      nodes.push({agentId:input.agentId,task,dependencies:[...dependencies],useDependencyReports:useDependencyReports===true,requireDistinctModels:requireDistinctModels===true,...(typeof fallbackAgentId==='string'?{fallbackAgentId}:{})});
    }
    if(new Set(nodes.map(n=>n.agentId)).size!==nodes.length)return fail('TEAM_INVALID_OR_DUPLICATE_AGENT');
    const reserved=nodes.flatMap(n=>n.fallbackAgentId?[n.agentId,n.fallbackAgentId]:[n.agentId]);
    if(new Set(reserved).size!==reserved.length)return fail('TEAM_INVALID_FALLBACK');
    const waves=teamWaves(nodes);
    if(!waves)return fail('TEAM_INVALID_DEPENDENCIES');
    if(Number.isFinite(maxFanOut)&&count(runLedger)+reserved.length>maxFanOut)return fail('DELEGATION_FANOUT_EXCEEDED');
    // Topological waves validate the entire graph, but are not execution barriers.
    // A ready specialist waits only for its own prerequisites; unrelated slow work
    // cannot delay a downstream branch. Each node has exactly one promise.
    // All calls still go through the existing authorization, ledger and run budget.
    const reportChars=Math.min(4500,Math.floor(60_000/raw.length));
    const receipts=new Map<string,TeamReceipt>();
    const jobs=new Map<string,Promise<TeamReceipt>>();
    const runNode=async(node:TeamNode):Promise<TeamReceipt>=>{
        const agentId=node.agentId;
        if(signal?.aborted||parentSignal?.aborted)return {agentId,ok:false,error:'DELEGATION_CANCELLED'};
        if(node.dependencies.some(id=>receipts.get(id)?.ok!==true))return {agentId,ok:false,error:'TEAM_DEPENDENCY_FAILED'};
        try{
          let dependencyReports:DependencyReport[]|undefined;
          if(node.useDependencyReports){
            const perReport=Math.min(1600,Math.floor(6000/node.dependencies.length));
            dependencyReports=node.dependencies.map(id=>{
              const r=receipts.get(id);
              if(!r?.ok)throw Error('TEAM_DEPENDENCY_FAILED');
              return {agentId:r.executedBy??id,content:r.content.slice(0,perReport),truncated:r.truncated||r.content.length>perReport};
            });
            if(!encodeDependencyReports(dependencyReports))return {agentId,ok:false,error:'TEAM_REPORT_CONTEXT_UNSAFE'};
          }
          const predecessorModels=node.dependencies.map(id=>{const r=receipts.get(id);return modelEvidence(r?.ok?r.models:[]);});
          if(node.requireDistinctModels&&predecessorModels.some(models=>!models.size))return {agentId,ok:false,error:'TEAM_MODEL_EVIDENCE_MISSING'};
          const previousModels=new Set(predecessorModels.flatMap(models=>[...models]));
          const attempts:TeamAttempt[]=[];
          const execute=async(executedBy:string):Promise<TeamReceipt>=>{
            const result=await delegate({...node.task,agentId:executedBy},{depth:0,signal,dependencyReports});
            if(!result.ok){attempts.push({executedBy,error:result.error});return {agentId,ok:false,error:result.error};}
            const value=result.value;const models=value.models??[];
            if(node.requireDistinctModels){
              const actual=modelEvidence(models);
              const error=!actual.size?'TEAM_MODEL_EVIDENCE_MISSING':[...actual].some(id=>previousModels.has(id))?'TEAM_MODEL_NOT_DISTINCT':null;
              if(error){attempts.push({executedBy,error});return {agentId,ok:false,error};}
            }
            attempts.push({executedBy,error:null});
            return {agentId,ok:true,models,content:value.content.slice(0,reportChars),truncated:value.content.length>reportChars,...(executedBy!==agentId?{executedBy}:{}),...(node.requireDistinctModels?{distinctModelEvidence:true as const}:{})};
          };
          let receipt=await execute(agentId);
          if(!receipt.ok&&node.fallbackAgentId&&SYNTHESIS_RETRYABLE.has(receipt.error)&&!signal?.aborted&&!parentSignal?.aborted){
            receipt=await execute(node.fallbackAgentId);
          }
          return node.fallbackAgentId||node.requireDistinctModels?{...receipt,attempts}:receipt;
        }catch{return {agentId,ok:false,error:'DELEGATED_AGENT_FAILED'};}
    };
    for(const wave of waves)for(const node of wave){
      const prerequisites=node.dependencies.map(id=>jobs.get(id)!);
      const run=prerequisites.length?Promise.all(prerequisites).then(()=>runNode(node)):runNode(node);
      jobs.set(node.agentId,run.then(result=>{receipts.set(node.agentId,result);return result;}));
    }
    await Promise.all(jobs.values());
    // Return request order, not completion order; no phantom ledger entries
    // are created for blocked nodes that did not execute.
    const results=nodes.map(n=>receipts.get(n.agentId)!);
    const completed=results.filter(r=>r.ok===true).length;
    const cancelled=results.filter(r=>r.ok===false&&r.error==='DELEGATION_CANCELLED').length;
    const failed=results.length-completed-cancelled;
    const state=completed===results.length?'complete':completed>0?'partial':cancelled===results.length?'cancelled':'failed';
    const blocked=results.filter(r=>r.ok===false&&r.error==='TEAM_DEPENDENCY_FAILED').length;
    const value={requested:results.length,completed,failed,cancelled,blocked,state,results,deliveryVerified:false};
    // Retain every receipt for direct callers; the tool boundary will report
    // a failed tool when there is no usable expert report. Partial results
    // remain available for synthesis, without asserting overall completion.
    return completed>0?{ok:true as const,value}:{...fail(state==='cancelled'?'TEAM_CANCELLED':'TEAM_NO_SUCCESS'),value};
  }
  return Object.freeze({delegate,delegateBatch});
}