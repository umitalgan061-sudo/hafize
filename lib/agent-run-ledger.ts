import { createTaskLedger } from './task-ledger.ts';
import { toolOutcomeStage } from './tool-capability-catalog.ts';
import { createTraceContext, normalizeTaskRelation, assertTraceContinuity } from './trace-consistency.ts';
import type { TaskLedgerEntry, TaskLedgerSnapshot } from './task-ledger.ts';

interface Options { readonly traceId: unknown; readonly agentId: unknown; readonly action?: unknown; readonly now?: () => number; readonly maxEntries?: number; }
export interface AgentRunLedger {
  readonly rootTaskId: string;
  readonly traceId: string;
  readonly recordToolStart: (toolName: unknown, options?: { readonly parentTaskId?: string; readonly toolAgentId?: string }) => TaskLedgerEntry;
  readonly recordToolFinish: (taskId: unknown, result: unknown) => TaskLedgerEntry;
  readonly recordDelegationStart: (targetAgentId: unknown, options?: { readonly parentTaskId?: string }) => TaskLedgerEntry;
  readonly recordDelegationFinish: (taskId: unknown, result: unknown) => TaskLedgerEntry;
  readonly finish: (options?: { readonly ok?: boolean; readonly detail?: unknown }) => TaskLedgerEntry;
  readonly snapshot: () => TaskLedgerSnapshot;
  readonly streamSnapshot: () => TaskLedgerSnapshot;
}
export function createAgentRunLedger({traceId,agentId,action='agent.run',now,maxEntries}:Options):AgentRunLedger{
  const context=createTraceContext(traceId);
  const ledger=createTaskLedger({traceId:context.traceId,now,maxEntries});
  const root=ledger.add({agentId,action,status:'running'});
  const parent=(taskId:string):TaskLedgerEntry=>{const entry=ledger.read(taskId);if(!entry)throw new Error('TASK_PARENT_NOT_FOUND');assertTraceContinuity(context.traceId,entry.traceId);return entry;};
  function recordToolStart(toolName: unknown, opts: { readonly parentTaskId?: string; readonly toolAgentId?: string } = {}): TaskLedgerEntry {
    if (opts === null || typeof opts !== 'object') throw new Error('INVALID_TOOL_TASK_OPTIONS');
    const entryParent=parent(opts.parentTaskId||root.taskId);
    const relation=normalizeTaskRelation({traceId:context.traceId,taskId:root.taskId+':tool:'+String(toolName).replace(/[^a-zA-Z0-9._:-]/g,'_').slice(0,80),parentTaskId:entryParent.taskId});
    const entry=ledger.add({agentId:opts.toolAgentId||String(agentId),action:'tool:'+String(toolName),status:'running',parentTaskId:relation.parentTaskId});
    assertTraceContinuity(context.traceId,entry.traceId);return entry;
  }
  function finishChild(taskId:unknown,result:unknown,kind:'tool'|'delegate'):TaskLedgerEntry{
    const entry=ledger.read(String(taskId));
    if(!entry|| (kind==='tool'&&!entry.action.startsWith('tool:')) || (kind==='delegate'&&entry.action!=='agent.delegate')) throw new Error('INVALID_TASK_ID');
    assertTraceContinuity(context.traceId,entry.traceId);
    const value=result&&typeof result==='object'?result as Record<string,unknown>:{};
    const ok=value.ok===true;
    // A tool that ran is "executed"; only a result that carries its own evidence is "verified".
    const done=kind==='tool'?toolOutcomeStage(result):'ok';
    return ledger.update(entry.taskId,{status:ok?'completed':'failed',detail:ok?done:String(value.error||'TASK_EXECUTION_FAILED').slice(0,120)});
  }
  function recordDelegationStart(targetAgentId: unknown, opts: { readonly parentTaskId?: string } = {}): TaskLedgerEntry {
    if (opts === null || typeof opts !== 'object') throw new Error('INVALID_DELEGATION_OPTIONS');
    const entryParent=parent(opts.parentTaskId||root.taskId);
    const entry=ledger.add({agentId:String(targetAgentId),action:'agent.delegate',status:'running',parentTaskId:entryParent.taskId});
    assertTraceContinuity(context.traceId,entry.traceId);return entry;
  }
  return Object.freeze({
    rootTaskId:root.taskId,traceId:context.traceId,recordToolStart,
    recordToolFinish:(taskId:unknown,result:unknown)=>finishChild(taskId,result,'tool'),
    recordDelegationStart,
    recordDelegationFinish:(taskId:unknown,result:unknown)=>finishChild(taskId,result,'delegate'),
    finish: (opts: { readonly ok?: boolean; readonly detail?: unknown } = {}) => ledger.update(root.taskId, { status: opts.ok === false ? 'failed' : 'completed', detail: opts.detail == null ? null : String(opts.detail).slice(0, 120) }),
    snapshot:ledger.snapshot,
    streamSnapshot:()=>projectAgentLedgerForStream(ledger.snapshot())
  });
}
/** Keep final SSE frames bounded even when a long job has thousands of ledger rows.
 * Full in-process snapshot is still available to the runtime and JSON callers.
 */
export function projectAgentLedgerForStream(snapshot:TaskLedgerSnapshot):TaskLedgerSnapshot{
 const all=snapshot.entries;
 const entries:TaskLedgerEntry[]=[];
 let bytes=0;
 for(const entry of [...all.slice(0,1),...all.slice(1).reverse()]){
  const size=Buffer.byteLength(JSON.stringify(entry),'utf8')+1;
  if(bytes+size>64*1024||entries.length>=120)break;
  entries.push(entry);bytes+=size;
 }
 const ordered=entries.length?[entries[0]!,...entries.slice(1).reverse()]:[];
 return Object.freeze({...snapshot,entries:Object.freeze(ordered),totalEntries:all.length,omittedEntries:all.length-ordered.length,truncated:ordered.length<all.length});
}
