import {GPT_OSS_120B,GPT_OSS_20B} from './model-ids.ts';
import { waitForFirstVoiceText } from './voice-first-text.ts';

export const GROQ_CHAT_MODELS = { text: GPT_OSS_120B, voice: GPT_OSS_20B } as const;
type Lane = keyof typeof GROQ_CHAT_MODELS;

interface ChatPayload {
  messages: unknown;
  max_tokens: number;
  temperature?: number;
  top_p?: number;
}

// Retry-After may be either delta-seconds or an HTTP date (RFC 9110).
function retryDelay(value: string | null, now: number): number {
  if (value !== null && value.trim()) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.max(1000, seconds * 1000);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(1000, date - now);
  }
  return 30_000;
}

export function createGroqChat(key = process.env.GROQ_API_KEY?.trim(), send = fetch, now = Date.now) {
  const pauseUntil = { text: 0, voice: 0 };
  let authPauseUntil = 0;
  const pause = (lane: Lane, ms: number) => {
    pauseUntil[lane] = Math.max(pauseUntil[lane], now() + ms);
  };
  async function open(payload: ChatPayload, signal: AbortSignal, voice = false): Promise<Response | null> {
    signal.throwIfAborted();
    const lane: Lane = voice ? 'voice' : 'text';
    if (!key || now() < Math.max(authPauseUntil, pauseUntil[lane])) return null;
    if (!Array.isArray(payload.messages) || !payload.messages.length ||
        !payload.messages.every(message => message && typeof message.content === 'string' &&
          ['system', 'user', 'assistant'].includes(message.role))) return null;

    const model = GROQ_CHAT_MODELS[lane];
    const started = now();
    const maxTokens = Number.isFinite(payload.max_tokens) ? Math.floor(payload.max_tokens) : (voice ? 768 : 4096);
    const timeout = new AbortController();
    const firstTextTimer = setTimeout(() => timeout.abort(), voice ? 3200 : 9000);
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
          max_completion_tokens: Math.min(voice ? 768 : 4096, Math.max(1, maxTokens)),
          temperature: payload.temperature, top_p: payload.top_p
        })
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) {
        if (response.status === 429 || response.status >= 500) {
          pause(lane, retryDelay(response.headers.get('retry-after'), now()));
        } else if ([401, 403].includes(response.status)) {
          authPauseUntil = Math.max(authPauseUntil, now() + 60_000);
        } else if ([404, 410].includes(response.status)) {
          pause(lane, 60_000);
        } else if (response.ok) {
          pause(lane, 5_000); // Unexpected non-stream response.
        }
        console.warn('hafize.groq_chat upstream_status', lane, response.status);
        await response.body?.cancel();
        return null;
      }
      const verified = await waitForFirstVoiceText(response, upstreamSignal, model);
      console.info('hafize.groq_chat first_text', lane, model, Math.max(0, now() - started));
      return verified;
    } catch (error) {
      signal.throwIfAborted();
      const code = error instanceof Error ? error.message : '';
      // An answer that uses its completion budget on reasoning is not a provider outage.
      // Do not block subsequent unrelated conversations for a full 30 seconds.
      const reason = timeout.signal.aborted ? 'TIMEOUT' :
        /^VOICE_(EMPTY_STREAM|UPSTREAM_ERROR|MODEL_MISMATCH|MODEL_UNVERIFIED|FIRST_TEXT_BUFFER_LIMIT)$/.test(code) ? code : 'NETWORK';
      if (reason !== 'VOICE_EMPTY_STREAM') pause(lane, reason === 'NETWORK' ? 10_000 : 5_000);
      console.warn('hafize.groq_chat no_first_text', lane, reason, Math.max(0, now() - started));
      return null;
    } finally {
      clearTimeout(firstTextTimer);
    }
  }
  return { open, configured: Boolean(key) };
}
