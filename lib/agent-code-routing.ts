import {deliveryRepairModel} from './agent-continuation-recovery.ts';
type Model={model:string;ready:boolean};
type Outcome='accepted'|'invalid'|'truncated'|'timeout'|'review_rejected'|'provider_error';
/** Task-local ranking learns from complete proposals, not HTTP headers.
 * No global model penalties for semantic failures. Avoid slow reasoning
 * defaults for exact JSON generation where a ready fast model exists. */
export function createCodeRouting(){
 const scores=new Map<string,number>();
 const outcomes=new Map<string,{success:number;failed:number;timeouts:number}>();
 const record=(model:string,outcome:Outcome)=>{
  if(!model||model.length>260)return;
  const weight:Record<Outcome,number>={accepted:6,invalid:-2,truncated:-4,timeout:-5,review_rejected:-3,provider_error:-3};
  scores.set(model,Math.max(-30,Math.min(30,(scores.get(model)??0)+weight[outcome])));
  const stats=outcomes.get(model)??{success:0,failed:0,timeouts:0};
  if(outcome==='accepted')stats.success++;else stats.failed++;
  if(outcome==='timeout')stats.timeouts++;
  outcomes.set(model,stats);
 };
 const reviews=new Map<string,number>();
 const recordReview=(model:string,valid:boolean)=>{if(model&&model.length<=260)reviews.set(model,Math.max(-12,Math.min(12,(reviews.get(model)??0)+(valid?2:-4))));};
 const choose=(chain:readonly Model[],tried:ReadonlySet<string>,lane:'editor'|'reviewer'='editor',complexity:'normal'|'complex'='normal')=>{
  const candidates=chain.filter(row=>deliveryRepairModel([row],tried)!==null);
  const rank=(id:string)=>{
   const fast=/lightning|bolt|flash|instruct|coder|code-/i.test(id)?4:0;
   const stats=outcomes.get(id);
   const powerful=/ultra|mistral-large|step-5|glm-5|kimi|qwen.*coder|deepseek/i.test(id)?10:0;
   const sizePrior=complexity==='complex'?powerful-(/bolt|lightning/i.test(id)?6:0):fast;
   const penalty=stats&&stats.success===0&&stats.failed>=2?8:0;
   return (lane==='editor'?(scores.get(id)??0)-penalty+sizePrior:fast+(reviews.get(id)??0));
  };
  return candidates.sort((a,b)=>rank(b.model)-rank(a.model))[0]?.model??null;
 };
 const shouldAvoid=(model:string)=>{const s=outcomes.get(model);return Boolean(s&&s.success===0&&s.timeouts>=2);};
 return {record,recordReview,choose,shouldAvoid};
}
/** Reuse the already-supported Lightning provider flag, including exact
 * requests that intentionally bypass the general model router. */
export function structuredCodePayload<T extends Record<string,unknown>>(payload:T,model:string):T&{model:string}{
 const next={...payload,model} as T&{model:string;chat_template_kwargs?:unknown};
 if(/lightning/i.test(model))next.chat_template_kwargs={enable_thinking:false};
 else delete next.chat_template_kwargs;
 return next;
}
