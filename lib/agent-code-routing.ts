import {GPT_OSS_120B} from './model-ids.ts';
import {deliveryRepairModel} from './agent-continuation-recovery.ts';
type Model={model:string;ready:boolean};
type Lane='editor'|'reviewer';
type Outcome='accepted'|'invalid'|'truncated'|'timeout'|'review_rejected'|'provider_error';
/** A thrown model call is a deadline only when the call's own signal ran out
 * or the error is an abort/timeout; anything else is a provider error, which
 * lowers the model's rank but never marks it as one to avoid. */
export function modelFailureOutcome(error:unknown,signal?:AbortSignal):'timeout'|'provider_error'{
 if(signal?.aborted)return 'timeout';
 const name=error&&typeof error==='object'&&'name' in error?String((error as {name:unknown}).name):'';
 return name==='TimeoutError'||name==='AbortError'?'timeout':'provider_error';
}
/** Task-local ranking learns from complete proposals, not HTTP headers.
 * No global model penalties for semantic failures. Avoid slow reasoning
 * defaults for exact JSON generation where a ready fast model exists. */
export function createCodeRouting(){
 const scores=new Map<string,number>();
 const outcomes=new Map<string,{success:number;failed:number;timeouts:number}>();
 const key=(model:string,lane:Lane)=>lane+':'+model;
 const record=(model:string,outcome:Outcome,lane:Lane='editor')=>{
  if(!model||model.length>260)return;
  const weight:Record<Outcome,number>={accepted:6,invalid:-2,truncated:-4,timeout:-5,review_rejected:-3,provider_error:-3};
  const id=key(model,lane);
  scores.set(id,Math.max(-30,Math.min(30,(scores.get(id)??0)+weight[outcome])));
  const stats=outcomes.get(id)??{success:0,failed:0,timeouts:0};
  if(outcome==='accepted')stats.success++;else stats.failed++;
  if(outcome==='timeout')stats.timeouts++;
  outcomes.set(id,stats);
 };
 const choose=(chain:readonly Model[],tried:ReadonlySet<string>,lane:Lane='editor',complexity:'normal'|'complex'='normal')=>{
  const candidates=chain.filter(row=>deliveryRepairModel([row],tried)!==null);
  const rank=(id:string)=>{
   const fast=/lightning|bolt|flash|instruct|coder|code-/i.test(id)?4:0;
   const stats=outcomes.get(key(id,lane));
   const powerful=/ultra|mistral-large|step-5|glm-5|kimi|qwen.*coder|deepseek/i.test(id)?10:0;
   const dedicatedPrior=id===GPT_OSS_120B?18:0;
   const sizePrior=complexity==='complex'?powerful-(/bolt|lightning/i.test(id)?6:0):fast;
   const penalty=stats&&stats.success===0&&stats.failed>=2?8:0;
   return (scores.get(key(id,lane))??0)-penalty+sizePrior+dedicatedPrior;
  };
  return candidates.sort((a,b)=>rank(b.model)-rank(a.model))[0]?.model??null;
 };
 const shouldAvoid=(model:string,lane:Lane='editor')=>{const s=outcomes.get(key(model,lane));return Boolean(s&&s.success===0&&s.timeouts>=1);};
 return {record,choose,shouldAvoid};
}
/** Reuse the already-supported Lightning provider flag, including exact
 * requests that intentionally bypass the general model router. */
export function structuredCodePayload<T extends Record<string,unknown>>(payload:T,model:string):T&{model:string}{
 const next={...payload,model} as T&{model:string;chat_template_kwargs?:unknown};
 if(/lightning/i.test(model))next.chat_template_kwargs={enable_thinking:false};
 else delete next.chat_template_kwargs;
 return next;
}

/** Model-only deadlines are independent of the durable task deadline.
 * Never apply these to GitHub writes or CI. A late provider result cannot
 * become an accepted proposal after the local deadline. */
export async function boundedCodeCall<T>(signal:AbortSignal,ms:number,work:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 const bounded=AbortSignal.any([signal,AbortSignal.timeout(ms)]);
 bounded.throwIfAborted();
 let onAbort:()=>void=()=>{};
 const stopped=new Promise<never>((_,reject)=>{onAbort=()=>reject(bounded.reason);bounded.addEventListener('abort',onAbort,{once:true});});
 try{
  const result=await Promise.race([Promise.resolve().then(()=>{bounded.throwIfAborted();return work(bounded);}),stopped]);
  bounded.throwIfAborted();return result;
 }finally{bounded.removeEventListener('abort',onAbort);}
}
export const CODE_FILE_BUDGET_MS=180_000;
export const CODE_EDITOR_BUDGET_MS=35_000;
export const CODE_REVIEW_BUDGET_MS=25_000;
/** Keep both complete sources, never truncate the actual edit under review.
 * Optional dependency excerpts may be dropped when the dedicated lane would
 * otherwise reject the request solely because of duplicate context. */
export function boundedReviewInput<T extends {relatedSources:readonly unknown[]}>(input:T,limit=47_000):T{
 const bytes=(v:unknown)=>Buffer.byteLength(JSON.stringify(v));
 if(bytes(input)<=limit)return input;
 let relatedSources=[...input.relatedSources];
 while(relatedSources.length&&bytes({...input,relatedSources})>limit)relatedSources.pop();
 return {...input,relatedSources};
}
