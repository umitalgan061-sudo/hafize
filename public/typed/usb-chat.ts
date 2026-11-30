import { HafizeSseClient } from './hafize-sse.ts';

const origin = 'http://127.0.0.1:8080';
const localFetch: typeof fetch = (url, options) => fetch(url, {
  ...options, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store'
});

export const usbChat = new HafizeSseClient(origin, localFetch);

export async function usbModels() {
  const response = await localFetch(origin + '/v1/models', { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('USB_MODEL_UNAVAILABLE');
  const { data } = await response.json();
  const models: string[] = Array.isArray(data)
    ? data.flatMap(item => typeof item?.id === 'string' && item.id ? [item.id] : [])
    : [];
  return { models, defaultModel: models[0] || '' };
}

export function usbRequest(payload: Record<string, unknown>) {
  const voice = payload.voice_conversation === true;
  const system = 'Sen Hafize adlı Türkçe asistansın.' + (voice ? ' Sesli konuşuyorsun. Kısa, doğal cümlelerle yanıt ver.' : '');
  return {
    model: payload.model, stream: true, max_tokens: payload.max_tokens,
    chat_template_kwargs: { enable_thinking: false },
    messages: [{ role: 'system', content: system }, ...(Array.isArray(payload.messages) ? payload.messages : [])]
  };
}
