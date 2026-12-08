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

describe('AMD agent protocol and safe fallback',()=>{
 const model='openai/gpt-oss-120b';
 const amd={...env,HAFIZE_DEDICATED_CHAT_MODEL:model,HAFIZE_DEDICATED_CHAT_AMD_IP:'8.8.8.8',HAFIZE_DEDICATED_CHAT_URL:'https://8.8.8.8/v1',HAFIZE_DEDICATED_CHAT_EXPIRES_AT:'2026-12-09T00:00:00Z'};
 const now=()=>Date.parse('2026-12-07T00:00:00Z');
 const json=(message:object,finish_reason='stop',name=model)=>new Response(JSON.stringify({model:name,choices:[{message:{role:'assistant',...message},finish_reason}]}),{headers:{'content-type':'application/json'}});
 const call=(name='hafize_probe',args='{"value":42}')=>json({content:null,tool_calls:[{id:'c1',type:'function',function:{name,arguments:args}}]},'tool_calls');
 const tool={type:'function',function:{name:'github_inspect',parameters:{type:'object',properties:{}}}};
 const task={messages:[{role:'user',content:'Retake projesini incele'}],tools:[tool],tool_choice:'auto',max_tokens:2048};
 it('requires verified tool call and follow-up before forwarding a real proposal',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(call()).mockResolvedValueOnce(json({content:'KEHRIBAR-739'})).mockResolvedValueOnce(call('github_inspect','{}'));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.openAgent(task,sig())).not.toBeNull();
  expect(d.status().agent).toMatchObject({configured:true,verified:true,active:0,successes:1,failures:0});
  expect(f).toHaveBeenCalledTimes(3);
  const body=JSON.parse(String(f.mock.calls[2]?.[1]?.body));
  expect(body).toMatchObject({model,stream:false,tools:[tool],parallel_tool_calls:false,reasoning_effort:'low'});
  expect(f.mock.calls[2]?.[1]?.redirect).toBe('error');
 });
 it('recovers empty stop on native call and follow-up without weakening verification',async()=>{
   const f=vi.fn<typeof fetch>().mockResolvedValueOnce(json({content:null,reasoning:'private reasoning'})).mockResolvedValueOnce(call()).mockResolvedValueOnce(json({content:''})).mockResolvedValueOnce(json({content:'KEHRIBAR-739'})).mockResolvedValueOnce(call('github_inspect','{}'));
   const d=createDedicatedChat({env:amd,fetchImpl:f,now});
   expect(await d.openAgent(task,sig())).not.toBeNull();
   expect(d.status().agent).toMatchObject({verified:true,successes:1,failures:0,active:0});
   expect(f).toHaveBeenCalledTimes(5);
   const bodies=f.mock.calls.map(c=>JSON.parse(String(c[1]?.body)));
   expect(bodies[1]).toEqual({...bodies[0],reasoning_effort:'medium'});
   expect(bodies[3]).toEqual({...bodies[2],reasoning_effort:'medium'});
   expect(bodies[2].messages.at(-1)).toMatchObject({role:'tool',name:'hafize_probe',tool_call_id:'c1'});
   expect(f.mock.calls[0]?.[1]?.signal).toBe(f.mock.calls[1]?.[1]?.signal);
   expect(f.mock.calls[2]?.[1]?.signal).toBe(f.mock.calls[3]?.[1]?.signal);
 });
 it('retries an empty real proposal only once and counts a recovered result once',async()=>{
   const f=vi.fn<typeof fetch>().mockResolvedValueOnce(call()).mockResolvedValueOnce(json({content:'KEHRIBAR-739'})).mockResolvedValueOnce(json({content:null})).mockResolvedValueOnce(call('github_inspect','{}'));
   const d=createDedicatedChat({env:amd,fetchImpl:f,now});
   expect(await d.openAgent(task,sig())).not.toBeNull();
   expect(d.status().agent).toMatchObject({verified:true,successes:1,failures:0,active:0});
   expect(f).toHaveBeenCalledTimes(4);
   expect(JSON.parse(String(f.mock.calls[3]?.[1]?.body))).toEqual({...JSON.parse(String(f.mock.calls[2]?.[1]?.body)),reasoning_effort:'medium'});
 });
 it('fails closed after two empty stops and verifies the independent portable route',async()=>{
   const f=vi.fn<typeof fetch>().mockResolvedValueOnce(json({content:null})).mockResolvedValueOnce(json({content:' '})).mockResolvedValueOnce(json({content:'{"type":"call","name":"hafize_probe","arguments":{"value":42}}'})).mockResolvedValueOnce(json({content:'{"type":"answer","content":"KEHRIBAR-739"}'}));
   const d=createDedicatedChat({env:amd,fetchImpl:f,now});
   expect(await d.refreshAgent(sig())).toBe(true);
   expect(d.status().agent).toMatchObject({verified:false,lastError:'missing_content_stop',active:0,portable:{verified:true}});
   expect(await d.openAgent(task,sig())).toBeNull();
   expect(f).toHaveBeenCalledTimes(4);
 });
 it('does not retry incomplete, filtered or mismatched-model proposals',async()=>{
   for(const invalid of [json({content:null},'length'),json({content:null},'content_filter'),json({content:null},'stop','wrong-model')]){
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(call()).mockResolvedValueOnce(json({content:'KEHRIBAR-739'})).mockResolvedValueOnce(invalid);
    const d=createDedicatedChat({env:amd,fetchImpl:f,now});
    expect(await d.openAgent(task,sig())).toBeNull();
    expect(d.status().agent).toMatchObject({verified:false,failures:1,active:0});
    expect(f).toHaveBeenCalledTimes(3);
   }
 });
 it('does not attempt a second completion after caller cancellation',async()=>{
   const controller=new AbortController();
   const f=vi.fn<typeof fetch>().mockImplementationOnce(async()=>{controller.abort();return json({content:null});});
   const d=createDedicatedChat({env:amd,fetchImpl:f,now});
   await expect(d.openAgent(task,controller.signal)).rejects.toThrow();
   expect(f).toHaveBeenCalledTimes(1);
   expect(d.status().agent.active).toBe(0);
 });
 it('never sends real tasks if protocol verification fails',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(call()).mockResolvedValueOnce(json({content:'wrong'}));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.openAgent(task,sig())).toBeNull();
  expect(d.status().agent.verified).toBe(false);
  expect(f).toHaveBeenCalledTimes(2);
  expect(await d.openAgent(task,sig())).toBeNull();
  expect(f).toHaveBeenCalledTimes(2);
 });
 it('rejects unauthorized model output before dispatch and leaves fallback available',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(call()).mockResolvedValueOnce(json({content:'KEHRIBAR-739'})).mockResolvedValueOnce(call('unknown_tool','{}'));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.openAgent(task,sig())).toBeNull();
  expect(d.status().agent).toMatchObject({verified:false,failures:1,successes:0,active:0});
 });
 it('never forwards connector history, credentials, images, expired or disabled configurations',async()=>{
  const f=vi.fn<typeof fetch>();
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  for(const messages of [[{role:'user',content:'ghp_'+ 'x'.repeat(30)}],[{role:'user',content:[{type:'image_url'}]}],[{role:'assistant',content:null,tool_calls:[{id:'c1',type:'function',function:{name:'gmail_read',arguments:'{}'}}]},{role:'tool',tool_call_id:'c1',content:'private'}]])expect(await d.openAgent({...task,messages},sig())).toBeNull();
  for(const e of [{...amd,HAFIZE_DEDICATED_AGENT_ENABLED:'false'},env,{...amd,HAFIZE_DEDICATED_CHAT_EXPIRES_AT:'2026-12-06T00:00:00Z'}])expect(await createDedicatedChat({env:e,fetchImpl:f,now}).openAgent(task,sig())).toBeNull();
  expect(f).not.toHaveBeenCalled();
 });
});

