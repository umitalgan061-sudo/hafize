import { describe, expect, it } from 'vitest';
import { createModelRouter, DEFAULT_MODEL_CHAIN, failureReason, parseModelChain, normalizeMistralAgentMessages, preferHealthyAgentModels, shouldTryAlternateProvider, NVIDIA_AUTH_COOLDOWN_MS } from './model-router.ts';
import {GLM_FLASH,KIMI_K31_PRO,MINIMAX_M31_FLASH,NEMOTRON_BOLT_E4B,NEMOTRON_LIGHTNING,NEMOTRON_ULTRA,QWEN4_35B_A3B,STEP_5_PREVIEW} from './model-ids.ts';

const chain = ['top', 'middle', 'bottom'];
const request = (extra: Record<string, unknown> = {}) => JSON.stringify({ model: 'anything', stream: true, messages: [{ role: 'user', content: 'x' }], ...extra });
// Like a real fetch response: headers are immutable, and touching them must not read as a model failure.
const answer = (status: number, headers: Record<string, string> = {}) => { const response = new Response(status === 200 ? '{}' : 'hata', { status, headers }); Object.defineProperty(response.headers, 'set', { value() { throw new TypeError('immutable'); } }); return response; };

function setup(script: Record<string, () => Response | Promise<Response>>, keepFirst: string[] = []) {
  const clock = { now: 1_000_000 };
  const calls: string[] = [];
  const logs: string[] = [];
  const router = createModelRouter({ chain, keepFirst, now: () => clock.now, log: (line) => logs.push(line) });
  const deliver = async (body: string) => {
    const model = JSON.parse(body).model as string;
    calls.push(model);
    return (script[model] ?? (() => answer(200)))();
  };
  return { clock, calls, logs, router, deliver };
}

