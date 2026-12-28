import {KIMI_K31_PRO,NEMOTRON_NANO_OMNI} from './model-ids.ts';
export {KIMI_K31_PRO};
/** Kimi K3.1 Pro API contract: chat/completions, seed, max_tokens, stream,
 * reasoning_effort, messages and optional tools. Do not send unlisted knobs. */
export const GEMMA_4='google/gemma-4-31b-it';
export const INKLING_MINI='thinkingmachines/inkling-2-mini';
export const INKLING_SMALL='thinkingmachines/inkling-2-small';
export const INKLING_MODELS=Object.freeze([INKLING_MINI,INKLING_SMALL]);
export const isInklingModel=(id:unknown):boolean=>id===INKLING_MINI||id===INKLING_SMALL;
export const OMNI=NEMOTRON_NANO_OMNI;
// These published text contracts do not document function-call request fields.
export const textOnlyLabModel=(id:unknown)=>id===GEMMA_4||id===OMNI;
export function modelLabChatPayload(body:Record<string,unknown>):Record<string,unknown>{
 if(isInklingModel(body.model))return {...body,reasoning_effort:'low',max_tokens:Math.max(1024,Number(body.max_tokens)||0)};
 if(textOnlyLabModel(body.model)){const {tools:_tools,tool_choice:_choice,...rest}=body;return {...rest,max_tokens:Math.max(1024,Number(rest.max_tokens)||0),seed:0,...(body.model===OMNI?{reasoning_budget:256}:{})};}
 if(body.model!==KIMI_K31_PRO)return body;
 const {temperature:_temperature,tool_choice:_toolChoice,...rest}=body;
 return {...rest,seed:0,reasoning_effort:'low',max_tokens:Math.max(1024,typeof rest.max_tokens==='number'?rest.max_tokens:0)};
}
/** Eligible chat candidates only. The model laboratory's preferred() is the actual automatic-promotion gate:
 * Kimi must pass fresh Turkish, reasoning, coding and tool-follow-up evidence before the router can rank it.
 * Specialist and text-only lab models remain excluded from the generic production chat router. */
export function productionLabCandidates(ids:readonly string[]):string[]{
 return ids.filter(id=>!textOnlyLabModel(id));
}

/** Only the exact Kimi chat test uses a longer first-response allowance. */
export function modelLabRequestTimeout(path:string,body:Record<string,unknown>|null):number{return path==='/chat/completions'&&(body?.model===KIMI_K31_PRO||isInklingModel(body?.model))?90_000:35_000;}
