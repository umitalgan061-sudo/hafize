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
});
