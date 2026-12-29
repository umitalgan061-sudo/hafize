import { randomUUID } from 'node:crypto';

export type OpenCodeGatewayVendor = 'go' | 'zen';

const BASE_URLS: Readonly<Record<OpenCodeGatewayVendor, string>> = Object.freeze({
  go: 'https://opencode.ai/zen/go/v1',
  zen: 'https://opencode.ai/zen/v1'
});
const GO_GOOGLE_MODELS_URL = 'https://opencode.ai/inference/go/v1/models';
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGES = 100;
const MAX_MESSAGE_CHARS = 50_000;
const MAX_TOTAL_CHARS = 400_000;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const CACHE_TTL_MS = 5 * 60_000;
const STALE_CACHE_TTL_MS = 6 * 60 * 60_000;

type ChatRole = 'system' | 'user' | 'assistant';
interface ChatMessage { readonly role: ChatRole; readonly content: string; }
interface ChatPayload {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly temperature?: number;
  readonly top_p?: number;
  readonly max_tokens?: number;
}
type EndpointKind = 'chat-completions' | 'responses' | 'messages' | 'google';

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function invalid(field: string): never { throw new Error('INVALID_OPENCODE_REQUEST:' + field); }
function modelId(value: unknown): string {
  if (typeof value !== 'string' || !MODEL_ID.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) return invalid('model');
  return value;
}
function boundedNumber(value: unknown, name: string, min: number, max: number, integer = false): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || (integer && !Number.isInteger(value))) return invalid(name);
  return Math.min(max, Math.max(min, value));
}
function normalizePayload(value: unknown): ChatPayload {
  const source = object(value);
  if (!source) return invalid('payload');
  const allowed = new Set(['model', 'messages', 'stream', 'temperature', 'top_p', 'max_tokens']);
  if (Object.keys(source).some(key => !allowed.has(key))) return invalid('payload.field');
  if (source.stream !== undefined && source.stream !== false) return invalid('stream');
  if (!Array.isArray(source.messages) || source.messages.length < 1 || source.messages.length > MAX_MESSAGES) return invalid('messages');
  let total = 0;
  const messages = source.messages.map(raw => {
    const item = object(raw);
    if (!item || !['system', 'user', 'assistant'].includes(String(item.role))) return invalid('messages.role');
    if (typeof item.content !== 'string' || item.content.length > MAX_MESSAGE_CHARS) return invalid('messages.content');
    total += item.content.length;
    return Object.freeze({ role: item.role as ChatRole, content: item.content });
  });
  if (total > MAX_TOTAL_CHARS) return invalid('messages.size');
  const temperature = boundedNumber(source.temperature, 'temperature', 0, 2);
  const top_p = boundedNumber(source.top_p, 'top_p', 0, 1);
  const max_tokens = boundedNumber(source.max_tokens, 'max_tokens', 1, 8192, true);
  return Object.freeze({
    model: modelId(source.model),
    messages: Object.freeze(messages),
    ...(temperature === undefined ? {} : { temperature }),
    ...(top_p === undefined ? {} : { top_p }),
    ...(max_tokens === undefined ? {} : { max_tokens })
  });
}
function textFromContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.flatMap(part => {
    const item = object(part);
    return item && typeof item.text === 'string' ? [item.text] : [];
  }).join('');
}
function usageRecord(input: unknown, inputKey: string, outputKey: string): Record<string, number> | undefined {
  const usage = object(input);
  if (!usage) return undefined;
  const prompt = usage[inputKey];
  const completion = usage[outputKey];
  if (typeof prompt !== 'number' || !Number.isFinite(prompt) || prompt < 0 ||
      typeof completion !== 'number' || !Number.isFinite(completion) || completion < 0) return undefined;
  const promptTokens = Math.floor(prompt);
  const completionTokens = Math.floor(completion);
  return { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens };
}
function errorWithStatus(code: string, status?: number): Error {
  const error = new Error(code) as Error & { status?: number };
  if (status !== undefined) error.status = status;
  return error;
}
async function boundedJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.body) throw new Error('OPENCODE_INVALID_RESPONSE');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('OPENCODE_RESPONSE_TOO_LARGE');
      }
      body += decoder.decode(next.value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { throw new Error('OPENCODE_INVALID_RESPONSE'); }
  const result = object(parsed);
  if (!result) throw new Error('OPENCODE_INVALID_RESPONSE');
  return result;
}
function normalizeError(vendor: OpenCodeGatewayVendor, status: number): Error {
  const prefix = vendor === 'go' ? 'OPENCODE_GO' : 'OPENCODE_ZEN';
  if (status === 401 || status === 403) return errorWithStatus(prefix + '_AUTH_REJECTED', status);
  if (status === 402) return errorWithStatus(prefix + '_PAYMENT_REQUIRED', status);
  if (status === 429) return errorWithStatus(prefix + '_RATE_LIMITED', status);
  if (status >= 500) return errorWithStatus(prefix + '_UPSTREAM_UNAVAILABLE', status);
  return errorWithStatus(prefix + '_REQUEST_REJECTED', status);
}
function isRetryableCode(message: string): boolean {
  return /_UPSTREAM_UNAVAILABLE$|_TIMEOUT$|_UNAVAILABLE$|_RATE_LIMITED$/.test(message);
}
function routeFor(model: string, vendor: OpenCodeGatewayVendor): EndpointKind {
  // OpenCode catalog IDs may be vendor-qualified, e.g. "openai/gpt-…" or "google/gemini-…".
  const familyModel = model.split('/').at(-1) ?? model;
  if (/^gpt-/i.test(familyModel) || /^grok(?:-|$)/i.test(familyModel) || /^muse-/i.test(familyModel)) return 'responses';
  if (/^claude-/i.test(familyModel)) return 'messages';
  if (/^gemini-/i.test(familyModel)) return 'google';
  if (vendor === 'go' && /^minimax-m2\./i.test(familyModel)) return 'messages';
  if (/^qwen3\.(?:5|6)-plus(?:-free)?$/i.test(familyModel) || /^qwen3\.7-max$/i.test(familyModel)) return 'messages';
  return 'chat-completions';
}
function maxTokens(payload: ChatPayload): number { return payload.max_tokens ?? 2048; }
function openAiUsage(input: unknown): Record<string, number> | undefined {
  const usage = object(input);
  if (!usage) return undefined;
  const prompt = usage.prompt_tokens;
  const completion = usage.completion_tokens;
  if (typeof prompt !== 'number' || !Number.isFinite(prompt) || prompt < 0 ||
      typeof completion !== 'number' || !Number.isFinite(completion) || completion < 0) return undefined;
  return { prompt_tokens: Math.floor(prompt), completion_tokens: Math.floor(completion), total_tokens: Math.floor(Number(usage.total_tokens ?? prompt + completion)) };
}
function completionShape(model: string, content: string, finishReason: string, usage?: Record<string, number>, id?: unknown) {
  if (!content.trim()) throw new Error('OPENCODE_EMPTY_RESPONSE');
  return {
    id: typeof id === 'string' ? id.slice(0, 200) : 'opencode-' + randomUUID(),
    object: 'chat.completion',
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finishReason }],
    ...(usage ? { usage } : {})
  };
}
function responsesBody(payload: ChatPayload): Record<string, unknown> {
  const input = payload.messages.map(message => ({
    role: message.role,
    content: [{ type: message.role === 'assistant' ? 'output_text' : 'input_text', text: message.content }]
  }));
  return {
    model: payload.model,
    input,
    max_output_tokens: maxTokens(payload),
    stream: false,
    ...(payload.temperature === undefined ? {} : { temperature: payload.temperature }),
    ...(payload.top_p === undefined ? {} : { top_p: payload.top_p })
  };
}
function messagesBody(payload: ChatPayload): Record<string, unknown> {
  const system = payload.messages.filter(message => message.role === 'system').map(message => message.content).filter(Boolean).join('\n\n');
  let messages = payload.messages.filter(message => message.role !== 'system').map(message => ({
    role: message.role,
    content: [{ type: 'text', text: message.content }]
  }));
  if (!messages.length) messages = [{ role: 'user', content: [{ type: 'text', text: 'Continue the conversation.' }] }];
  return {
    model: payload.model,
    max_tokens: maxTokens(payload),
    messages,
    ...(system ? { system } : {}),
    ...(payload.temperature === undefined ? (payload.top_p === undefined ? {} : { top_p: payload.top_p }) : { temperature: payload.temperature })
  };
}
function googleBody(payload: ChatPayload): Record<string, unknown> {
  const system = payload.messages.filter(message => message.role === 'system').map(message => message.content).filter(Boolean).join('\n\n');
  let contents = payload.messages.filter(message => message.role !== 'system').map(message => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.content }]
  }));
  if (!contents.length) contents = [{ role: 'user', parts: [{ text: 'Continue the conversation.' }] }];
  return {
    contents,
    generationConfig: {
      maxOutputTokens: maxTokens(payload),
      ...(payload.temperature === undefined ? {} : { temperature: payload.temperature }),
      ...(payload.top_p === undefined ? {} : { topP: payload.top_p })
    },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {})
  };
}
function parseChatCompletion(data: Record<string, unknown>, model: string) {
  const choice = Array.isArray(data.choices) ? object(data.choices[0]) : null;
  const message = object(choice?.message);
  if (!message || message.role !== 'assistant' || (Array.isArray(message.tool_calls) && message.tool_calls.length)) {
    throw new Error('OPENCODE_INVALID_RESPONSE');
  }
  const content = textFromContent(message.content);
  const finish = typeof choice?.finish_reason === 'string' && choice.finish_reason === 'length' ? 'length' : 'stop';
  return completionShape(model, content, finish, openAiUsage(data.usage), data.id);
}
function parseResponses(data: Record<string, unknown>, model: string) {
  const output = Array.isArray(data.output) ? data.output : [];
  let content = typeof data.output_text === 'string' ? data.output_text : '';
  if (!content) for (const raw of output) {
    const item = object(raw);
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    content += item.content.flatMap(part => {
      const block = object(part);
      return block && block.type === 'output_text' && typeof block.text === 'string' ? [block.text] : [];
    }).join('');
  }
  const details = object(data.incomplete_details);
  const finish = data.status === 'incomplete' || details?.reason === 'max_output_tokens' ? 'length' : 'stop';
  return completionShape(model, content, finish, usageRecord(data.usage, 'input_tokens', 'output_tokens'), data.id);
}
function parseMessages(data: Record<string, unknown>, model: string) {
  const content = textFromContent(data.content);
  const finish = data.stop_reason === 'max_tokens' ? 'length' : 'stop';
  return completionShape(model, content, finish, usageRecord(data.usage, 'input_tokens', 'output_tokens'), data.id);
}
function parseGoogle(data: Record<string, unknown>, model: string) {
  const candidate = Array.isArray(data.candidates) ? object(data.candidates[0]) : null;
  const response = object(candidate?.content);
  const content = textFromContent(response?.parts);
  const finish = candidate?.finishReason === 'MAX_TOKENS' ? 'length' : 'stop';
  const metadata = object(data.usageMetadata);
  const usage = metadata
    ? usageRecord({ input_tokens: metadata.promptTokenCount, output_tokens: metadata.candidatesTokenCount }, 'input_tokens', 'output_tokens')
    : undefined;
  return completionShape(model, content, finish, usage, data.responseId);
}

