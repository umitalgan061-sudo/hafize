import {describe,expect,it,vi} from 'vitest';
import {createModelProviderRuntime} from './model-provider-runtime.ts';
const request={model:'qwen3-8b',messages:[{role:'user',content:'Merhaba'}],stream:false,max_tokens:32};
describe('model provider runtime',()=>{
 it('defaults local provider to disabled',()=>{
  const r=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:''},nvidiaComplete:async()=>({ok:true})});
  expect(r.publicStatus()).toEqual({defaultProvider:'nvidia',localEnabled:false});expect(r.resolve()).toBe('nvidia');
 });
 it('accepts Ollama and local NIM configuration',()=>{
  const o=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'ollama'},nvidiaComplete:async()=>({}),fetchImpl:async()=>Response.json({model:'qwen',message:{role:'assistant',content:'local'}})});
  expect(o.publicStatus().localEnabled).toBe(true);expect(o.resolve('local')).toBe('local');
  const n=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'nim'},nvidiaComplete:async()=>({}),fetchImpl:async()=>Response.json({choices:[{message:{role:'assistant',content:'local'}}]})});
  expect(n.resolve('local')).toBe('local');
 });
 it('routes OpenAI-compatible local inference without touching cloud',async()=>{
  const cloud=vi.fn(async()=>({source:'nvidia'}));
  const f=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({model:request.model,choices:[{message:{role:'assistant',content:'yerel cevap'},finish_reason:'stop'}]}));
  const r=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'openai-compatible',HAFIZE_LOCAL_MODEL_BASE_URL:'http://127.0.0.1:1234/v1',HAFIZE_LOCAL_MODEL_API_KEY:'local-token',NVIDIA_API_KEY:'cloud-secret'},nvidiaComplete:cloud,fetchImpl:f});
  const result=await r.complete({provider:'local',payload:request});
  expect(result).toMatchObject({provider:'local',result:{choices:[{message:{content:'yerel cevap'}}]}});
  expect(String(f.mock.calls[0]?.[0])).toBe('http://127.0.0.1:1234/v1/chat/completions');
  expect(new Headers(f.mock.calls[0]?.[1]?.headers).get('authorization')).toBe('Bearer local-token');
  expect(cloud).not.toHaveBeenCalled();
 });
});
