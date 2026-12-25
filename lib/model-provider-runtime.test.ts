import {describe,expect,it,vi} from 'vitest';
import {createModelProviderRuntime} from './model-provider-runtime.ts';
const request={model:'qwen3-8b',messages:[{role:'user',content:'Merhaba'}],stream:false,max_tokens:32};
describe('model provider runtime',()=>{
 it('defaults every optional provider to disabled and NVIDIA to primary',()=>{
  const r=createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:''},nvidiaComplete:async()=>({ok:true})});
  expect(r.publicStatus()).toEqual({defaultProvider:'nvidia',localEnabled:false,opencodeGoEnabled:false,opencodeZenEnabled:false});
  expect(r.resolve()).toBe('nvidia');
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
 it('routes OpenCode Go and Zen only when explicitly enabled with a server-side key',async()=>{
  const calls:Array<{url:string;headers:Headers}>=[];
  const fetchImpl=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
    calls.push({url:String(url),headers:new Headers(init?.headers)});
    if(String(url).endsWith('/models'))return Response.json({data:[{id:'deepseek-v4.1-flash'}]});
    return Response.json({choices:[{message:{role:'assistant',content:'OpenCode yanıtı'},finish_reason:'stop'}]});
  });
  const cloud=vi.fn(async()=>({source:'nvidia'}));
  const runtime=createModelProviderRuntime({
    env:{
      HAFIZE_OPENCODE_GO_ENABLED:'true',HAFIZE_OPENCODE_GO_API_KEY:'go-secret',
      HAFIZE_OPENCODE_ZEN_ENABLED:'true',HAFIZE_OPENCODE_ZEN_API_KEY:'zen-secret'
    },
    nvidiaComplete:cloud,fetchImpl
  });
  expect(runtime.publicStatus()).toEqual({defaultProvider:'nvidia',localEnabled:false,opencodeGoEnabled:true,opencodeZenEnabled:true});
  expect(runtime.resolve('opencode-go')).toBe('opencode-go');
  expect(runtime.resolve('opencode-zen')).toBe('opencode-zen');
  expect(await runtime.models('opencode-go')).toEqual(['deepseek-v4.1-flash']);
  const result=await runtime.complete({provider:'opencode-go',payload:request});
  expect(result).toMatchObject({provider:'opencode-go',result:{choices:[{message:{content:'OpenCode yanıtı'}}]}});
  expect(calls[0].headers.get('authorization')).toBe('Bearer go-secret');
  expect(JSON.stringify(runtime.publicStatus())).not.toContain('go-secret');
  expect(cloud).not.toHaveBeenCalled();
  const missingKey=createModelProviderRuntime({env:{HAFIZE_OPENCODE_GO_ENABLED:'true'},nvidiaComplete:cloud,fetchImpl});
  expect(missingKey.publicStatus().opencodeGoEnabled).toBe(false);
  expect(()=>missingKey.resolve('opencode-go')).toThrow('OPENCODE_GO_NOT_CONFIGURED');
 });
 it('requires OpenCode enable flags to be valid booleans',()=>{
  expect(()=>createModelProviderRuntime({env:{HAFIZE_OPENCODE_ZEN_ENABLED:'yes'},nvidiaComplete:async()=>({})})).toThrow('INVALID_PROVIDER_RUNTIME:opencodeZenEnabled');
 });
 it('refuses OpenLapwing loopback routing inside a Render service',()=>{
  expect(()=>createModelProviderRuntime({env:{HAFIZE_LOCAL_MODEL_ENABLED:'true',HAFIZE_LOCAL_MODEL_PROTOCOL:'openlapwing',RENDER_SERVICE_ID:'srv-render'},nvidiaComplete:async()=>({})})).toThrow('INVALID_PROVIDER_RUNTIME:openlapwing_requires_local_server');
 });
});
