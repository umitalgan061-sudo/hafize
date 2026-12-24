import {describe,it,expect,vi} from 'vitest';
import {createOpenRouterChat,OPENROUTER_FREE_MODEL} from './openrouter-chat.ts';
const env={OPENROUTER_API_KEY:'test-secret',OPENROUTER_MODEL:OPENROUTER_FREE_MODEL};
const p={stream:true,messages:[{role:'user',content:'Merhaba'}],max_tokens:512},sig=()=>new AbortController().signal;
function sse(model=OPENROUTER_FREE_MODEL){return new Response('data: '+JSON.stringify({model,choices:[{delta:{content:'Merhaba'}}]})+'\\n\\ndata: [DONE]\\n\\n',{headers:{'content-type':'text/event-stream'}});}
describe('OpenRouter free-only chat',()=>{
 it('rejects paid and unknown models without requests',async()=>{
  const f=vi.fn();for(const e of [{},{...env,OPENROUTER_MODEL:OPENROUTER_FREE_MODEL.replace(':free','')},{...env,OPENROUTER_MODEL:'openrouter/auto'}])expect(await createOpenRouterChat({env:e,fetchImpl:f}).open(p,sig())).toBeNull();expect(f).not.toHaveBeenCalled();
 });
 it('accepts another explicit :free model and keeps zero-price routing',async()=>{
  const model='openai/gpt-oss-120b:free',f=vi.fn(async()=>sse(model)),c=createOpenRouterChat({env:{...env,OPENROUTER_MODEL:model},fetchImpl:f});
  const r=await c.open(p,sig());expect(await r?.text()).toContain('Merhaba');
  const [,opts]=f.mock.calls[0] as unknown as [string,RequestInit],body=JSON.parse(String(opts.body));
  expect(body.model).toBe(model);expect(body.provider).toEqual({max_price:{prompt:0,completion:0},data_collection:'deny'});
  expect(c.status()).toMatchObject({model,freeOnly:true,verifiedFirstTextCount:1});
 });
 it('keeps server key private and ignores user model fields',async()=>{
  const f=vi.fn(async()=>sse()),c=createOpenRouterChat({env,fetchImpl:f}),r=await c.open({...p,model:'paid',apiKey:'bad'} as typeof p,sig());
  expect(await r?.text()).toContain('Merhaba');
  const [url,opts]=f.mock.calls[0] as unknown as [string,RequestInit];
  expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');expect(opts.headers).toMatchObject({Authorization:'Bearer test-secret'});
  expect(JSON.parse(String(opts.body))).toMatchObject({model:OPENROUTER_FREE_MODEL,provider:{max_price:{prompt:0,completion:0},data_collection:'deny'}});
  expect(c.status()).toMatchObject({active:0,verifiedFirstTextCount:1});
 });
});
