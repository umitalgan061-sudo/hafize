import {describe,it,expect} from 'vitest';
import {createGroqAgentRouter,createAgentFallbackQueue} from './groq-agent-router.ts';
import {completionOrigin} from './model-response-origin.ts';
const payload={messages:[{role:'user',content:'Ankara nerenin başkentidir?'}],max_tokens:256};
const tool={type:'function',function:{name:'lookup',parameters:{type:'object',properties:{}}}};
const answer=(model:string,text='Türkiye.')=>Response.json({model,choices:[{finish_reason:'stop',message:{role:'assistant',content:text}}],usage:{total_tokens:100}});
function call(model:string,name:string,value:unknown=42){return Response.json({model,choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'call1',type:'function',function:{name,arguments:JSON.stringify({value})}}]}}],usage:{total_tokens:100}});}
describe('Groq agent provider',()=>{
  it('checks both models with a real-format tool contract before routing; marks actual model',async()=>{
    let probes=0,rounds=0;
    const send:typeof fetch=async (_url,init)=>{
      const p=JSON.parse(String(init?.body));
      if(p.tools?.[0]?.function.name==='hafize_probe'){probes++;return call(p.model,'hafize_probe');}
      rounds++;expect(p.parallel_tool_calls).toBe(false);return call(p.model,'lookup');
    };
    const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
    const raw=await router.open({...payload,tools:[tool],tool_choice:'auto'},new AbortController().signal);
    expect(completionOrigin(raw)).toBe('openai/gpt-oss-120b');expect(probes).toBe(2);expect(rounds).toBe(1);
    expect(router.status().models.every(m=>m.probeOk)).toBe(true);
  });
  it('rejects unadvertised tools and falls back before execution',async()=>{
    const send:typeof fetch=async (_url,init)=>{
      const p=JSON.parse(String(init?.body));
      return call(p.model,p.tools?.[0]?.function.name==='hafize_probe'?'hafize_probe':'not_authorized');
    };
    const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
    expect(await router.open({...payload,tools:[tool]},new AbortController().signal)).toBeNull();
    expect(router.status().models.every(m=>m.retryInMs>0)).toBe(true);
  });
  it('does not use models with incorrect synthetic results',async()=>{
    const send:typeof fetch=async (_url,init)=>call(JSON.parse(String(init?.body)).model,'hafize_probe',41);
    const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
    expect(await router.open(payload,new AbortController().signal)).toBeNull();
    expect(router.status().models.every(m=>!m.probeOk)).toBe(true);
  });
  it('honors rate limits and switches to the other verified provider model',async()=>{
    const send:typeof fetch=async (_url,init)=>{
      const p=JSON.parse(String(init?.body));
      if(p.tools?.[0]?.function.name==='hafize_probe')return call(p.model,'hafize_probe');
      return p.model.endsWith('120b')?new Response(null,{status:429,headers:{'retry-after':'45'}}):answer(p.model);
    };
    const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
    expect(completionOrigin(await router.open(payload,new AbortController().signal))).toBe('openai/gpt-oss-20b');
    expect(router.status().models[0]?.retryInMs).toBe(45000);
  });
  it('skips multimodal, secret-bearing, oversized and private tool history',async()=>{
    let sent=0;const send:typeof fetch=async()=>{sent++;throw Error('must not send');};
    const r=createGroqAgentRouter({key:'test',send});
    const s=new AbortController().signal;
    for(const messages of [[{role:'user',content:[{type:'image_url'}]}],[{role:'user',content:'gsk_abcdefghijklmnop123'}],[{role:'user',content:'a'.repeat(50000)}],[{role:'tool',name:'gmail_read',tool_call_id:'x',content:'private'}]])expect(await r.open({...payload,messages},s)).toBeNull();
    expect(sent).toBe(0);
  });
  it('limits 45 simultaneous model requests and queues NVIDIA fallback fairly',async()=>{
    let active=0,peak=0,used=0;
    const send:typeof fetch=async (_url,init)=>{
      const p=JSON.parse(String(init?.body));
      if(p.tools?.[0]?.function.name==='hafize_probe')return call(p.model,'hafize_probe');
      active++;peak=Math.max(peak,active);used++;
      await new Promise(r=>setTimeout(r,5));active--;return answer(p.model);
    };
    const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
    const s=new AbortController().signal;await router.refresh(s);
    const q=createAgentFallbackQueue(6,64);let fallback=0,otherActive=0,otherPeak=0;
    const values=await Promise.all(Array.from({length:45},async()=>{
      const raw=await router.open(payload,s);if(raw)return 'groq';
      return q.run(async()=>{fallback++;otherActive++;otherPeak=Math.max(otherPeak,otherActive);await new Promise(r=>setTimeout(r,2));otherActive--;return 'nvidia';},s);
    }));
    expect(values).toHaveLength(45);expect(used+fallback).toBe(45);expect(peak).toBeLessThanOrEqual(4);expect(otherPeak).toBeLessThanOrEqual(6);expect(q.status().waiting).toBe(0);
  });
  it('removes cancelled queued work without executing it',async()=>{
    const q=createAgentFallbackQueue(1,4);let release!:()=>void;
    const first=q.run(()=>new Promise<void>(r=>{release=r;}));await Promise.resolve();
    const a=new AbortController();let called=false;
    const second=q.run(async()=>{called=true;},a.signal);a.abort();await expect(second).rejects.toBeDefined();release();await first;expect(called).toBe(false);
  });
});