describe('model router', () => {

  it('only enables cross-provider fallback for retryable provider failures',()=>{
    for(const status of [0,401,402,403,404,408,410,429,500,502,503]) expect(shouldTryAlternateProvider(status)).toBe(true);
    expect(shouldTryAlternateProvider(400)).toBe(false);
    expect(shouldTryAlternateProvider(400,'function_degraded')).toBe(true);
    expect(shouldTryAlternateProvider(422)).toBe(false);
    expect(shouldTryAlternateProvider(200)).toBe(false);
  });
  it('uses the top model whatever the client asked for', async () => {
    const { router, deliver, calls } = setup({});
    const response = await router.send(request(), deliver);
    expect(response.ok).toBe(true);
    expect(calls).toEqual(['top']);
    expect(router.status().current).toBe('top');
  });

  it.each([[402, 'kota'], [403, 'kota'], [429, 'sınır'], [404, 'yok'], [410, 'kalktı'], [500, 'hata'], [503, 'hata'], [408, 'zaman']])('falls one step on %i (%s)', async (status) => {
    const { router, deliver, calls } = setup({ top: () => answer(status) });
    expect((await router.send(request(), deliver)).ok).toBe(true);
    expect(calls).toEqual(['top', 'middle']);
  });

  it('falls on a network failure', async () => {
    const { router, deliver, calls } = setup({ top: () => { throw new TypeError('fetch failed'); } });
    expect((await router.send(request(), deliver)).ok).toBe(true);
    expect(calls).toEqual(['top', 'middle']);
  });

  it('walks down as far as it has to', async () => {
    const { router, deliver, calls } = setup({ top: () => answer(429), middle: () => answer(402) });
    expect((await router.send(request(), deliver)).ok).toBe(true);
    expect(calls).toEqual(['top', 'middle', 'bottom']);
  });

  it('does not keep knocking on a model that is out, and returns to the top when it recovers', async () => {
    let topWorks = false;
    const { router, deliver, calls, clock } = setup({ top: () => (topWorks ? answer(200) : answer(429)) });
    await router.send(request(), deliver);
    calls.length = 0;
    await router.send(request(), deliver);
    expect(calls).toEqual(['middle']);
    expect(router.status().current).toBe('middle');
    topWorks = true;
    clock.now += 61_000;
    calls.length = 0;
    await router.send(request(), deliver);
    expect(calls).toEqual(['top']);
    expect(router.status().current).toBe('top');
  });

  it('honours Retry-After', async () => {
    const { router, deliver, calls, clock } = setup({ top: () => answer(429, { 'retry-after': '300' }) });
    await router.send(request(), deliver);
    clock.now += 200_000;
    calls.length = 0;
    await router.send(request(), deliver);
    expect(calls).toEqual(['middle']);
    expect(router.status().chain[0]).toMatchObject({ ready: false, lastFailure: 'rate', retryInSeconds: 100 });
  });

  it('keeps a quota-exhausted model out for an hour', async () => {
    const { router, deliver, calls, clock } = setup({ top: () => answer(402) });
    await router.send(request(), deliver);
    clock.now += 59 * 60_000;
    calls.length = 0;
    await router.send(request(), deliver);
    expect(calls).toEqual(['middle']);
  });

  it('still answers when the whole chain is cooling down but a model has recovered', async () => {
    let down = true;
    const failing = () => answer(down ? 503 : 200);
    const { router, deliver, calls } = setup({ top: failing, middle: failing, bottom: failing });
    expect((await router.send(request(), deliver)).status).toBe(503);
    down = false;
    calls.length = 0;
    expect((await router.send(request(), deliver)).status).toBe(200);
    expect(calls).toEqual(['top']);
  });

  it('probes only two models while the whole chain is down, soonest recovery first', async () => {
    const { router, deliver, calls, logs, clock } = setup({ top: () => answer(503), middle: () => answer(503), bottom: () => answer(503) });
    expect((await router.send(request(), deliver)).status).toBe(503);
    expect(calls).toEqual(['top', 'middle', 'bottom']);
    calls.length = 0;
    clock.now += 1_000;
    expect((await router.send(request(), deliver)).status).toBe(503);
    expect(calls).toEqual(['top', 'middle']);
    expect(logs.some(line => line.includes('chain_outage_stop'))).toBe(true);
    // The two probed models now cool down longest, so the next message probes the third first.
    calls.length = 0;
    clock.now += 1_000;
    await router.send(request(), deliver);
    expect(calls).toEqual(['bottom', 'top']);
  });

  it('stops an outage probe on network errors too, and runs the full chain once cooldowns end', async () => {
    const { router, deliver, calls, clock } = setup({ top: () => { throw new TypeError('fetch failed'); }, middle: () => { throw new TypeError('fetch failed'); }, bottom: () => answer(503) });
    expect((await router.send(request(), deliver)).status).toBe(503);
    calls.length = 0;
    await expect(router.send(request(), deliver)).rejects.toThrow('fetch failed');
    expect(calls).toEqual(['top', 'middle']);
    calls.length = 0;
    clock.now += 10 * 60_000;
    await router.send(request(), deliver);
    expect(calls).toEqual(['top', 'middle', 'bottom']);
  });

  it('returns the last response unread so the caller can report it', async () => {
    const { router, deliver } = setup({ top: () => answer(500), middle: () => answer(500), bottom: () => new Response('son hata', { status: 503 }) });
    const response = await router.send(request(), deliver);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('son hata');
  });

  it('does not fall for a rejected key or a malformed request', async () => {
    for (const status of [401, 400, 422]) {
      const { router, deliver, calls } = setup({ top: () => answer(status) });
      expect((await router.send(request(), deliver)).status).toBe(status);
      expect(calls).toEqual(['top']);
    }
  });

  it('a user stopping the answer is not held against the model', async () => {
    const controller = new AbortController();
    const { router, calls } = setup({});
    const deliver = async (body: string) => { calls.push(JSON.parse(body).model); controller.abort(); throw new DOMException('aborted', 'AbortError'); };
    await expect(router.send(request(), deliver, controller.signal)).rejects.toThrow();
    expect(calls).toEqual(['top']);
    expect(router.status().chain[0]).toMatchObject({ ready: true, lastFailure: null });
  });

  it('gives up on a silent model and moves on', async () => {
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = ((fn: () => void, _ms: number) => realSetTimeout(fn, 5)) as typeof setTimeout;
    try {
      const { router, calls } = setup({});
      const deliver = (body: string, signal: AbortSignal) => {
        const model = JSON.parse(body).model as string;
        calls.push(model);
        if (model !== 'top') return Promise.resolve(answer(200));
        return new Promise<Response>((_resolve, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); });
      };
      expect((await router.send(request(), deliver)).ok).toBe(true);
      expect(calls).toEqual(['top', 'middle']);
      expect(router.status().chain[0]?.lastFailure).toBe('slow');
    } finally { globalThis.setTimeout = realSetTimeout; }
  });

  it('runs internal fast jobs on their own model first, then falls back', async () => {
    const { router, deliver, calls } = setup({ middle: () => answer(429) }, ['middle']);
    await router.send(request({ model: 'middle' }), deliver);
    expect(calls).toEqual(['middle', 'top']);
  });

  it('leaves single-purpose models and image requests alone', () => {
    const { router } = setup({});
    expect(router.shouldRoute({ model: 'x/content-safety' })).toBe(false);
    expect(router.shouldRoute({ model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' })).toBe(false);
    expect(router.shouldRoute({ model: 'any', messages: [{ content: [{ type: 'image_url' }] }] })).toBe(false);
    expect(router.shouldRoute({ model: 'any', messages: [{ content: 'yazı' }] })).toBe(true);
  });

  it('only sends the thinking switch to the model that understands it', async () => {
    const seen: Record<string, unknown>[] = [];
    const router = createModelRouter({ chain: ['a', 'x-lightning'], log: () => {} });
    await router.send(JSON.stringify({ model: 'a', chat_template_kwargs: { enable_thinking: false } }), async (body) => { seen.push(JSON.parse(body)); return answer(seen.length === 1 ? 500 : 200); });
    expect(seen[0]?.chat_template_kwargs).toBeUndefined();
    expect(seen[1]?.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('limits an instant no-thinking request to its selected fast model', async () => {
    const router = createModelRouter({ chain: ['flagship', 'x-lightning', 'backup'], keepFirst: ['x-lightning'], log: () => {} });
    const calls: Record<string, unknown>[] = [];
    const response = await router.send(request({ model: 'x-lightning' }), async body => {
      const payload = JSON.parse(body) as Record<string, unknown>;
      calls.push(payload);
      return answer(200);
    }, undefined, undefined, false, true, true);
    expect(response.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.model).toBe('x-lightning');
    expect(calls[0]?.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('keeps the free-first production chain explicit and does not auto-promote lab or unverified endpoints', () => {
    expect(DEFAULT_MODEL_CHAIN).toEqual([NEMOTRON_ULTRA,GLM_FLASH,NEMOTRON_LIGHTNING,NEMOTRON_BOLT_E4B,STEP_5_PREVIEW,MINIMAX_M31_FLASH]);
    expect(DEFAULT_MODEL_CHAIN).not.toContain(KIMI_K31_PRO);
    expect(DEFAULT_MODEL_CHAIN).not.toContain(QWEN4_35B_A3B);
  });

  it('uses the same verified hosted request profile for Kimi production calls', async () => {
    const router=createModelRouter({chain:[KIMI_K31_PRO],log:()=>{}});
    let sent:Record<string,unknown>|null=null;
    const response=await router.send(JSON.stringify({model:KIMI_K31_PRO,stream:false,max_tokens:128,temperature:0.7,seed:123,reasoning_effort:'high',tool_choice:'auto',tools:[{type:'function',function:{name:'sample'}}],messages:[{role:'user',content:'Merhaba'}]}),async body=>{sent=JSON.parse(body);return answer(200);});
    expect(response.status).toBe(200);
    expect(sent).toMatchObject({model:KIMI_K31_PRO,stream:false,max_tokens:1024,seed:0,reasoning_effort:'low',tools:[{type:'function',function:{name:'sample'}}]});
    expect(sent).not.toHaveProperty('temperature');
    expect(sent).not.toHaveProperty('tool_choice');
  });

  it('reads its chain from the environment', () => {
    expect(parseModelChain('')).toBe(DEFAULT_MODEL_CHAIN);
    expect(parseModelChain(' a, b ,a,')).toEqual(['a', 'b']);
    expect(failureReason(200)).toBeNull();
  });
});

it('quarantines a rejected NVIDIA key across the whole model chain, then lazily re-probes after cooldown', async () => {
  let rejected = true;
  const { router, deliver, calls, clock, logs } = setup({
    top: () => answer(rejected ? 401 : 200),
    middle: () => answer(200),
    bottom: () => answer(200)
  });

  const original = await router.send(request(), deliver);
  expect(original.status).toBe(401);
  expect(await original.text()).toBe('hata');
  expect(calls).toEqual(['top']);
  expect(router.status().providerAuthentication).toMatchObject({
    coolingDown: true,
    retryInSeconds: NVIDIA_AUTH_COOLDOWN_MS / 1000,
    lastRejectedAt: new Date(clock.now).toISOString()
  });
  expect(router.status().chain.every(row => row.ready && row.lastFailure === null)).toBe(true);

  calls.length = 0;
  const quarantined = await router.send(request(), deliver);
  expect(quarantined.status).toBe(401);
  expect(Number(quarantined.headers.get('retry-after'))).toBe(NVIDIA_AUTH_COOLDOWN_MS / 1000);
  expect(await quarantined.json()).toEqual({ error: { code: 'PROVIDER_AUTH_COOLDOWN' } });
  expect(calls).toEqual([]);
  expect(logs.join(' ')).not.toContain('hata');

  clock.now += NVIDIA_AUTH_COOLDOWN_MS;
  rejected = false;
  const recovered = await router.send(request(), deliver);
  expect(recovered.status).toBe(200);
  expect(calls).toEqual(['top']);
  expect(router.status().providerAuthentication).toMatchObject({ coolingDown: false, retryInSeconds: 0 });
});
 
it('keeps the response stream cancellable after headers arrive', async () => {
  const {router} = setup({});
  const controller = new AbortController();
  let captured: AbortSignal | undefined;
  await router.send(request(), async (_body, signal) => { captured = signal; return answer(200); }, controller.signal);
  controller.abort();
  expect(captured?.aborted).toBe(true);
});
it('respects a retry deadline sent as an HTTP date', async () => {
  const {router,deliver} = setup({top:()=>answer(429,{'retry-after':new Date(1_300_000).toUTCString()})});
  await router.send(request(),deliver);
  expect(router.status().chain[0]?.retryInSeconds).toBe(300);
});

it('uses measured compatible models without expanding the configured chain', async () => {
  const calls: string[] = [];
  const router = createModelRouter({ chain, preferredModels: () => ['external/model', 'middle'], log: () => {} });
  await router.send(request(), async body => { const model=JSON.parse(body).model; calls.push(model); return answer(model==='middle'?503:200); });
  expect(calls).toEqual(['middle','top']);
});


it('uses configured extra candidates only after measured preference, never arbitrary model IDs',async()=>{
  const attempts:string[]=[];
  let measured:readonly string[]=[];
  const router=createModelRouter({chain:['base'],extraCandidates:['verified-extra'],preferredModels:()=>measured,log:()=>{}});
  const deliver=async(body:string)=>{attempts.push(JSON.parse(body).model);return answer(200);};
  await router.send(request(),deliver);
  expect(attempts).toEqual(['base']);
  measured=['unknown','verified-extra'];
  await router.send(request(),deliver);
  expect(attempts).toEqual(['base','verified-extra']);
  measured=[];
  await router.send(request(),deliver);
  expect(attempts).toEqual(['base','verified-extra','base']);
});

it('does not swap specialized or non-text inputs into general chat models',()=>{
  const router=createModelRouter({chain:['base'],extraCandidates:['extra']});
  for(const model of ['nvidia/test-vl','nvidia/nemotron-ocr','nvidia/parakeet','nvidia/test-rerank']) expect(router.shouldRoute({model})).toBe(false);
  for(const type of ['input_audio','video_url','file']) expect(router.shouldRoute({model:'base',messages:[{content:[{type}]}]})).toBe(false);
  expect(router.status().extraCandidates).toEqual([{model:'extra',ready:true,lastFailure:null,retryInSeconds:0}]);
});

it('penalizes the model that owns the broken response, not a concurrent response',async()=>{
  const router=createModelRouter({chain:['first','second'],keepFirst:['second'],log:()=>{}});
  const first=await router.send(request({model:'first'}),async()=>answer(200));
  const second=await router.send(request({model:'second'}),async()=>answer(200));
  expect(router.modelFor(first)).toBe('first');
  expect(router.modelFor(second)).toBe('second');
  expect(router.status().current).toBe('second');
  router.penalizeModel(router.modelFor(first));
  expect(router.status().chain.map(m=>m.ready)).toEqual([false,true]);
  router.penalizeModel(null);
  expect(router.status().chain[1]?.ready).toBe(true);
});

it('passes trusted expert identity separately without forwarding metadata to NVIDIA',async()=>{const router=createModelRouter({chain:['a','b'],preferredModels:(_payload,_candidates,expertId)=>expertId==='expert-math'?['b']:[],log:()=>{}});await router.send(request(),async(body)=>{expect(JSON.parse(body).model).toBe('b');expect(JSON.parse(body).expertId).toBeUndefined();return answer(200);},undefined,'expert-math');});

it('bounds and penalizes a silent final model without cancelling an already-open stream',async()=>{
  const realSetTimeout=globalThis.setTimeout;
  globalThis.setTimeout=((fn:()=>void,_ms:number)=>realSetTimeout(fn,5)) as typeof setTimeout;
  try{
    const router=createModelRouter({chain:['only'],log:()=>{}});
    await expect(router.send(request(),async(_body,signal)=>new Promise<Response>((_resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(new DOMException('timeout','AbortError')),{once:true});
    }))).rejects.toThrow();
    expect(router.status().chain[0]).toMatchObject({ready:false,lastFailure:'slow'});
  }finally{globalThis.setTimeout=realSetTimeout;}
});

it('observes provider fallback, actual stream errors and excludes caller cancellations',async()=>{
 const events:import('./model-runtime-evidence.ts').RuntimeAttempt[]=[];
 const router=createModelRouter({chain:['a','b'],observeAttempt:e=>events.push(e),log:()=>{}});
 const res=await router.send(request(),async body=>answer(JSON.parse(body).model==='a'?503:200));
 router.penalizeModel(router.modelFor(res));
 expect(events.map(({model,outcome})=>({model,outcome}))).toEqual([{model:'a',outcome:'provider_failure'},{model:'b',outcome:'headers_ok'},{model:'b',outcome:'stream_failure'}]);
 const controller=new AbortController();
 await expect(router.send(request(),async()=>{controller.abort();throw new DOMException('abort','AbortError');},controller.signal)).rejects.toThrow();
 expect(events).toHaveLength(3);
});

it('leads with the NVIDIA flagship for agentic reliability and keeps preview-only Kimi out', () => {
  expect(DEFAULT_MODEL_CHAIN[0]).toBe('nvidia/nemotron-3-ultra-550b-a55b');
  expect(DEFAULT_MODEL_CHAIN).not.toContain('mistralai/mistral-large-4-1t-a52b');
  expect(DEFAULT_MODEL_CHAIN).not.toContain('moonshotai/kimi-k3.1-pro');
  // Every chain entry must be a real, currently served model id.
  expect(DEFAULT_MODEL_CHAIN).not.toContain('meta/muse-glimmer-30b');
});
it('prefers fast voice candidates even when the requested model is a large default', async () => {
  const calls:string[]=[];
  const router=createModelRouter({chain:['huge','quick-lightning','quick-flash'],log:()=>{}});
  const result=await router.send(request({model:'huge'}),async body=>{
    const model=JSON.parse(body).model;calls.push(model);
    return new Response('data: {"choices":[{"delta":{"content":"Merhaba"}}]}\n\ndata: [DONE]\n\n');
  },undefined,undefined,true);
  expect(calls).toEqual(['quick-lightning']);
  expect(router.modelFor(result)).toBe('quick-lightning');
  await result.body?.cancel();
});

it('limits voice fallback to two fast models and never reaches the slow reasoning model',async()=>{
  const calls:string[]=[];
  const router=createModelRouter({chain:['huge','quick-lightning','quick-flash'],log:()=>{}});
  const result=await router.send(request({model:'huge'}),async body=>{
    const model=JSON.parse(body).model as string;
    calls.push(model);
    const delta=model==='quick-lightning'?{reasoning_content:'not yet visible'}:{content:'Hazırım, seni dinliyorum.'};
    return new Response('data: '+JSON.stringify({model,choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
  },undefined,undefined,true);
  expect(calls).toEqual(['quick-lightning','quick-flash']);
  expect(router.modelFor(result)).toBe('quick-flash');
  expect(await result.text()).toContain('Hazırım');
});


describe('bounded HTTP 400 compatibility recovery', () => {
  const rejection = (code: string, param?: string) => new Response(JSON.stringify({
    error: { code, param, message: 'private provider detail' }
  }), { status: 400, headers: { 'content-type': 'application/json' } });
  const tools = [{ type: 'function', function: { name: 'example', parameters: { type: 'object' } } }];
  const degradedFunction = () => new Response(JSON.stringify({
    type: 'urn:nvcf-worker-service:problem-details:bad-request',
    title: 'Bad Request',
    status: 400,
    detail: "Function id '948fe171-ce7a-4332-8bc0-5e14e90259f9': DEGRADED function cannot be invoked",
    requestId: '00000000-0000-4000-8000-000000000001'
  }), { status: 400, headers: { 'content-type': 'application/problem+json' } });

  it('treats NVIDIA NVCF DEGRADED as a model outage and falls back without changing the request', async () => {
    const { router, deliver, calls, logs } = setup({ top: degradedFunction });
    const response = await router.send(request({ tools, tool_choice: 'auto' }), deliver);
    expect(response.ok).toBe(true);
    expect(calls).toEqual(['top', 'middle']);
    expect(router.status().chain[0]).toMatchObject({ model: 'top', ready: false, lastFailure: 'degraded' });
    expect(logs.join(' ')).toContain('function_degraded');
    expect(logs.join(' ')).toContain('try_next_model');
    expect(logs.join(' ')).not.toContain('948fe171');
  });

  it('walks to the next healthy model when more than one NVCF function is degraded', async () => {
    const { router, deliver, calls } = setup({ top: degradedFunction, middle: degradedFunction });
    expect((await router.send(request(), deliver)).ok).toBe(true);
    expect(calls).toEqual(['top', 'middle', 'bottom']);
    expect(router.status().chain.slice(0, 2).every(row => !row.ready && row.lastFailure === 'degraded')).toBe(true);
  });

  it('does not fall back for an unrelated top-level NVCF 400', async () => {
    const invalid = new Response(JSON.stringify({
      type: 'urn:nvcf-worker-service:problem-details:bad-request',
      title: 'Bad Request',
      status: 400,
      detail: 'Invalid request parameter: unknown_sampling_mode'
    }), { status: 400, headers: { 'content-type': 'application/problem+json' } });
    const { router, deliver, calls, logs } = setup({ top: () => invalid });
    const response = await router.send(request(), deliver);
    expect(response.status).toBe(400);
    expect(calls).toEqual(['top']);
    expect(logs.join(' ')).toContain('compatibility":"unclassified');
  });

  it('uses a different configured model after an explicit context-limit rejection', async () => {
    const { router, deliver, calls, logs } = setup({ top: () => rejection('context_length_exceeded') });
    expect((await router.send(request(), deliver)).ok).toBe(true);
    expect(calls).toEqual(['top', 'middle']);
    expect(router.status().chain[0]?.ready).toBe(true);
    expect(logs.join(' ')).toContain('context_limit');
    expect(logs.join(' ')).not.toContain('private provider detail');
  });
  it('preserves tool definitions and results during a tool compatibility fallback', async () => {
    const { router } = setup({});
    const messages = [{ role: 'user', content: 'x' }, { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'example', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'call_1', content: 'result' }];
    const seen: Record<string, unknown>[] = [];
    const response = await router.send(request({ messages, tools, tool_choice: 'auto' }), async body => {
      seen.push(JSON.parse(body));
      return seen.length === 1 ? rejection('tools_not_supported') : answer(200);
    });
    expect(response.ok).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[1]?.messages).toEqual(messages);
    expect(seen[1]?.tools).toEqual(tools);
    expect(seen[1]?.tool_choice).toBe('auto');
  });
  it('removes only optional usage metadata on an explicit unsupported parameter', async () => {
    const { router } = setup({});
    const seen: Record<string, unknown>[] = [];
    const response = await router.send(request({ tools, stream_options: { include_usage: true } }), async body => {
      seen.push(JSON.parse(body));
      return seen.length === 1 ? rejection('unsupported_parameter', 'stream_options') : answer(200);
    });
    expect(response.ok).toBe(true);
    expect(seen.map(p => p.model)).toEqual(['top', 'top']);
    expect(seen[1]?.stream_options).toBeUndefined();
    expect(seen[1]?.tools).toEqual(tools);
  });
  it.each(['content_policy_violation','invalid_request_error','unknown_code'])('does not switch models on %s', async code => {
    const { router, deliver, calls } = setup({ top: () => rejection(code) });
    const response = await router.send(request({ tools }), deliver);
    expect(calls).toEqual(['top']);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe(code);
  });
  it('bounds compatibility attempts to two extra requests', async () => {
    const calls: string[] = [];
    const router = createModelRouter({ chain: ['a','b','c','d','e'], log: () => {} });
    const response = await router.send(request(), async body => {
      calls.push(JSON.parse(body).model);
      return rejection('context_length_exceeded');
    });
    expect(calls).toEqual(['a','b','c']);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('context_length_exceeded');
  });
  it('does not retry if the caller cancelled during the rejected request', async () => {
    const {router} = setup({});
    const controller = new AbortController();
    let calls = 0;
    await expect(router.send(request(), async () => {
      calls++; controller.abort(); return rejection('context_length_exceeded');
    }, controller.signal)).rejects.toThrow();
    expect(calls).toBe(1);
  });
  it('does not alter the voice lane or retry oversized diagnostics', async () => {
    const {router, calls, deliver} = setup({top: () => new Response(JSON.stringify({ error: { code: 'context_length_exceeded', message: 'x'.repeat(9000) } }), {status:400})});
    expect((await router.send(request(), deliver)).status).toBe(400);
    expect(calls).toEqual(['top']);
  });
});

describe('Mistral Large 4 agent message ordering',()=>{
 const mistral='mistralai/mistral-large-4-1t-a52b';
 const messages=[
  {role:'system',content:'Original authority and tool restrictions'},
  {role:'user',content:'Inspect repository'},
  {role:'assistant',content:'',tool_calls:[{id:'call_1',type:'function',function:{name:'github_read_file',arguments:'{}'}}]},
  {role:'tool',name:'github_read_file',tool_call_id:'call_1',content:'{"ok":true}'},
  {role:'system',content:'Server progress reminder; do not repeat writes'},
  {role:'assistant',content:'',tool_calls:[{id:'call_2',type:'function',function:{name:'github_inspect',arguments:'{}'}}]},
  {role:'tool',name:'github_inspect',tool_call_id:'call_2',content:'{"ok":true}'},
  {role:'system',content:'Latest server reminder: authorization is unchanged'}
 ];
 it('preserves all instructions and non-system rows with original tool IDs and arguments',()=>{
  const payload={messages,tools:[{type:'function',function:{name:'github_read_file'}}],max_tokens:6144};
  const snapshot=JSON.stringify(payload);
  const next=normalizeMistralAgentMessages(payload,mistral);
  expect(next.messages).toEqual([...messages.filter(m=>m.role==='system'),...messages.filter(m=>m.role!=='system')]);
  expect(next.tools).toBe(payload.tools);
  expect(next.max_tokens).toBe(6144);
  expect(JSON.stringify(payload)).toBe(snapshot);
  expect(normalizeMistralAgentMessages(next,mistral)).toBe(next);
  expect(normalizeMistralAgentMessages(payload,'nvidia/nemotron-3.5-lightning-30b-a3b')).toBe(payload);
 });
 it('sends a provider-compatible history instead of a template-rejected model round',async()=>{
  const router=createModelRouter({chain:[mistral],log:()=>{}});
  let sent=0;
  const response=await router.send(request({messages,tools:[{type:'function',function:{name:'github_read_file'}}]}),async raw=>{
   sent++;
   const p=JSON.parse(raw);
   const invalid=p.messages.some((m:any,i:number)=>m.role==='system'&&i>0&&['tool','assistant'].includes(p.messages[i-1].role));
   return invalid?Response.json({error:{message:'Unexpected role'}},{status:400}):Response.json({ok:true});
  });
  expect(response.ok).toBe(true);expect(sent).toBe(1);
 });
 it('does not rewrite unknown roles or non-text system instructions',()=>{
  for(const row of [{role:'developer',content:'note'},{role:'system',content:[{type:'text',text:'note'}]}]){
   const p={messages:[...messages,row]};
   expect(normalizeMistralAgentMessages(p,mistral)).toBe(p);
  }
 });
});

it('prioritizes other configured chat models only for tool-history rounds during a failed probe cooldown',()=>{
 const slow='mistralai/mistral-large-4-1t-a52b',fast='nvidia/nemotron-3.5-lightning-30b-a3b',vision='example/vision';
 const p={tools:[{}],messages:[{role:'tool',content:'result'}]};
 expect(preferHealthyAgentModels(p,[slow],[slow,fast,vision],1000,500)).toEqual([fast,slow]);
 expect(preferHealthyAgentModels(p,[slow],[slow,fast],1000,1001)).toEqual([slow]);
 expect(preferHealthyAgentModels({messages:[{role:'user',content:'hi'}]},[slow],[slow,fast],1000,500)).toEqual([slow]);
});

it('stops after two rate limits instead of burning the whole chain, and keeps the top model ready',async()=>{
  const {router,deliver,calls,logs}=setup({top:()=>answer(429),middle:()=>answer(429),bottom:()=>answer(200)});
  expect((await router.send(request(),deliver)).status).toBe(429);
  expect(calls).toEqual(['top','middle']);
  expect(logs.some(line=>line.includes('key_rate_limited_stop'))).toBe(true);
  // a key-wide limit is not a model failure: the next question still starts at the top
  expect(router.status().chain.map(entry=>entry.ready)).toEqual([true,true,true]);
});

it('still falls one step when only one model is rate limited',async()=>{
  const {router,deliver,calls}=setup({top:()=>answer(429)});
  expect((await router.send(request(),deliver)).status).toBe(200);
  expect(calls).toEqual(['top','middle']);
});

describe('a model the person picked (audit finding 15)', () => {
  const routed = (honorRequested?: (id: string) => boolean, extraCandidates: string[] = []) => {
    const calls: string[] = []; const clock = { now: 1_000_000 };
    const fails = new Set<string>();
    const router = createModelRouter({ chain, extraCandidates, honorRequested, now: () => clock.now, log: () => {} });
    const deliver = async (body: string) => { const model = JSON.parse(body).model as string; calls.push(model); return answer(fails.has(model) ? 503 : 200); };
    return { router, calls, deliver, fails };
  };
  it('tries a picked chain model first and falls back to the usual order when it fails', async () => {
    const r = routed();
    await r.router.send(request({ model: 'bottom' }), r.deliver);
    expect(r.calls).toEqual(['bottom']);
    r.calls.length = 0; r.fails.add('bottom');
    await r.router.send(request({ model: 'bottom' }), r.deliver);
    expect(r.calls).toEqual(['bottom', 'top']);
    // Cooling down, the pick is skipped rather than retried on every message.
    r.calls.length = 0;
    await r.router.send(request({ model: 'bottom' }), r.deliver);
    expect(r.calls).toEqual(['top']);
  });
  it('honours a catalog model only when the catalog vouches for it', async () => {
    const r = routed(id => id === 'vendor/listed');
    await r.router.send(request({ model: 'vendor/listed' }), r.deliver);
    expect(r.calls).toEqual(['vendor/listed']);
    r.calls.length = 0;
    await r.router.send(request({ model: 'vendor/made-up' }), r.deliver);
    expect(r.calls).toEqual(['top']);
  });
  it('keeps the measured order for experts and never honours single-purpose models', async () => {
    const r = routed(() => true);
    await r.router.send(request({ model: 'bottom' }), r.deliver, null, 'expert-1');
    expect(r.calls).toEqual(['top']);
    r.calls.length = 0;
    await r.router.send(request({ model: 'vendor/text-embed-1' }), r.deliver);
    expect(r.calls).toEqual(['top']);
  });
  it('survives a throwing catalog lookup', async () => {
    const r = routed(() => { throw Error('boom'); });
    await r.router.send(request({ model: 'vendor/listed' }), r.deliver);
    expect(r.calls).toEqual(['top']);
  });
});


it('stops the model fallback chain at the shared local budget without penalizing unattempted models',async()=>{
  const {createAgentCallBudget,AgentCallBudgetExceededError}=await import('./agent-call-budget.ts');
  const budget=createAgentCallBudget(1);
  const events:import('./model-runtime-evidence.ts').RuntimeAttempt[]=[];
  const router=createModelRouter({chain:['a','b','c'],observeAttempt:e=>events.push(e),log:()=>{}});
  const calls:string[]=[];
  await budget.run(async()=>{
    await expect(router.send(request(),async body=>{
      budget.charge();calls.push(JSON.parse(body).model);return answer(503);
    })).rejects.toBeInstanceOf(AgentCallBudgetExceededError);
    expect(budget.current()).toEqual({limit:1,calls:1});
  });
  expect(calls).toEqual(['a']);
  expect(events.map(e=>[e.model,e.outcome])).toEqual([['a','provider_failure']]);
  expect(router.status().chain.slice(1).every(m=>m.ready&&m.lastFailure===null)).toBe(true);
});

it('counts compatibility retries against the same hard model budget',async()=>{
  const {createAgentCallBudget,AgentCallBudgetExceededError}=await import('./agent-call-budget.ts');
  const budget=createAgentCallBudget(1);
  const router=createModelRouter({chain:['a','b'],log:()=>{}});
  let sent=0;
  await budget.run(async()=>{
    await expect(router.send(request({stream_options:{include_usage:true}}),async()=>{
      budget.charge();sent++;
      return new Response(JSON.stringify({error:{code:'unsupported_parameter',param:'stream_options'}}),{status:400});
    })).rejects.toBeInstanceOf(AgentCallBudgetExceededError);
    expect(budget.current()?.calls).toBe(1);
  });
  expect(sent).toBe(1);
  expect(router.status().chain.every(m=>m.ready)).toBe(true);
});

describe('light lane for plain chat lines',()=>{
 const lightChain=['nvidia/nemotron-ultra','z-ai/glm-flash','nvidia/nemotron-lightning','other/big'];
 const make=(script:Record<string,()=>Response>={})=>{
  const calls:string[]=[];const events:Array<{model:string;lane?:string}>=[];
  const router=createModelRouter({chain:lightChain,now:()=>1_000_000,log:()=>{},observeAttempt:e=>events.push(e)});
  const deliver=async(body:string)=>{const model=JSON.parse(body).model as string;calls.push(model);return (script[model]??(()=>answer(200)))();};
  return {router,deliver,calls,events};
 };
 it('starts a toolless chat line on a quick model and records the attempt as light',async()=>{
  const x=make();
  await x.router.send(request(),x.deliver,undefined,undefined,false,true);
  expect(x.calls).toEqual(['z-ai/glm-flash']);
  expect(x.events.at(-1)).toMatchObject({model:'z-ai/glm-flash',lane:'light'});
 });
 it('keeps the whole chain behind the quick models when they fail',async()=>{
  const x=make({'z-ai/glm-flash':()=>answer(503),'nvidia/nemotron-lightning':()=>answer(503)});
  const response=await x.router.send(request(),x.deliver,undefined,undefined,false,true);
  expect(response.ok).toBe(true);
  expect(x.calls).toEqual(['z-ai/glm-flash','nvidia/nemotron-lightning','nvidia/nemotron-ultra']);
 });
 it('leaves the flagship first for requests with tools and for ordinary turns',async()=>{
  const withTools=make();
  await withTools.router.send(request({tools:[{type:'function',function:{name:'web_search'}}]}),withTools.deliver,undefined,undefined,false,true);
  expect(withTools.calls[0]).toBe('nvidia/nemotron-ultra');
  const ordinary=make();
  await ordinary.router.send(request(),ordinary.deliver);
  expect(ordinary.calls[0]).toBe('nvidia/nemotron-ultra');
 });
 it('still tries the model the person picked first',async()=>{
  const x=make();
  await x.router.send(request({model:'other/big'}),x.deliver,undefined,undefined,false,true);
  expect(x.calls[0]).toBe('other/big');
 });
});
