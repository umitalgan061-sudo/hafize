import {describe,it,expect,vi} from 'vitest';
import {createOpenAIFreeCreditFallback,OPENAI_FREE_FALLBACK_MODEL} from './openai-free-credit-fallback.ts';
import {completionOrigin} from './model-response-origin.ts';

const NOW=Date.parse('2026-12-21T06:00:00.000Z');
const grant={
  OPENAI_API_KEY:'test-only-not-a-real-key',
  HAFIZE_OPENAI_FREE_CREDIT_CONFIRMED:'true',
  HAFIZE_OPENAI_FREE_CREDIT_NO_PAYMENT_METHOD:'true',
  HAFIZE_OPENAI_FREE_CREDIT_NO_PURCHASED_CREDITS:'true',
  HAFIZE_OPENAI_FREE_CREDIT_NO_INVOICE_BILLING:'true',
  HAFIZE_OPENAI_FREE_CREDIT_AUTO_RECHARGE_OFF:'true',
  HAFIZE_OPENAI_FREE_CREDIT_USD:'1',
  HAFIZE_OPENAI_FREE_CREDIT_EXPIRES_AT:'2027-01-01T00:00:00.000Z'
};
const chat={model:'nvidia/placeholder',messages:[{role:'system',content:'Sen Hafize yardımcısısın.'},{role:'user',content:'Merhaba'}],stream:true,max_tokens:128};
const agent={model:'nvidia/placeholder',messages:[{role:'user',content:'Bir sonraki adımı öner.'}],tools:[{type:'function',function:{name:'safe_lookup',description:'Test',parameters:{type:'object',properties:{value:{type:'integer'}},required:['value'],additionalProperties:false}}}],tool_choice:'auto',stream:false,max_tokens:128};
const streamResponse=()=>new Response(
  'data: '+JSON.stringify({model:OPENAI_FREE_FALLBACK_MODEL,choices:[{delta:{content:'Merhaba!'}}]})+'\n\n'+
  'data: [DONE]\n\n',
  {headers:{'content-type':'text/event-stream'}}
);
const answer=(model=OPENAI_FREE_FALLBACK_MODEL)=>Response.json({id:'test',model,choices:[{finish_reason:'stop',message:{role:'assistant',content:'Önerim bu.'}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});
const toolAnswer=()=>Response.json({id:'test',model:OPENAI_FREE_FALLBACK_MODEL,choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'call_1',type:'function',function:{name:'safe_lookup',arguments:'{"value":42}'}}]}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});

