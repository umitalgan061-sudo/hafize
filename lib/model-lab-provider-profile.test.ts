import {describe,it,expect} from 'vitest';
import {KIMI_K31_PRO,OMNI,modelLabChatPayload,productionLabCandidates,modelLabRequestTimeout,textOnlyLabModel} from './model-lab-provider-profile.ts';
describe('Kimi laboratory API profile',()=>{
 it('uses the documented request fields and retains tool/message definitions',()=>{
 const tools=[{type:'function',function:{name:'benchmark_echo'}}];
 const messages=[{role:'user',content:'synthetic'}];
 const body={model:KIMI_K31_PRO,messages,tools,max_tokens:256,temperature:0,tool_choice:'auto',stream:false};
 expect(modelLabChatPayload(body)).toEqual({model:KIMI_K31_PRO,messages,tools,max_tokens:1024,stream:false,seed:0,reasoning_effort:'low'});
 expect(body.temperature).toBe(0);
 });
 it('does not modify other models and keeps text-only specialists out of production routing',()=>{
 const body={model:'nvidia/example',temperature:0};
 expect(modelLabChatPayload(body)).toBe(body);
 expect(productionLabCandidates(['nvidia/example',KIMI_K31_PRO,OMNI])).toEqual(['nvidia/example',KIMI_K31_PRO]);
 });
 it('keeps Nano Omni as a multimodal lab specialist without unverified tool calling',()=>{
  expect(textOnlyLabModel(OMNI)).toBe(true);
  expect(productionLabCandidates(['nvidia/example',OMNI])).toEqual(['nvidia/example']);
 });
});

it('extends only the exact Kimi chat probe timeout',()=>{expect(modelLabRequestTimeout('/chat/completions',{model:KIMI_K31_PRO})).toBe(90000);expect(modelLabRequestTimeout('/chat/completions',{model:'nvidia/example'})).toBe(35000);expect(modelLabRequestTimeout('/models',null)).toBe(35000);});

it('uses documented Inkling effort and preserves tools and streaming',async()=>{const {INKLING_MINI,INKLING_SMALL}=await import('./model-lab-provider-profile.ts');for(const model of [INKLING_MINI,INKLING_SMALL]){const body={model,stream:true,max_tokens:256,tools:[{type:'function'}],messages:[{role:'user',content:'synthetic'}]};expect(modelLabChatPayload(body)).toEqual({...body,max_tokens:1024,reasoning_effort:'low'});expect(modelLabRequestTimeout('/chat/completions',body)).toBe(90000);}});
