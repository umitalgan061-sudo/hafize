/** Fixed hosted API contract: https://build.nvidia.com/perplexity-ai/pplx-decider-v1-3/apireference
 * Synthetic classification only. No conversation data, authorization, or external action. */
export const DECIDER_MODEL='perplexity-ai/pplx-decider-v1.3';
export function deciderProbePayload(){
  const question=(instructions:string)=>({type:'noul',instructions,criteria:{true:'The statement explicitly supports the claim.',false:'The statement explicitly contradicts the claim.'}});
  return {model:DECIDER_MODEL,state:'Synthetic statement: The blue box contains three red balls and zero green balls.',questions:{
    positive:question('Does the statement say that the blue box contains three red balls?'),
    negative:question('Does the statement say that the blue box contains one green ball?')
  }};
}
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
export function validateDeciderProbe(value:unknown){
  const data=object(value);
  const fail=():never=>{throw Error('MODEL_LAB_INVALID_DECIDER_RESPONSE');};
  if(!data||(data.model!==DECIDER_MODEL&&data.model!=='pplx-decider-v1.3'))return fail();
  const answers=object(data.answers),usage=object(data.usage);
  if(!answers||Object.keys(answers).length!==2||!usage||typeof usage.input_tokens!=='number'||!Number.isSafeInteger(usage.input_tokens)||usage.input_tokens<0||typeof usage.output_tokens!=='number'||!Number.isSafeInteger(usage.output_tokens)||usage.output_tokens<0)return fail();
  const score=(name:string)=>{const answer=object(answers[name]);const p=answer?.noul;if(answer?.type!=='noul'||typeof p!=='number'||!Number.isFinite(p)||p<0||p>1)return fail();return p;};
  return {positive:score('positive'),negative:score('negative')};
}
