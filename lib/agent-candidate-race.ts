/** A provider or adapter can ignore AbortSignal. Stop waiting locally, reject
 * late receipts, and observe late rejections. This does NOT prove that a remote
 * mutation stopped; callers must reconcile such writes instead of replaying. */
export async function abortableAgentCall<T>(signal:AbortSignal,work:()=>Promise<T>):Promise<T>{
 signal.throwIfAborted();
 let onAbort:()=>void=()=>{};
 const stopped=new Promise<never>((_,reject)=>{
  onAbort=()=>reject(signal.reason);
  signal.addEventListener('abort',onAbort,{once:true});
 });
 try{
  const value=await Promise.race([Promise.resolve().then(()=>{signal.throwIfAborted();return work();}),stopped]);
  signal.throwIfAborted();
  return value;
 }finally{signal.removeEventListener('abort',onAbort);}
}

/** Race no more than two distinct generation candidates. A winner is a
 * locally validated candidate, never a GitHub mutation. All writes remain
 * serial and independently reviewed. If neither validates, retain one
 * diagnostic result for repair. `interrupted` lists failed candidates that
 * were stopped by the caller's signal (deadline or cancellation), so callers
 * can tell a slow model from a provider that actually errored. */
export async function raceCandidates<T>(models:readonly string[],signal:AbortSignal,generate:(model:string,signal:AbortSignal)=>Promise<T>,valid:(result:T)=>boolean){
 const selected=[...new Set(models.map(model=>model.trim()).filter(Boolean))].slice(0,2);
 const controller=new AbortController();
 const combined=AbortSignal.any([signal,controller.signal]);
 const failures:string[]=[];
 const interrupted:string[]=[];
 const results:{model:string;result:T}[]=[];
 const tasks=selected.map(async model=>{
  try{
   const result=await abortableAgentCall(combined,()=>generate(model,combined));
   if(combined.aborted)throw Error('CANDIDATE_ABORTED');
   const row={model,result};results.push(row);
   if(!valid(result))throw Error('INVALID_CANDIDATE');
   combined.throwIfAborted();
   return row;
  }catch(error){
   if(!controller.signal.aborted&&!results.some(r=>r.model===model)){failures.push(model);if(signal.aborted)interrupted.push(model);}
   throw error;
  }
 });
 try{
  const winner=await Promise.any(tasks);
  signal.throwIfAborted();
  return {winner,results:[...results],failures:[...failures],interrupted:[...interrupted]};
 }catch{
  return {winner:null,results:[...results],failures:[...failures],interrupted:[...interrupted]};
 }finally{controller.abort();}
}
