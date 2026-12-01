import { waitForFirstVoiceText } from './voice-first-text.ts';

export const GROQ_CHAT_MODELS = { text: 'openai/gpt-oss-120b', voice: 'openai/gpt-oss-20b' } as const;
type Lane = keyof typeof GROQ_CHAT_MODELS;

interface ChatPayload {
  messages: unknown;
  max_tokens: number;
  temperature?: number;
  top_p?: number;
}

export function createGroqChat(key = process.env.GROQ_API_KEY?.trim(), send = fetch, now = Date.now) {
  const pauseUntil = { text: 0, voice: 0 };
  async function open(payload: ChatPayload, signal: AbortSignal, voice = false): Promise<Response | null> {
    signal.throwIfAborted();
    const lane: Lane = voice ? 'voice' : 'text';
    if (!key || now() < pauseUntil[lane]) return null;
    if (!Array.isArray(payload.messages) || !payload.messages.length ||
        !payload.messages.every(message => message && typeof message.content === 'string' &&
          ['system', 'user', 'assistant'].includes(message.role))) return null;

    const model = GROQ_CHAT_MODELS[lane];
    const timeout = new AbortController();
    const firstTextTimer = setTimeout(() => timeout.abort(), voice ? 4500 : 9000);
    const upstreamSignal = AbortSignal.any([signal, timeout.signal]);
    try {
      const response = await send('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        redirect: 'error',
        signal: upstreamSignal,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          model, messages: payload.messages.map(({role, content}) => ({role, content})), stream: true,
          reasoning_effort: voice ? 'low' : 'medium', include_reasoning: false,
          max_completion_tokens: Math.min(voice ? 768 : 4096, Math.max(1, payload.max_tokens)),
          temperature: payload.temperature, top_p: payload.top_p
        })
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) {
        const retrySeconds = Number(response.headers.get('retry-after'));
        if (response.status === 429 || response.status >= 500) {
          pauseUntil[lane] = now() + (retrySeconds > 0 && Number.isFinite(retrySeconds) ? retrySeconds : 30) * 1000;
        } else if ([401, 403, 404].includes(response.status)) {
          pauseUntil[lane] = now() + 60_000;
        }
        console.warn('hafize.groq_chat upstream_status', lane, response.status);
        await response.body?.cancel();
        return null;
      }
      return await waitForFirstVoiceText(response, upstreamSignal, model);
    } catch {
      signal.throwIfAborted();
      pauseUntil[lane] = now() + 30_000;
      console.warn('hafize.groq_chat no_first_text', lane);
      return null;
    } finally {
      clearTimeout(firstTextTimer);
    }
  }
  return { open, configured: Boolean(key) };
}
