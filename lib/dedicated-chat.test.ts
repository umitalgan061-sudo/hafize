import {describe,it,expect,vi} from 'vitest';
import {createDedicatedChat} from './dedicated-chat.ts';
const env={HAFIZE_DEDICATED_CHAT_ENABLED:'true',HAFIZE_DEDICATED_CHAT_URL:'https://owner-hafize-engine.hf.space/v1',HAFIZE_DEDICATED_CHAT_KEY:'x'.repeat(40)};
const input={model:'nvidia/model',messages:[{role:'user',content:'Merhaba'}],stream:true,max_tokens:192};
const sig=()=>new AbortController().signal;
const sse=(delta:object,model='hafize-gemma-26b')=>new Response('data: '+JSON.stringify({model,choices:[{delta}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
describe('dedicated GPU chat',()=>{
 it('disabled by default; rejects untrusted URLs and partial config',async()=>{const f=vi.fn();for(const e of [{},{...env,HAFIZE_DEDICATED_CHAT_URL:'http://owner.hf.space'},{...env,HAFIZE_DEDICATED_CHAT_URL:'https://owner.hf.space.evil.com'},{...env,HAFIZE_DEDICATED_CHAT_KEY:''}]){const d=createDedicatedChat({env:e,fetchImpl:f});expect(d.status().configured).toBe(false);expect(await d.open(input,sig())).toBeNull();}expect(f).not.toHaveBeenCalled();});
 it('uses fixed server model and independent secret, waits for visible text',async()=>{const f=vi.fn(async()=>sse({content:'Merhaba'}));const d=createDedicatedChat({env,fetchImpl:f});const res=await d.open({...input,apiKey:'ignored',max_tokens:9000},sig(),true);expect(await res?.text()).toContain('Merhaba');const [url,opts]=f.mock.calls[0] as unknown as [string,RequestInit];expect(url).toBe('https://owner-hafize-engine.hf.space/v1/chat/completions');expect(opts.redirect).toBe('error');expect(opts.headers).toMatchObject({Authorization:'Bearer '+env.HAFIZE_DEDICATED_CHAT_KEY});expect(JSON.parse(String(opts.body))).toEqual({model:'hafize-gemma-26b',messages:input.messages,stream:true,max_tokens:384});expect(d.status().lastFirstTextAt).not.toBeNull();});
 it('does not forward tool or multimodal requests',async()=>{const f=vi.fn();const d=createDedicatedChat({env,fetchImpl:f});expect(await d.open({...input,tools:[]},sig())).toBeNull();expect(await d.open({...input,messages:[{role:'user',content:[{type:'image_url'}]}]},sig())).toBeNull();expect(f).not.toHaveBeenCalled();});
 it('falls back before output and honors cooldown',async()=>{let t=100;const f=vi.fn(async()=>sse({reasoning_content:'waiting'}));const d=createDedicatedChat({env,fetchImpl:f,now:()=>t});expect(await d.open(input,sig())).toBeNull();expect(d.status().coolingDown).toBe(true);expect(await d.open(input,sig())).toBeNull();expect(f).toHaveBeenCalledTimes(1);t+=31000;expect(await d.open(input,sig())).toBeNull();expect(f).toHaveBeenCalledTimes(2);});
 it('never retries a caller cancellation',async()=>{const f=vi.fn();const c=new AbortController();c.abort();await expect(createDedicatedChat({env,fetchImpl:f}).open(input,c.signal)).rejects.toThrow();expect(f).not.toHaveBeenCalled();});
});

it('rejects an unexpected or unverified model before exposing any text',async()=>{
 for(const res of [sse({content:'Merhaba'},'different-model'),new Response('data: {"choices":[{"delta":{"content":"Merhaba"}}]}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})]){
  const d=createDedicatedChat({env,fetchImpl:async()=>res});expect(await d.open(input,sig())).toBeNull();expect(d.status()).toMatchObject({verifiedFirstTextCount:0,preOutputFailureCount:1,active:0});
 }
});
it('releases an occupied slot on consumer cancellation or caller abort after first text',async()=>{
 let canceled=0;
 const f=async()=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: {"model":"hafize-gemma-26b","choices":[{"delta":{"content":"Selam"}}]}\n\n'));},cancel(){canceled++;}}),{headers:{'content-type':'text/event-stream'}});
 const d=createDedicatedChat({env,fetchImpl:f});const c=new AbortController();const one=await d.open(input,c.signal);const two=await d.open(input,sig());
 expect(d.status().active).toBe(2);expect(await d.open(input,sig())).toBeNull();expect(d.status().busyFallbackCount).toBe(1);
 c.abort();await two!.body!.cancel();await vi.waitFor(()=>expect(d.status().active).toBe(0));expect(canceled).toBe(2);expect(d.status().verifiedFirstTextCount).toBe(2);await one!.body!.cancel().catch(()=>{});
});

it('uses only an explicitly configured supported model, never a user-supplied model',async()=>{
 const f=vi.fn(async()=>sse({content:'Merhaba'},'hafize-qwen-80b'));
 const d=createDedicatedChat({env:{...env,HAFIZE_DEDICATED_CHAT_MODEL:'hafize-qwen-80b'},fetchImpl:f});
 const res=await d.open({...input,model:'untrusted'},sig());expect(await res?.text()).toContain('Merhaba');expect(d.status().model).toBe('hafize-qwen-80b');
 const [,opts]=f.mock.calls[0] as unknown as [string,RequestInit];expect(JSON.parse(String(opts.body)).model).toBe('hafize-qwen-80b');
 const invalid=createDedicatedChat({env:{...env,HAFIZE_DEDICATED_CHAT_MODEL:'unknown'},fetchImpl:f});expect(invalid.status().configurationInvalid).toBe(true);expect(await invalid.open(input,sig())).toBeNull();
});

it('admits only one Qwen 80B request and resumes admission after cancellation',async()=>{
 const f=vi.fn(async()=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: {"model":"hafize-qwen-80b","choices":[{"delta":{"content":"Selam"}}]}\n\n'));}}),{headers:{'content-type':'text/event-stream'}}));
 const d=createDedicatedChat({env:{...env,HAFIZE_DEDICATED_CHAT_MODEL:'hafize-qwen-80b'},fetchImpl:f});
 const first=await d.open(input,sig());
 expect(first).not.toBeNull();
 expect(d.status()).toMatchObject({active:1,maxConcurrent:1});
 expect(await d.open(input,sig())).toBeNull();
 expect(f).toHaveBeenCalledTimes(1);
 await first!.body!.cancel();
 expect(d.status().active).toBe(0);
 const next=await d.open(input,sig());
 expect(next).not.toBeNull();
 await next!.body!.cancel();
 expect(d.status()).toMatchObject({active:0,busyFallbackCount:1,verifiedFirstTextCount:2});
});

describe('AMD GPT-OSS dedicated endpoint',()=>{
 const model='openai/gpt-oss-120b', ip='8.8.8.8';
 const amdEnv={...env,HAFIZE_DEDICATED_CHAT_MODEL:model,HAFIZE_DEDICATED_CHAT_URL:'https://'+ip+'/v1',HAFIZE_DEDICATED_CHAT_AMD_IP:ip,HAFIZE_DEDICATED_CHAT_EXPIRES_AT:'2026-12-09T00:00:00Z'};
 it('uses authenticated streaming and low reasoning, stops routing at expiry',async()=>{
  let t=Date.parse('2026-12-08T00:00:00Z');
  const f=vi.fn(async()=>sse({content:'Merhaba'},model));
  const d=createDedicatedChat({env:amdEnv,fetchImpl:f,now:()=>t});
  expect(d.status().configured).toBe(true);
  const res=await d.open(input,sig());expect(await res?.text()).toContain('Merhaba');
  const [url,opts]=f.mock.calls[0] as unknown as [string,RequestInit];
  expect(url).toBe('https://'+ip+'/v1/chat/completions');
  expect(opts.redirect).toBe('error');
  expect(opts.headers).toMatchObject({Authorization:'Bearer '+env.HAFIZE_DEDICATED_CHAT_KEY});
  expect(JSON.parse(String(opts.body))).toMatchObject({model,stream:true,reasoning_effort:'low'});
  t=Date.parse(amdEnv.HAFIZE_DEDICATED_CHAT_EXPIRES_AT);
  expect(await d.open(input,sig())).toBeNull();expect(f).toHaveBeenCalledTimes(1);
  expect(d.status()).toMatchObject({configured:false,expired:true});
 });
 it('rejects missing expiry, mismatched hosts, non-HTTPS and private IPs',async()=>{
  const f=vi.fn();
  for(const e of [{...amdEnv,HAFIZE_DEDICATED_CHAT_EXPIRES_AT:''},{...amdEnv,HAFIZE_DEDICATED_CHAT_AMD_IP:'1.1.1.1'},{...amdEnv,HAFIZE_DEDICATED_CHAT_URL:'http://'+ip},{...amdEnv,HAFIZE_DEDICATED_CHAT_AMD_IP:'127.0.0.1',HAFIZE_DEDICATED_CHAT_URL:'https://127.0.0.1/v1'},{...amdEnv,HAFIZE_DEDICATED_CHAT_AMD_IP:'169.254.169.254',HAFIZE_DEDICATED_CHAT_URL:'https://169.254.169.254/v1'}]){
   const d=createDedicatedChat({env:e,fetchImpl:f});expect(d.status().configurationInvalid).toBe(true);expect(await d.open(input,sig())).toBeNull();
  }
  expect(f).not.toHaveBeenCalled();
 });
});
