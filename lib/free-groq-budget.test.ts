import {describe,it,expect} from 'vitest';
import {createFreeGroqBudget,FREE_GROQ_MODELS} from './free-groq-budget.ts';
import {createGroqAgentRouter} from './groq-agent-router.ts';
const url='https://api.groq.com/openai/v1/chat/completions';
const init=(model:string=FREE_GROQ_MODELS[0],max=256)=>({method:'POST',body:JSON.stringify({model,messages:[{role:'user',content:'Merhaba'}],max_completion_tokens:max})});
describe('free-first shared Groq transport',()=>{
  it('shares request limits across all consumers and rejects nonallowlisted models',async()=>{
    let sent=0;const send:typeof fetch=async()=>{sent++;return Response.json({ok:true});};
    let now=1000;const q=createFreeGroqBudget({send,now:()=>now,rpm:5});
    const a=q.transport('agent'),c=q.transport('chat'),p=q.transport('probe');
    for(let i=0;i<2;i++)await (await a(url,init())).json();
    expect((await p(url,init())).status).toBe(429);
    for(let i=0;i<3;i++)await (await c(url,init())).json();
    expect((await c(url,init())).status).toBe(429);
    expect((await c(url,{body:JSON.stringify({model:'not-free',max_tokens:1})})).status).toBe(403);
    expect(sent).toBe(5);
    now+=61_000;expect((await a(url,init())).status).toBe(200);
  });
  it('keeps an interactive slot available until stream consumption or cancel',async()=>{
    const send:typeof fetch=async()=>new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array([1]));}}));
    const q=createFreeGroqBudget({send,maxActive:3});
    const a=q.transport('agent'),c=q.transport('chat');
    const x=await a(url,init()),y=await a(url,init());
    expect(q.status().active).toBe(2);
    expect((await a(url,init())).status).toBe(429);
    const z=await c(url,init());expect(z.status).toBe(200);expect(q.status().active).toBe(3);
    await Promise.all([x.body!.cancel(),y.body!.cancel(),z.body!.cancel()]);
    expect(q.status().active).toBe(0);
  });
  it('honors live provider remaining limits and shared authentication cooldown',async()=>{
    let sent=0,now=1000;
    const send:typeof fetch=async()=>{sent++;return sent===1?Response.json({}, {headers:{'x-ratelimit-remaining-tokens':'1','x-ratelimit-reset-tokens':'2s'}}):new Response(null,{status:401});};
    const q=createFreeGroqBudget({send,now:()=>now});
    const a=q.transport('agent'),c=q.transport('chat');
    await (await a(url,init())).json();expect((await c(url,init())).status).toBe(429);
    now+=2100;expect((await c(url,init())).status).toBe(401);
    expect((await a(url,init(FREE_GROQ_MODELS[1]))).status).toBe(429);
    expect(sent).toBe(2);
  });
  it('does not interfere with NVIDIA benchmark transport',async()=>{
    const q=createFreeGroqBudget({send:async()=>Response.json({ok:true})});
    expect((await q.transport('probe')('https://integrate.api.nvidia.com/v1/chat/completions',{method:'POST',body:'{}'})).status).toBe(200);
    expect(q.status().models.every(m=>m.rpm===0)).toBe(true);
  });
  it('only admits Qwen after verified tool call and correct followup',async()=>{
    let requests=0;
    const send:typeof fetch=async(_url,options)=>{
      requests++;
      const p=JSON.parse(String(options?.body));
      expect(p.reasoning_format).toBe('hidden');expect(p.include_reasoning).toBeUndefined();
      const message=p.tool_choice==='required'?{role:'assistant',content:null,tool_calls:[{id:'probe',type:'function',function:{name:'hafize_probe',arguments:'{"value":42}'}}]}:{role:'assistant',content:p.tool_choice==='none'?'KEHRIBAR-739':'Merhaba'};
      return Response.json({model:p.model,choices:[{message,finish_reason:p.tool_choice==='required'?'tool_calls':'stop'}],usage:{total_tokens:50}});
    };
    const router=createGroqAgentRouter({key:'test',models:['qwen/qwen3.8-27b'],send});
    const raw=await router.open({messages:[{role:'user',content:'Merhaba'}],max_tokens:128},new AbortController().signal);
    expect(raw).not.toBeNull();expect(requests).toBe(3);expect(router.status().models[0]?.probeOk).toBe(true);
  });
  it('rejects a Qwen model with wrong tool result followup',async()=>{
    const send:typeof fetch=async(_url,options)=>{
      const p=JSON.parse(String(options?.body));const call=p.tool_choice==='required';
      return Response.json({model:p.model,choices:[{finish_reason:call?'tool_calls':'stop',message:call?{role:'assistant',content:null,tool_calls:[{id:'probe',type:'function',function:{name:'hafize_probe',arguments:'{"value":42}'}}]}:{role:'assistant',content:'wrong'}}]});
    };
    const r=createGroqAgentRouter({key:'test',models:['qwen/qwen3.8-27b'],send});
    expect(await r.open({messages:[{role:'user',content:'Merhaba'}],max_tokens:128},new AbortController().signal)).toBeNull();
    expect(r.status().models[0]?.probeOk).toBe(false);
  });
});
