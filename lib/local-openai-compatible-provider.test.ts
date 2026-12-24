import {describe,expect,it,vi} from 'vitest';
import {createLocalOpenAICompatibleProvider} from './local-openai-compatible-provider.ts';
const request={model:'qwen3-8b',messages:[{role:'user',content:'Merhaba'}],stream:false,max_tokens:64};
const completion=()=>Response.json({id:'chatcmpl-local',model:request.model,choices:[{message:{role:'assistant',content:'Merhaba!'},finish_reason:'stop'}]});
describe('OpenAI-compatible local provider',()=>{
 it('allows only loopback root or /v1 URLs',()=>{
  for(const baseUrl of ['https://example.com/v1','http://127.0.0.1@evil.test/v1','http://localhost:1234/other','http://127.0.0.1:1234/v1?token=x','ftp://127.0.0.1:1234/v1'])expect(()=>createLocalOpenAICompatibleProvider({baseUrl})).toThrow('INVALID_LOCAL_PROVIDER:baseUrl');
  expect(createLocalOpenAICompatibleProvider({baseUrl:'http://127.0.0.1:1234/v1'}).baseUrl).toBe('http://127.0.0.1:1234/v1');
 });
 it('discovers unique, bounded model ids',async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({data:[{id:'qwen3-8b'},{id:'meta/llama-3.1-8b-instruct'},{id:'../bad'},{id:'qwen3-8b'}]}));
  const p=createLocalOpenAICompatibleProvider({fetchImpl:f});
  expect(await p.models()).toEqual(['qwen3-8b','meta/llama-3.1-8b-instruct']);
  expect(String(f.mock.calls[0]?.[0])).toBe('http://127.0.0.1:1234/v1/models');
 });
 it('normalizes text chat and rejects extra fields before network',async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>completion()),p=createLocalOpenAICompatibleProvider({fetchImpl:f});
  await expect(p.complete({...request,tools:[]} as never)).rejects.toThrow('INVALID_LOCAL_PROVIDER:payload.field');expect(f).not.toHaveBeenCalled();
  expect(await p.complete({...request,temperature:5,top_p:-1})).toMatchObject({object:'chat.completion',choices:[{message:{content:'Merhaba!'}}]});
  const [url,init]=f.mock.calls[0] as unknown as [RequestInfo|URL,RequestInit];
  expect(String(url)).toBe('http://127.0.0.1:1234/v1/chat/completions');
  expect(JSON.parse(String(init.body))).toMatchObject({model:'qwen3-8b',stream:false,temperature:2,top_p:0,max_tokens:64});
  expect(new Headers(init.headers).has('authorization')).toBe(false);expect(init.redirect).toBe('error');
 });
 it('uses an optional server-only local token',async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>completion());
  const p=createLocalOpenAICompatibleProvider({apiKey:'local-secret',fetchImpl:f});await p.complete(request);
  expect(new Headers(f.mock.calls[0]?.[1]?.headers).get('authorization')).toBe('Bearer local-secret');
  expect(JSON.stringify(p)).not.toContain('local-secret');
 });
 it('does not silently fall back when the local service is unavailable',async()=>{
  const p=createLocalOpenAICompatibleProvider({fetchImpl:async()=>new Response('',{status:503})});
  await expect(p.complete(request)).rejects.toThrow('LOCAL_PROVIDER_ERROR');
 });
 it('rejects stream and non-chat roles',async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>completion()),p=createLocalOpenAICompatibleProvider({fetchImpl:f});
  await expect(p.complete({...request,stream:true})).rejects.toThrow('INVALID_LOCAL_PROVIDER:stream');
  await expect(p.complete({...request,messages:[{role:'tool',content:'x'}]})).rejects.toThrow('INVALID_LOCAL_PROVIDER:messages.content');
  expect(f).not.toHaveBeenCalled();
 });
});
