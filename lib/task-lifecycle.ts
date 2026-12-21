// One vocabulary for where a task stands, whatever runs it. The orchestrator
// stores its own run status; this maps it, with what the process knows right
// now (is the run live in this process?), onto the states a person follows.
// Nothing here changes a run; it only names its state truthfully.
export const TASK_STATES=['queued','planning','running','waiting_for_user','paused','retrying','completed','failed','cancelled'] as const;
export type TaskState=typeof TASK_STATES[number];
export type TaskLifecycle={state:TaskState;reason:string|null;terminal:boolean};

type StepLike={status:string;attempts:number;error?:string};
type RunLike={status:string;phase?:string;abortReason?:string;steps:Record<string,StepLike>};

const TERMINAL=new Set<TaskState>(['completed','failed','cancelled']);
const at=(state:TaskState,reason:string|null=null):TaskLifecycle=>({state,reason,terminal:TERMINAL.has(state)});

export function runLifecycle(run:RunLike,active:boolean):TaskLifecycle{
 const reason=run.abortReason??null;
 switch(run.status){
  case 'succeeded':return at('completed');
  case 'failed':return at('failed',reason);
  case 'awaiting_approval':return at('waiting_for_user','approval');
  case 'running':{
   // Planning is a real persisted phase, before any executable steps exist.
   // It cannot be resumed after a process restart because no plan checkpoint exists yet.
   if(run.phase==='planning')return active?at('planning'):at('paused','interrupted');
   // A stored "running" with no live run means the process stopped under it.
   if(!active)return at('paused','interrupted');
   // A step keeps its last error while it waits out the backoff and tries again.
   const retry=Object.values(run.steps).some(s=>s.status==='running'&&s.attempts>0&&Boolean(s.error));
   return at(retry?'retrying':'running');
  }
  case 'aborted':
   if(reason==='paused')return at('paused','paused');
   if(reason==='cancelled')return at('cancelled');
   if(reason==='detached_execution_interrupted')return at('paused','interrupted');
   // An external action whose result is unknown is never repeated by itself.
   if(reason==='mutation_reconciliation_required')return at('waiting_for_user','reconcile');
   return at('failed',reason);
  default:return at('failed','unknown_status');
 }
}