describe('independent dedicated coding lane',()=>{
 const model='openai/gpt-oss-120b',now=()=>Date.parse('2026-12-07T00:00:00Z');
 const amd={...env,HAFIZE_DEDICATED_CHAT_MODEL:model,HAFIZE_DEDICATED_CHAT_AMD_IP:'8.8.8.8',HAFIZE_DEDICATED_CHAT_URL:'https://8.8.8.8/v1',HAFIZE_DEDICATED_CHAT_EXPIRES_AT:'2026-12-09T00:00:00Z'};
 const task={messages:[{role:'user',content:'Produce a source edit'}],max_tokens:4096};
 const reply=(name=model,finish_reason='stop')=>Response.json({model:name,choices:[{message:{role:'assistant',content:'{"edits":[]}'},finish_reason}]});
 it('uses the coding lane independently of the failed auto-tool probe',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('Bad request',{status:400})).mockResolvedValueOnce(reply());
  const d=createDedicatedChat({env:{...amd,HAFIZE_DEDICATED_PORTABLE_ENABLED:'false'},fetchImpl:f,now});
  expect(await d.refreshAgent(sig())).toBe(false);
  expect(d.status().agent.lastError).toBe('http_400');
  expect(await d.openCode(task,sig())).toMatchObject({model,finishReason:'stop'});
  expect(d.status().code).toMatchObject({successes:1,active:0});
  expect(JSON.parse(String(f.mock.calls[1]?.[1]?.body))).toEqual({...task,model,stream:false,reasoning_effort:'medium'});
 });
 it('rejects malformed or incomplete results, untrusted data and expired configurations',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(reply(model,'length'));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  for(const p of [{...task,tools:[]},{...task,messages:[{role:'user',content:'ghp_'+'x'.repeat(30)}]},{...task,messages:[{role:'user',content:'x'.repeat(61000)}]}])expect(await d.openCode(p,sig())).toBeNull();
  expect(f).not.toHaveBeenCalled();
  expect(await d.openCode(task,sig())).toBeNull();
  expect(d.status().code).toMatchObject({failures:1,coolingDown:true,active:0});
  expect(await d.openCode(task,sig())).toBeNull();
  expect(await createDedicatedChat({env:{...amd,HAFIZE_DEDICATED_CODE_ENABLED:'false'},fetchImpl:f,now}).openCode(task,sig())).toBeNull();
  expect(f).toHaveBeenCalledTimes(1);
 });
});

