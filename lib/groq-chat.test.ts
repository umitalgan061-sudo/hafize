import { describe, expect, it, vi } from 'vitest';
import { createGroqChat, GROQ_CHAT_MODELS } from './groq-chat.ts';

const input = {messages: [{role: 'user', content: 'Merhaba'}], max_tokens: 512};
const signal = new AbortController().signal;
function event(model: string, delta: object) {
  return new Response('data: ' + JSON.stringify({model,choices:[{delta}]}) + '\n\ndata: [DONE]\n\n',
    {headers: {'Content-Type':'text/event-stream'}});
}

describe('Groq conversation routing', () => {
  it.each(['voice','text'] as const)('delivers verified visible content for %s', async lane => {
    const model = GROQ_CHAT_MODELS[lane];
    const send = vi.fn<typeof fetch>(async () => event(model,{content:'Merhaba'}));
    const chat = createGroqChat('test', send);
    const response = await chat.open(input, signal, lane === 'voice');
    expect(await response?.text()).toContain('Merhaba');
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(JSON.parse(String(init?.body))).toMatchObject({model, include_reasoning:false,stream:true});
  });

  it('falls back on mismatched identity, reasoning-only streams and missing credentials', async () => {
    for (const res of [event('other',{content:'Merhaba'}),event(GROQ_CHAT_MODELS.text,{reasoning:'hi'})]) {
      expect(await createGroqChat('test', async () => res).open(input,signal)).toBeNull();
    }
    const send = vi.fn<typeof fetch>();
    expect(await createGroqChat('',send).open(input,signal)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('honors rate limit per model without issuing a second request or retrying cancellation',async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null,{status:429,headers:{'retry-after':'60'}}))
      .mockResolvedValueOnce(event(GROQ_CHAT_MODELS.voice,{content:'Selam'}));
    const chat = createGroqChat('test',send);
    expect(await chat.open(input,signal)).toBeNull();
    expect(await chat.open(input,signal)).toBeNull();
    expect(await (await chat.open(input,signal,true))?.text()).toContain('Selam');
    await expect(chat.open(input,AbortSignal.abort())).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('does not block unrelated text requests after an empty reasoning-only answer', async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(event(GROQ_CHAT_MODELS.text,{reasoning:'budget exhausted'}))
      .mockResolvedValueOnce(event(GROQ_CHAT_MODELS.text,{content:'Merhaba'}));
    const chat = createGroqChat('test',send,()=>1000);
    expect(await chat.open(input,signal)).toBeNull();
    expect(await (await chat.open(input,signal))?.text()).toContain('Merhaba');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('honors HTTP-date retry-after and preserves voice availability', async () => {
    let clock = Date.parse('2026-12-01T12:00:00Z');
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null,{status:429,headers:{'retry-after':new Date(clock+90_000).toUTCString()}}))
      .mockResolvedValueOnce(event(GROQ_CHAT_MODELS.voice,{content:'Ses'}))
      .mockResolvedValueOnce(event(GROQ_CHAT_MODELS.text,{content:'Metin'}));
    const chat = createGroqChat('test',send,()=>clock);
    expect(await chat.open(input,signal)).toBeNull();
    clock += 60_000;
    expect(await chat.open(input,signal)).toBeNull();
    expect(await (await chat.open(input,signal,true))?.text()).toContain('Ses');
    clock += 30_000;
    expect(await (await chat.open(input,signal))?.text()).toContain('Metin');
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('shares authentication cooldown between lanes', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null,{status:401}));
    const chat = createGroqChat('test',send,()=>1000);
    expect(await chat.open(input,signal)).toBeNull();
    expect(await chat.open(input,signal,true)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('bounds the first audible voice token wait to 3.2 seconds',async()=>{
    vi.useFakeTimers();
    try {
      const send=vi.fn<typeof fetch>((_url,init)=>new Promise<Response>((_resolve,reject)=>{
        init?.signal?.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true});
      }));
      const chat=createGroqChat('test',send,()=>1000);
      const pending=chat.open(input,new AbortController().signal,true);
      await vi.advanceTimersByTimeAsync(3199);
      expect(send).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toBeNull();
      expect(send.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('normalizes invalid completion limits without changing model identity', async () => {
    const send = vi.fn<typeof fetch>(async () => event(GROQ_CHAT_MODELS.text,{content:'Merhaba'}));
    const chat = createGroqChat('test',send);
    await (await chat.open({...input,max_tokens:NaN},signal))?.text();
    expect(JSON.parse(String(send.mock.calls[0]![1]?.body)).max_completion_tokens).toBe(4096);
  });
});
