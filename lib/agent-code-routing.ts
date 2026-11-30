import {deliveryRepairModel} from './agent-continuation-recovery.ts';
type Model={model:string;ready:boolean};
type Outcome='accepted'|'invalid'|'truncated'|'timeout'|'review_rejected';
/** Task-local ranking learns from complete proposals, not HTTP headers.
 * No global model penalties for semantic failures. Avoid slow reasoning
 * defaults for exact JSON generation where a ready fast model exists. */
export function createCodeRouting(){
 const scores=new Map<string,number>();
 const record=(model:string,outcome:Outcome)=>{
  if(!model||model.length>260)return;
  const weight:Record<Outcome,number>={accepted:6,invalid:-2,truncated:-4,timeout:-5,review_rejected:-3};
  scores.set(model,Math.max(-20,Math.min(20,(scores.get(model)??0)+weight[outcome])));
 };
 const choose=(chain:readonly Model[],tried:ReadonlySet<string>,lane:'editor'|'reviewer'='editor')=>{
  const candidates=chain.filter(row=>deliveryRepairModel([row],tried)!==null);
  const rank=(id:string)=>{
   const fast=/lightning|bolt|flash|instruct|coder|code-/i.test(id)?4:0;
   return (lane==='editor'?(scores.get(id)??0):0)+fast;
  };
  return candidates.sort((a,b)=>rank(b.model)-rank(a.model))[0]?.model??null;
 };
 return {record,choose};
}
/** Reuse the already-supported Lightning provider flag, including exact
 * requests that intentionally bypass the general model router. */
export function structuredCodePayload<T extends Record<string,unknown>>(payload:T,model:string):T&{model:string}{
 const next={...payload,model} as T&{model:string;chat_template_kwargs?:unknown};
 if(/lightning/i.test(model))next.chat_template_kwargs={enable_thinking:false};
 else delete next.chat_template_kwargs;
 return next;
}