describe('OpenAI free-credit last-resort fallback',()=>{
  it('does not use a Render API key on its own',async()=>{
    const fetchImpl=vi.fn(async()=>streamResponse());
    const fallback=createOpenAIFreeCreditFallback({env:{OPENAI_API_KEY:grant.OPENAI_API_KEY},fetchImpl,now:()=>NOW});
    expect(fallback.status()).toMatchObject({configured:false,enabled:false,reason:'free_credit_not_confirmed'});
    expect(await fallback.open(chat,new AbortController().signal)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('requires a confirmed unexpired promotional grant and all zero-billing assertions',async()=>{
    for(const [key,value] of [
      ['HAFIZE_OPENAI_FREE_CREDIT_NO_PAYMENT_METHOD','false'],
      ['HAFIZE_OPENAI_FREE_CREDIT_NO_PURCHASED_CREDITS','false'],
      ['HAFIZE_OPENAI_FREE_CREDIT_NO_INVOICE_BILLING','false'],
      ['HAFIZE_OPENAI_FREE_CREDIT_AUTO_RECHARGE_OFF','false'],
      ['HAFIZE_OPENAI_FREE_CREDIT_CONFIRMED','false'],
      ['HAFIZE_OPENAI_FREE_CREDIT_EXPIRES_AT','2026-12-20T00:00:00.000Z']
    ]){
      const fetchImpl=vi.fn(async()=>streamResponse());
      const fallback=createOpenAIFreeCreditFallback({env:{...grant,[key]:value},fetchImpl,now:()=>NOW});
      expect(fallback.status().enabled).toBe(false);
      expect(await fallback.open(chat,new AbortController().signal)).toBeNull();
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it('adds the model only at the gated provider adapter and streams actual first text',async()=>{
    const fetchImpl=vi.fn(async(_url,init)=> {
      const body=JSON.parse(String(init?.body));
      expect(body.model).toBe(OPENAI_FREE_FALLBACK_MODEL);
      expect(body.reasoning_effort).toBe('none');
      return streamResponse();
    });
    const fallback=createOpenAIFreeCreditFallback({env:grant,fetchImpl,now:()=>NOW});
    const response=await fallback.open(chat,new AbortController().signal);
    expect(response?.ok).toBe(true);
    expect(await response!.text()).toContain('Merhaba!');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fallback.status()).toMatchObject({configured:true,enabled:true,requestsLast24h:1});
  });

  it('keeps function calling behind the same free-credit gate and validates tool identity',async()=>{
    const fetchImpl=vi.fn(async(_url,init)=>{
      const body=JSON.parse(String(init?.body));
      expect(body.model).toBe(OPENAI_FREE_FALLBACK_MODEL);
      expect(body.reasoning_effort).toBe('none');
      expect(body.parallel_tool_calls).toBe(false);
      return toolAnswer();
    });
    const fallback=createOpenAIFreeCreditFallback({env:grant,fetchImpl,now:()=>NOW});
    const raw=await fallback.complete(agent,new AbortController().signal);
    expect(completionOrigin(raw)).toBe(OPENAI_FREE_FALLBACK_MODEL);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('never sends multimodal, credential-bearing or sensitive connector requests',async()=>{
    const fetchImpl=vi.fn(async()=>answer());
    const fallback=createOpenAIFreeCreditFallback({env:grant,fetchImpl,now:()=>NOW});
    expect(await fallback.open({...chat,messages:[{role:'user',content:[{type:'image_url',image_url:{url:'https://example.invalid/a.png'}}]}]},new AbortController().signal)).toBeNull();
    expect(await fallback.open({...chat,messages:[{role:'user',content:'sk-proj-abcdefghijklmnopqrstuv'}]},new AbortController().signal)).toBeNull();
    expect(await fallback.complete({...agent,tools:[{type:'function',function:{name:'gmail_read',parameters:{type:'object'}}}]},new AbortController().signal)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stops after OpenAI reports that promotional credit is exhausted',async()=>{
    const fetchImpl=vi.fn(async()=>Response.json({error:{code:'credit_balance_exhausted'}},{status:429}));
    const fallback=createOpenAIFreeCreditFallback({env:grant,fetchImpl,now:()=>NOW});
    expect(await fallback.open(chat,new AbortController().signal)).toBeNull();
    expect(fallback.status()).toMatchObject({exhausted:true,enabled:false});
    expect(await fallback.open(chat,new AbortController().signal)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('enforces its own conservative grant cap before network use',async()=>{
    const fetchImpl=vi.fn(async()=>streamResponse());
    const fallback=createOpenAIFreeCreditFallback({env:{...grant,HAFIZE_OPENAI_FREE_CREDIT_USD:'0.000001'},fetchImpl,now:()=>NOW});
    expect(await fallback.open(chat,new AbortController().signal)).toBeNull();
    expect(fallback.status()).toMatchObject({budgetCapReached:true,enabled:false});
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('limits the number of attempts in each rolling 24-hour window',async()=>{
    const fetchImpl=vi.fn(async()=>streamResponse());
    const fallback=createOpenAIFreeCreditFallback({env:{...grant,HAFIZE_OPENAI_FREE_MAX_DAILY_REQUESTS:'1'},fetchImpl,now:()=>NOW});
    const first=await fallback.open(chat,new AbortController().signal);
    await first!.text();
    expect(await fallback.open(chat,new AbortController().signal)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
