/** Race at most two generation candidates, with an explicit abort boundary.
 * A locally valid candidate is not a mutation. A non-cooperative transport
 * cannot keep the caller awaiting its promise after the task deadline.
 * Late results and sibling cancellation never become delivery evidence. */
export async function raceCandidates<T>(models:readonly string[],signal:AbortSignal,generate:(model:string,signal:AbortSignal)=>Promise<T>,valid:(result:T)=>boolean){
 const selected=[...new Set(models)].slice(0,2);
 const controller=new AbortController();
 const combined=AbortSignal.any([signal,controller.signal]);
 const failures:string[]=[];
 const pending=new Set(selected);
 const results:{model:string;result:T}[]=[];
 const snapshot=(winner:{model:string;result:T}|null)=>({winner,results:[...results],failures:[...failures],timedOut:signal.aborted&&signal.reason?.name==='TimeoutError'?[...pending]:[]});
 if(signal.aborted||!selected.length)return snapshot(null);
 let onAbort!:()=>void;
 const aborted=new Promise<null>(resolve=>{onAbort=()=>resolve(null);signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();});
 const tasks=selected.map(async model=>{
  try{
   const result=await generate(model,combined);
   if(combined.aborted)throw Error('CANDIDATE_ABORTED');
   const row={model,result};results.push(row);
   if(!valid(result))throw Error('INVALID_CANDIDATE');
   return row;
  }catch(error){
   if(!combined.aborted&&!results.some(r=>r.model===model))failures.push(model);
   throw error;
  }finally{
   // Keep interrupted candidates pending for deadline attribution.
   if(!combined.aborted)pending.delete(model);
  }
 });
 try{
  const winner=await Promise.race([Promise.any(tasks).catch(()=>results[0]??null),aborted]);
  return snapshot(signal.aborted?null:winner);
 }finally{signal.removeEventListener('abort',onAbort);controller.abort();}
}
