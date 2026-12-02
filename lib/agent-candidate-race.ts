/** Race no more than two distinct generation candidates. A winner is a
 * locally validated candidate, never a GitHub mutation. All writes remain
 * serial and independently reviewed. If neither validates, retain one
 * diagnostic result for repair. */
export async function raceCandidates<T>(models:readonly string[],signal:AbortSignal,generate:(model:string,signal:AbortSignal)=>Promise<T>,valid:(result:T)=>boolean){
 const selected=[...new Set(models)].slice(0,2);
 const controller=new AbortController();
 const combined=AbortSignal.any([signal,controller.signal]);
 const failures:string[]=[];
 const timedOut:string[]=[];
 const results:{model:string;result:T}[]=[];
 const tasks=selected.map(async model=>{
  try{
   const result=await generate(model,combined);
   if(combined.aborted)throw Error('CANDIDATE_ABORTED');
   const row={model,result};results.push(row);
   if(!valid(result))throw Error('INVALID_CANDIDATE');
   return row;
  }catch(error){
   if(!results.some(r=>r.model===model)){
    if(signal.aborted&&signal.reason?.name==='TimeoutError')timedOut.push(model);
    else if(!combined.aborted)failures.push(model);
   }
   throw error;
  }
 });
 try{
  const winner=await Promise.any(tasks);
  return {winner,results:[...results],failures:[...failures],timedOut:[...timedOut]};
 }catch{
  return {winner:signal.aborted?null:results[0]??null,results:[...results],failures:[...failures],timedOut:[...timedOut]};
 }finally{controller.abort();}
}