describe('live-compatible portable fallback probes',()=>{
 const model='openai/gpt-oss-120b',now=()=>Date.parse('2026-12-07T00:00:00Z');
 const amd={...env,HAFIZE_DEDICATED_CHAT_MODEL:model,HAFIZE_DEDICATED_CHAT_AMD_IP:'8.8.8.8',HAFIZE_DEDICATED_CHAT_URL:'https://8.8.8.8/v1',HAFIZE_DEDICATED_CHAT_EXPIRES_AT:'2026-12-09T00:00:00Z'};
 const reply=(content:string,finish_reason='stop')=>Response.json({model,choices:[{message:{role:'assistant',content},finish_reason}]});
 const probeCall=JSON.stringify({type:'call',name:'hafize_probe',arguments:{value:42}});
 const probeAnswer=JSON.stringify({type:'answer',content:'KEHRIBAR-739'});
 const task={messages:[{role:'user',content:'Retake projesini incele'}],tools:[{type:'function',function:{name:'github_inspect',parameters:{type:'object',properties:{repository:{type:'string'}},required:['repository']}}}],tool_choice:'auto'};
 it('verifies a plain JSON proposal and result round independently of the failing native parser',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(reply('','length')).mockResolvedValueOnce(reply(probeCall)).mockResolvedValueOnce(reply(probeAnswer)).mockResolvedValueOnce(reply(JSON.stringify({type:'call',name:'github_inspect',arguments:{repository:'owner/repo'}})));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.refreshAgent(sig())).toBe(true);
  expect(d.status().agent).toMatchObject({verified:false,lastError:'missing_content_length',portable:{verified:true,successes:0}});
  expect(await d.openAgent(task,sig())).toBeNull();
  const r:any=await d.openAgent(task,sig(),true);
  expect(r.choices[0].message.tool_calls[0].function).toEqual({name:'github_inspect',arguments:'{"repository":"owner/repo"}'});
  expect(d.status().agent.portable.successes).toBe(1);
  const request=JSON.parse(String(f.mock.calls[3]?.[1]?.body));
  expect(request).not.toHaveProperty('tools');expect(request).not.toHaveProperty('tool_choice');
  expect(f).toHaveBeenCalledTimes(4);
 });
 it('uses the verified read-only route, defers unsupported answers without cooling down, and counts only accepted proposals',async()=>{
  const publicTask={messages:[{role:'user',content:'Ankara hava durumu'}],tools:[{type:'function',function:{name:'weather_forecast',parameters:{type:'object',properties:{location:{type:'string'}}}}},{type:'function',function:{name:'gmail_read',parameters:{type:'object',properties:{}}}}],tool_choice:'auto'};
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(reply('','length')).mockResolvedValueOnce(reply(probeCall)).mockResolvedValueOnce(reply(probeAnswer)).mockResolvedValueOnce(reply(JSON.stringify({type:'defer'}))).mockResolvedValueOnce(reply(JSON.stringify({type:'answer',content:'Unverified answer'}))).mockResolvedValueOnce(reply(JSON.stringify({type:'call',name:'weather_forecast',arguments:{location:'Ankara'}})));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.refreshAgent(sig())).toBe(true);
  expect(await d.openAgent(publicTask,sig(),'read_only')).toBeNull();
  expect(await d.openAgent(publicTask,sig(),'read_only')).toBeNull();
  expect(d.status().agent.portable).toMatchObject({verified:true,deferred:2,failures:0,readOnlySuccesses:0});
  const r:any=await d.openAgent(publicTask,sig(),'read_only');
  expect(r.choices[0].message.tool_calls[0].function.name).toBe('weather_forecast');
  expect(d.status().agent.portable).toMatchObject({verified:true,successes:1,readOnlySuccesses:1,deferred:2,failures:0,active:0});
  expect(JSON.stringify(JSON.parse(String(f.mock.calls[5]?.[1]?.body)))).not.toContain('gmail_read');
  expect(f).toHaveBeenCalledTimes(6);
 });
 it('keeps a failed synthetic result unverified and does not send real tasks',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(reply('','length')).mockResolvedValueOnce(reply(probeCall)).mockResolvedValueOnce(reply(JSON.stringify({type:'answer',content:'wrong'})));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.refreshAgent(sig())).toBe(false);
  expect(await d.openAgent(task,sig(),true)).toBeNull();expect(f).toHaveBeenCalledTimes(3);
 });
 it('verifies actual synthetic coding output separately from real user counters',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(reply('{"content":"export const total = 42;"}')).mockResolvedValueOnce(reply(JSON.stringify({find:'return Math.max(0, value);',replace:'return Number.isFinite(value) ? Math.max(0, value) : 0;'})));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.refreshCode(sig())).toBe(true);
  expect(d.status().code).toMatchObject({verified:true,anchorVerified:true,successes:0,failures:0});
  expect(await d.refreshCode(sig())).toBe(true);expect(f).toHaveBeenCalledTimes(2);
 });
 it('separates a valid full-source probe from an invalid or unrelated anchor edit',async()=>{
  const f=vi.fn<typeof fetch>().mockResolvedValueOnce(reply('{"content":"export const total = 42;"}')).mockResolvedValueOnce(reply(JSON.stringify({find:'return Math.max(0, value);',replace:'return 99;'})));
  const d=createDedicatedChat({env:amd,fetchImpl:f,now});
  expect(await d.refreshCode(sig())).toBe(true);
  expect(d.status().code).toMatchObject({verified:true,anchorVerified:false,successes:0,failures:0});
 });
});