it('fits a large planning output ceiling into the existing free budget without removing tools or messages',async()=>{
 const messages=[{role:'user',content:'a'.repeat(9000)}];
 let observed:any;
 const send:typeof fetch=async(_url,init)=>{
  const p=JSON.parse(String(init?.body));
  if(p.tools?.[0]?.function.name==='hafize_probe')return call(p.model,'hafize_probe');
  observed=p;return answer(p.model);
 };
 const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
 const s=new AbortController().signal;
 expect(await router.open({messages,max_tokens:6144},s)).not.toBeNull();
 expect(observed.messages).toEqual(messages);
 expect(observed.max_completion_tokens).toBeLessThan(4096);
 expect(observed.max_completion_tokens).toBeGreaterThanOrEqual(512);
 expect(await router.open({messages:[{role:'user',content:'x'.repeat(30000)}]},s)).toBeNull();
 expect(router.status().skips.budget).toBe(1);
});

it('routes exact code-only fallbacks through existing verified models and quota',async()=>{
 let sent=0;
 const send:typeof fetch=async(_url,init)=>{
  const p=JSON.parse(String(init?.body));
  if(p.tools?.[0]?.function.name==='hafize_probe')return call(p.model,'hafize_probe');
  sent++;expect(p.model).toBe('openai/gpt-oss-20b');expect(p).not.toHaveProperty('tools');
  return answer(p.model,'{"find":"old","replace":"new"}');
 };
 const router=createGroqAgentRouter({key:'test',send,now:()=>10000});
 const signal=new AbortController().signal;
 expect(router.codeReady()).toEqual([]);
 expect(await router.openCode(payload,signal,'openai/gpt-oss-20b')).toBeNull();
 await router.refresh(signal);
 expect(router.codeReady()).toContain('openai/gpt-oss-20b');
 expect(await router.openCode(payload,signal,'openai/gpt-oss-20b')).toMatchObject({model:'openai/gpt-oss-20b',finishReason:'stop',text:'{"find":"old","replace":"new"}'});
 for(const p of [{...payload,tools:[tool]},{messages:[{role:'tool',content:'private'}]},{messages:[{role:'user',content:'ghp_'+'x'.repeat(30)}]},{messages:[{role:'user',content:'a'.repeat(30000)}]}])expect(await router.openCode(p,signal,'openai/gpt-oss-20b')).toBeNull();
 expect(await router.openCode(payload,signal,'unverified')).toBeNull();expect(sent).toBe(1);
});
