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
 it('discovers and routes DeepSeek Web aliases through the authenticated loopback proxy',async()=>{
  const cloud=vi.fn(async()=>({source:'nvidia'}));
  const f=vi.fn(async(url:RequestInfo|URL,_init?:RequestInit)=>{
   if(String(url).endsWith('/models'))return Response.json({data:[{id:'deepseek-chat'},{id:'deepseek-reasoner'},{id:'deepseek-chat-search'}]});
   return Response.json({model:'deepseek-reasoner',choices:[{message:{role:'assistant',content:'Akıl yürütülmüş yanıt'},finish_reason:'stop'}]});
  });
  const r=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'deepseek-web',HAFIZE_LOCAL_MODEL_API_KEY:'local-proxy-secret'},nvidiaComplete:cloud,fetchImpl:f});
  expect(await r.models()).toEqual(['deepseek-chat','deepseek-reasoner','deepseek-chat-search']);
  const result=await r.complete({provider:'local',payload:{...request,model:'deepseek-reasoner'}});
  expect(result).toMatchObject({provider:'local',result:{choices:[{message:{content:'Akıl yürütülmüş yanıt'}}]}});
  expect(String(f.mock.calls[0]?.[0])).toBe('http://127.0.0.1:9655/v1/models');
  expect(String(f.mock.calls[1]?.[0])).toBe('http://127.0.0.1:9655/v1/chat/completions');
  expect(new Headers(f.mock.calls[1]?.[1]?.headers).get('authorization')).toBe('Bearer local-proxy-secret');
  expect(cloud).not.toHaveBeenCalled();
 });
 it('refuses DeepSeek Web on Render because Render loopback is not the user desktop',()=>{
  expect(()=>createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'deepseek-web',RENDER_SERVICE_ID:'srv-render'},nvidiaComplete:async()=>({})})).toThrow('INVALID_PROVIDER_RUNTIME:deepseek_web_requires_local_server');
 });
 it('connects to OpenLapwing through its loopback OpenAI-compatible gateway',async()=>{
  const cloud=vi.fn(async()=>({source:'nvidia'}));
  const chat=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({model:'coding-primary',choices:[{message:{role:'assistant',content:'OpenLapwing yanıtı'},finish_reason:'stop'}]}));
  const fetchImpl=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
   if(String(url).endsWith('/models'))return Response.json({data:[{id:'coding-primary'}]});
   return chat(url,init);
  });
  const r=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'openlapwing',NVIDIA_API_KEY:'cloud-secret'},nvidiaComplete:cloud,fetchImpl});
  expect(await r.models()).toEqual(['coding-primary']);
  const result=await r.complete({provider:'local',payload:request});
  expect(result).toMatchObject({provider:'local',result:{choices:[{message:{content:'OpenLapwing yanıtı'}}]}});
  expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('http://127.0.0.1:8399/v1/models');
  expect(String(fetchImpl.mock.calls[1]?.[0])).toBe('http://127.0.0.1:8399/v1/chat/completions');
  expect(cloud).not.toHaveBeenCalled();
 });
 it('refuses OpenLapwing loopback routing inside a Render service',()=>{
  expect(()=>createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'openlapwing',RENDER_SERVICE_ID:'srv-render'},nvidiaComplete:async()=>({})})).toThrow('INVALID_PROVIDER_RUNTIME:openlapwing_requires_local_server');
 });
});