export function createOpenCodeGatewayProvider({
  vendor,
  apiKey,
  fetchImpl = globalThis.fetch
}: {
  readonly vendor: OpenCodeGatewayVendor;
  readonly apiKey: unknown;
  readonly fetchImpl?: typeof fetch;
}) {
  if (vendor !== 'go' && vendor !== 'zen') throw new Error('INVALID_OPENCODE_PROVIDER:vendor');
  if (typeof fetchImpl !== 'function') throw new Error('INVALID_OPENCODE_PROVIDER:fetch');
  if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > 4096 || /[\u0000-\u001f\u007f]/.test(apiKey)) {
    throw new Error('INVALID_OPENCODE_PROVIDER:apiKey');
  }
  const key = apiKey.trim();
  const base = BASE_URLS[vendor];
  const sessionId = 'hafize-' + randomUUID();
  let cachedModels: readonly string[] | null = null;
  let cachedAt = 0;

  function headers(kind: EndpointKind): Record<string, string> {
    const shared = {
      Accept: 'application/json',
      'x-opencode-session': sessionId,
      'x-opencode-client': 'hafize',
      'x-opencode-request': randomUUID()
    };
    if (kind === 'messages') return { ...shared, 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' };
    if (kind === 'google') return { ...shared, 'Content-Type': 'application/json', 'x-goog-api-key': key };
    return { ...shared, 'Content-Type': 'application/json', Authorization: 'Bearer ' + key };
  }
  async function requestJson(url: string, kind: EndpointKind, body: Record<string, unknown> | undefined, signal: AbortSignal | undefined, operation: 'models' | 'chat'): Promise<Record<string, unknown>> {
    const timeout = AbortSignal.timeout(operation === 'models' ? 8_000 : 120_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: body ? 'POST' : 'GET',
        headers: headers(kind),
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: requestSignal,
        redirect: 'error',
        cache: 'no-store'
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      if (timeout.aborted) throw new Error((vendor === 'go' ? 'OPENCODE_GO' : 'OPENCODE_ZEN') + '_TIMEOUT');
      throw new Error((vendor === 'go' ? 'OPENCODE_GO' : 'OPENCODE_ZEN') + '_UNAVAILABLE');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw normalizeError(vendor, response.status);
    }
    return boundedJson(response);
  }
  function endpoint(kind: EndpointKind, model?: string): string {
    if (kind === 'google') {
      const googleBase = vendor === 'go' ? GO_GOOGLE_MODELS_URL : base + '/models';
      return googleBase.replace(/\/+$/, '') + '/' + (model ?? '') + ':generateContent';
    }
    const route = kind === 'messages' ? '/messages'
      : kind === 'responses' ? '/responses'
      : '/chat/completions';
    return base + route;
  }
  async function models(signal?: AbortSignal): Promise<readonly string[]> {
    if (cachedModels && Date.now() - cachedAt < CACHE_TTL_MS) return cachedModels;
    try {
      const data = await requestJson(base + '/models', 'chat-completions', undefined, signal, 'models');
      if (!Array.isArray(data.data)) throw new Error('OPENCODE_INVALID_MODEL_LIST');
      const ids = data.data.flatMap(raw => {
        const id = object(raw)?.id;
        if (typeof id !== 'string' || !MODEL_ID.test(id) || id.split('/').some(part => !part || part === '.' || part === '..')) return [];
        if (vendor === 'zen' && (id.toLowerCase() === 'big-pickle' || id.toLowerCase().endsWith('-free'))) return [];
        return [id];
      });
      cachedModels = Object.freeze([...new Set(ids)].slice(0, 200));
      cachedAt = Date.now();
      return cachedModels;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (cachedModels && Date.now() - cachedAt < STALE_CACHE_TTL_MS && isRetryableCode(error instanceof Error ? error.message : '')) return cachedModels;
      throw error;
    }
  }
  async function complete(value: unknown, signal?: AbortSignal) {
    const payload = normalizePayload(value);
    const kind = routeFor(payload.model, vendor);
    const body = kind === 'responses' ? responsesBody(payload)
      : kind === 'messages' ? messagesBody(payload)
      : kind === 'google' ? googleBody(payload)
      : { ...payload, stream: false };
    const data = await requestJson(endpoint(kind, payload.model), kind, body, signal, 'chat');
    const result = kind === 'responses' ? parseResponses(data, payload.model)
      : kind === 'messages' ? parseMessages(data, payload.model)
      : kind === 'google' ? parseGoogle(data, payload.model)
      : parseChatCompletion(data, payload.model);
    return result;
  }
  return Object.freeze({
    vendor,
    baseUrl: base,
    models,
    complete
  });
}

export const OPENCODE_GATEWAY_LIMITS = Object.freeze({
  maxResponseBytes: MAX_RESPONSE_BYTES,
  maxMessages: MAX_MESSAGES,
  maxMessageChars: MAX_MESSAGE_CHARS,
  maxTotalChars: MAX_TOTAL_CHARS,
  modelCacheTtlMs: CACHE_TTL_MS
});
