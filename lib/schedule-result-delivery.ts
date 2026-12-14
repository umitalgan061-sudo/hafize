import type {TaskResults} from './task-results.ts';
type Input={ownerId?:string|null;scheduleId:string;traceId:string;task:string;finalAttempt?:boolean;signal?:AbortSignal};
type Outcome={ok:boolean;content?:string;error?:string};
const unavailable=()=>({ok:false as const,error:'SCHEDULE_RESULT_STORAGE_UNAVAILABLE'});
/** One process-local pending outcome per worker lane, plus owner-bound encrypted
 * completed records. A storage error must not cause a successful model call to
 * be rerun just to save its answer. No cross-process exactly-once claim. */
export function createScheduleResultDelivery({results,execute}:{results:TaskResults;execute:(input:Input)=>Promise<Outcome>}){
 const pending=new Map<string,Outcome>();
 const MAX_PENDING=16;
 const executionKey=(input:Input)=>JSON.stringify([input.scheduleId,input.traceId]);
 async function run(input:Input):Promise<Outcome>{
  if(input.signal?.aborted)return {ok:false,error:'SCHEDULE_LEASE_LOST'};
  if(!input.ownerId)return execute(input);
  const owner=input.ownerId,key=executionKey(input),scope=JSON.stringify([owner,key]);
  try{
   const prior=results.readExecution(owner,key);
   if(prior){pending.delete(scope);return {ok:prior.ok,content:prior.content,error:prior.error};}
  }catch{return unavailable();}
  let outcome=pending.get(scope);
  if(!outcome){
   if(pending.size>=MAX_PENDING)return unavailable();
   outcome=await execute(input);
   if(input.signal?.aborted)return {ok:false,error:'SCHEDULE_LEASE_LOST'};
   if(!outcome.ok&&!input.finalAttempt)return outcome;
   // Store only the bounded delivery fields, never a ledger or raw tool payload.
   outcome={ok:outcome.ok,content:String(outcome.content??'').slice(0,20000),error:String(outcome.error??'').slice(0,120)};
   pending.set(scope,outcome);
  }
  if(input.signal?.aborted)return {ok:false,error:'SCHEDULE_LEASE_LOST'};
  try{const id=results.record({ownerId:owner,task:input.task,ok:outcome.ok,content:outcome.content??'',error:outcome.error??'',executionKey:key});if(!id)return unavailable();pending.delete(scope);return outcome;}catch{return unavailable();}
 }
 return {run,status:()=>({pending:pending.size})};
}
