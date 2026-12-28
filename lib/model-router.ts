import {GLM_FLASH,KIMI_K31_PRO,MINIMAX_M31_FLASH,MISTRAL_LARGE_4,NEMOTRON_BOLT_E4B,NEMOTRON_LIGHTNING,NEMOTRON_ULTRA,STEP_5_PREVIEW} from './model-ids.ts';
import type {RuntimeAttempt} from './model-runtime-evidence.ts';
import {isInklingModel,modelLabChatPayload} from './model-lab-provider-profile.ts';
import {waitForFirstVoiceText} from './voice-first-text.ts';
import {isLocallyDeferredNvidiaResponse} from './nvidia-request-governor.ts';
import {isAgentCallBudgetExceeded} from './agent-call-budget.ts';
// Which model answers. Requests start at the top of the chain and fall one step whenever a model is
// out of quota, rate limited, unavailable, failing or too slow to start. A model that failed sits
// out for a while and is then tried first again, so the top model is always used when it works.
// Cloud capacity-first baseline; measured expert preferences and HAFIZE_MODEL_CHAIN may override.

export const DEFAULT_MODEL_CHAIN = Object.freeze([
  // NVIDIA's flagship leads: in practice it emits tool calls far more
  // reliably for multi-step agentic work. Mistral Large 4 has a published
  // deprecation notice (2026-12-14 snapshot); explicit operator overrides remain.
  // Kimi remains out (preview-only quota). New Inkling models need lab evidence.
  NEMOTRON_ULTRA,
  GLM_FLASH,
  NEMOTRON_LIGHTNING,
  NEMOTRON_BOLT_E4B,
  STEP_5_PREVIEW,
  MINIMAX_M31_FLASH
]);

const MINUTE = 60_000;
const COOLDOWN_MS = Object.freeze({ quota: 60 * MINUTE, rate: MINUTE, missing: 360 * MINUTE, failing: MINUTE / 2, slow: MINUTE / 2, degraded: 2 * MINUTE });
// Streaming replies start at once, so silence means trouble. A non-streaming reply arrives whole.
const FIRST_RESPONSE_MS = Object.freeze({ stream: 25_000, whole: 90_000 });
const MAX_RETRY_AFTER_MS = 60 * MINUTE;
// NVIDIA's API key is shared by every model in this router; a rejected key rests provider-wide.
export const NVIDIA_AUTH_COOLDOWN_MS = 6 * 60 * 60_000;
// These have one job a general model cannot do. Vision requests also carry images.
const SINGLE_PURPOSE = /safety|guard|(?:^|[-/])vl(?:[-/]|$)|vision|embed|rerank|transcrib|parakeet|whisper|(?:^|[-/])tts(?:[-/]|$)|(?:^|[-/])ocr(?:[-/]|$)/i;

export type FailureReason = keyof typeof COOLDOWN_MS;

/** Why a response means "try the next model", or null when it does not. 401 is the key, not the model. */
export function failureReason(status: number): FailureReason | null {
  if (status === 402 || status === 403) return 'quota';
  if (status === 429) return 'rate';
  if (status === 404 || status === 410) return 'missing';
  if (status === 408 || status >= 500) return 'failing';
  return null;
}

export function parseModelChain(value: unknown): readonly string[] {
  const listed = String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  return listed.length ? [...new Set(listed)] : DEFAULT_MODEL_CHAIN;
}

function carriesImages(payload: Record<string, unknown>): boolean {
  const messages = Array.isArray(payload.messages) ? payload.messages as { content?: unknown }[] : [];
  return messages.some((message) => Array.isArray(message.content) && message.content.some((part) => ['image_url','input_audio','audio_url','video_url','input_video','input_image','file'].includes(String((part as { type?: unknown })?.type))));
}


type CompatibilityFailure = 'context_limit' | 'tool_unsupported' | 'stream_usage_unsupported' | 'function_degraded' | 'unclassified';
const MAX_COMPATIBILITY_RETRIES = 2;
const DIAGNOSTIC_LIMIT = 8192;

/** Cross-provider retry is safe for an independent provider credential; HTTP 400 only
 * qualifies when NVIDIA explicitly identifies a degraded hosted function. */
export function shouldTryAlternateProvider(status:number, compatibility:CompatibilityFailure='unclassified'):boolean{
  return status===0||[401,402,403,404,408,410,429].includes(status)||status>=500||compatibility==='function_degraded';
}

/** Read only a bounded diagnostic from a clone; the original error remains available.
 * Never log provider text, messages, arguments, or credentials. */
export async function compatibilityFailure(response: Response): Promise<CompatibilityFailure> {
  if (response.status !== 400 || !response.body) return 'unclassified';
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    reader = response.clone().body?.getReader();
    if (!reader) return 'unclassified';
    const current = reader;
    const read = async () => {
      let count = 0;
      const decoder = new TextDecoder();
      let raw = '';
      while (count <= DIAGNOSTIC_LIMIT) {
        const part = await current.read();
        if (part.done) return raw + decoder.decode();
        count += part.value.byteLength;
        if (count > DIAGNOSTIC_LIMIT) return '';
        raw += decoder.decode(part.value, { stream: true });
      }
      return '';
    };
    const raw = await Promise.race([read(), new Promise<string>(resolve => {
      timer = setTimeout(() => resolve(''), 1500);
    })]);
    const envelope = JSON.parse(raw);
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return 'unclassified';
    // NVIDIA NVCF problem-details responses use top-level type/title/status/detail,
    // not the OpenAI-style { error: { ... } } envelope. Accept both formats.
    const error = envelope.error && typeof envelope.error === 'object' && !Array.isArray(envelope.error)
      ? envelope.error
      : envelope;
    const codeValue = typeof error.code === 'string' ? error.code
      : typeof error.type === 'string' ? error.type
      : typeof envelope.code === 'string' ? envelope.code : '';
    const code = codeValue.toLowerCase();
    const param = typeof error.param === 'string' ? error.param.toLowerCase() : '';
    const diagnostic = [error.message, error.detail, envelope.detail, envelope.title]
      .filter((value): value is string => typeof value === 'string')
      .join(' ')
      .slice(0, DIAGNOSTIC_LIMIT);
    // A DEGRADED NVCF function is a model-specific infrastructure outage even though
    // NVIDIA currently reports it as HTTP 400. Match only this explicit provider state;
    // never convert arbitrary malformed requests or policy errors into fallback attempts.
    const lowerDiagnostic = diagnostic.toLowerCase();
    if (['function_degraded', 'nvcf_function_degraded', 'degraded_function'].includes(code) ||
        (lowerDiagnostic.includes('degraded') && lowerDiagnostic.includes('function') &&
          lowerDiagnostic.includes('cannot be invoked'))) {
      return 'function_degraded';
    }
    // Explicit request-compatibility codes only. Unknown, malformed, auth, policy
    // and content-filter errors remain terminal.
    if (['context_length_exceeded', 'max_context_length_exceeded'].includes(code)) return 'context_limit';
    if (['tool_use_not_supported', 'tools_not_supported', 'unsupported_tool_calling'].includes(code)) return 'tool_unsupported';
    if (['unsupported_parameter', 'unknown_parameter', 'unsupported_value'].includes(code)) {
      if (param === 'stream_options' || param === 'stream_options.include_usage') return 'stream_usage_unsupported';
      if (param === 'tools' || param === 'tool_choice') return 'tool_unsupported';
    }
    return 'unclassified';
  } catch {
    return 'unclassified';
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    // A clone is a tee: waiting for cancellation before the original has
    // been consumed can deadlock. Start cancellation without awaiting it.
    if (reader) void reader.cancel().catch(() => {});
  }
}


// Mistral Large 4's published template rejects system messages immediately
// after assistant/tool messages. Keep system authority and relative order,
// but place them at the beginning of the provider-only copy. Never change
// tool call IDs, tool results, arguments or the canonical conversation.
export function normalizeMistralAgentMessages(payload:Record<string,unknown>,model:string):Record<string,unknown>{
  if(model!==MISTRAL_LARGE_4||!Array.isArray(payload.messages))return payload;
  const rows=payload.messages as Record<string,unknown>[];
  if(rows.some(r=>!r||typeof r!=='object'||!['system','user','assistant','tool'].includes(String(r.role))))return payload;
  const misplaced=rows.some((r,i)=>r.role==='system'&&i>0&&['assistant','tool'].includes(String(rows[i-1]?.role)));
  if(!misplaced||!rows.some(r=>r.role==='user')||rows.some(r=>r.role==='system'&&typeof r.content!=='string'))return payload;
  return {...payload,messages:[...rows.filter(r=>r.role==='system'),...rows.filter(r=>r.role!=='system')]};
}

// A failed synthetic tool-history probe is request-lane evidence, not a
// global model outage. Prefer existing configured alternatives temporarily.
export function preferHealthyAgentModels(payload:Record<string,unknown>,ranked:readonly string[],configured:readonly string[],pauseUntil:number,now=Date.now()):string[]{
 const slow=MISTRAL_LARGE_4;
 if(now>=pauseUntil||!Array.isArray(payload.tools)||!payload.tools.length||!Array.isArray(payload.messages)||!payload.messages.some(m=>m?.role==='tool'))return [...ranked];
 const alternatives=configured.filter(m=>m!==slow&&!SINGLE_PURPOSE.test(m));
 // Prefer the configured lightweight models over another large, slow model.
 const fast=alternatives.filter(m=>/lightning|bolt|flash/i.test(m));
 return [...new Set([...fast,...ranked.filter(m=>m!==slow),...alternatives,slow].filter(m=>configured.includes(m)||ranked.includes(m)))];
}
type Send = (body: string, signal: AbortSignal) => Promise<Response>;

interface ModelState { cooldownUntil: number; lastFailure: FailureReason | null; lastFailureAt: number; lastSuccessAt: number }

export function createModelRouter({ chain = DEFAULT_MODEL_CHAIN, keepFirst = [], honorRequested = () => false, preferredModels = () => [], extraCandidates = [], observeAttempt = () => {}, preferVoice = ids => [...ids], now = Date.now, log = (line: string) => console.log(line) }: {
  /** A model the person picked that the router may try first though it is outside the chain (finding 15). */
  honorRequested?: (model: string) => boolean;
 readonly chain?: readonly string[]; readonly keepFirst?: readonly string[]; readonly preferredModels?: (payload: Record<string, unknown>, candidates: readonly string[], expertId?: string) => readonly string[]; readonly extraCandidates?: readonly string[]; readonly observeAttempt?: (event:RuntimeAttempt)=>void; readonly preferVoice?: (ids:readonly string[])=>readonly string[]; readonly now?: () => number; readonly log?: (line: string) => void } = {}) {
  const states = new Map<string, ModelState>();
  // Bind response identity to the actual routed model, not the most recent concurrent request.
  const responseModels = new WeakMap<Response,string>();
  let current = chain[0] ?? '';
  let providerAuthCooldownUntil = 0;
  let providerAuthLastRejectedAt = 0;

  const state = (model: string): ModelState => {
    let found = states.get(model);
    if (!found) { found = { cooldownUntil: 0, lastFailure: null, lastFailureAt: 0, lastSuccessAt: 0 }; states.set(model, found); }
    return found;
  };
  const ready = (model: string) => state(model).cooldownUntil <= now();
  const observe=(event:RuntimeAttempt)=>{try{observeAttempt(event);}catch{/* telemetry must not break chat */}};

  function penalize(model: string, reason: FailureReason, retryAfterMs = 0): void {
    const entry = state(model);
    entry.cooldownUntil = now() + (retryAfterMs > 0 ? Math.min(retryAfterMs, MAX_RETRY_AFTER_MS) : COOLDOWN_MS[reason]);
    entry.lastFailure = reason;
    entry.lastFailureAt = now();
  }

  /**
   * Attempts in order. A model named in keepFirst (an internal fast job) goes first. A model the
   * person picked goes first too when the router knows it (a chain or lab candidate, or one that
   * honorRequested vouches for, such as a live catalog entry), unless an expert asked: experts keep
   * their measured order. Anything else starts at the top. A picked model that is cooling down or
   * fails falls through to the usual order, so a pick never costs the answer (audit finding 15).
   * When everything is cooling down the list still runs, soonest recovery first: a stale cooldown
   * must never be the reason a question goes unanswered. In that state send() stops after two
   * failed models, because the whole provider is most likely down and each further try only spends
   * free quota (an outage used to cost one call per chain model for every message).
   */
  const safeHonor = (model: string) => { try { return model.length > 0 && model.length <= 200 && honorRequested(model) === true; } catch { return false; } };
  function attemptsFor(requested: string, payload: Record<string, unknown>, expertId?: string): string[] {
    const candidates = [...new Set([...chain, ...extraCandidates])];
    const measured = preferredModels(payload, candidates, expertId).filter(model => candidates.includes(model));
    const picked = !expertId && requested !== chain[0] && !keepFirst.includes(requested) && !SINGLE_PURPOSE.test(requested) && (candidates.includes(requested) || safeHonor(requested));
    const ordered = keepFirst.includes(requested) && (!expertId || !measured.length) ? [requested, ...chain.filter((model) => model !== requested)]
      : picked ? [...new Set([requested, ...measured, ...chain])] : [...new Set([...measured, ...chain])];
    const available = ordered.filter(ready);
    if (available.length) return available;
    return ordered.map((model, index) => ({ model, index, until: state(model).cooldownUntil }))
      .sort((a, b) => a.until - b.until || a.index - b.index).map(row => row.model);
  }
  const OUTAGE_PROBES = 2;

  const shouldRoute = (payload: Record<string, unknown>) => typeof payload.model === 'string' && !SINGLE_PURPOSE.test(payload.model) && !carriesImages(payload) && chain.length > 0;

  function bodyFor(payload: Record<string, unknown>, model: string): string {
    const normalized=normalizeMistralAgentMessages(payload,model);
    const next: Record<string, unknown> = { ...normalized, model };
    if(normalized!==payload)log(`hafize.model ${JSON.stringify({model,action:'normalize_system_order'})}`);
    // Reasoning models think before the first word; a chat reply wants the word. Others reject the field.
    if (/lightning/i.test(model)) next.chat_template_kwargs = { enable_thinking: false };
    else delete next.chat_template_kwargs;
    if(isInklingModel(model)&&next.reasoning_effort===undefined)next.reasoning_effort='low';
    // Kimi's hosted contract differs from the generic OpenAI-compatible body: reuse the exact
    // tested profile so production streaming/tool requests do not send unsupported knobs.
    return JSON.stringify(model===KIMI_K31_PRO?modelLabChatPayload(next):next);
  }

  /** Sends one chat request down the chain. The last response is returned unread, whatever it was. */
  /**
   * light: a plain chat line with no tools (request-understanding mode "fast"). Quick models are tried
   * before the large reasoning models, with the same timeouts and the whole chain behind them, so a
   * greeting does not wait on (or spend) the flagship. A model the person picked still goes first.
   */
  async function send(rawBody: string, deliver: Send, signal?: AbortSignal | null, expertId?: string, voiceFast=false, light=false, fastOnly=false): Promise<Response> {
    signal?.throwIfAborted();
    if (providerAuthCooldownUntil > now()) {
      const retryInSeconds = Math.ceil((providerAuthCooldownUntil - now()) / 1000);
      log(`hafize.model ${JSON.stringify({ provider: 'nvidia', action: 'provider_auth_cooldown', retryInSeconds })}`);
      return new Response(JSON.stringify({ error: { code: 'PROVIDER_AUTH_COOLDOWN' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': String(retryInSeconds) }
      });
    }
    const payload = JSON.parse(rawBody) as Record<string, unknown>;
    const allAttempts = attemptsFor(String(payload.model), payload, expertId);
    // Every candidate failed moments ago: probe a couple, not the whole chain.
    const outage = allAttempts.length > 0 && allAttempts.every(model => !ready(model));
    let outageFailures = 0;
    const outageStop = () => outage && ++outageFailures >= OUTAGE_PROBES;
    const streaming = payload.stream === true;
    const voice = voiceFast && streaming;
    // Prefer configured quick candidates over the large general reasoning models, without inventing model IDs.
    const fast = allAttempts.filter(id=>/lightning|bolt|flash/i.test(id));
    if (!fast.length && allAttempts.includes(String(payload.model))) fast.push(String(payload.model));
    let learned=fast; if(voice){try{const ranked=preferVoice(fast);if(ranked.length===fast.length&&new Set(ranked).size===fast.length&&ranked.every(id=>fast.includes(id)))learned=[...ranked];}catch{/* default order */}}
    const requested = String(payload.model);
    const personPicked = !expertId && allAttempts[0] === requested && requested !== chain[0] && !keepFirst.includes(requested);
    const quick = allAttempts.filter(id=>/lightning|bolt|flash/i.test(id));
    const toolless = !Array.isArray(payload.tools) || payload.tools.length === 0;
    const lightOrder = light && !voice && toolless
      ? (personPicked ? [requested, ...quick.filter(id=>id!==requested), ...allAttempts.filter(id=>id!==requested&&!quick.includes(id))] : [...quick, ...allAttempts.filter(id=>!quick.includes(id))])
      : null;
    // The direct simple-chat lane may request one known fast model only. A failed/slow
    // attempt is handed to the caller's separate lightweight fallback, not to a reasoning model.
    const fastOnlyOrder = light && fastOnly && !voice && toolless ? [requested] : null;
    const attempts = voice ? learned.slice(0,2) : fastOnlyOrder ?? lightOrder ?? allAttempts;
    const lane=voice?{lane:'voice' as const}:lightOrder?{lane:'light' as const}:{};
    let lastError: unknown = null;
    let compatibilityRetries = 0;
    let omitStreamUsage = false;
    let rateLimited: { readonly model: string; readonly previous: ModelState | null } | null = null;
    for (const [index, model] of attempts.entries()) {
      const isLast = index === attempts.length - 1;
      const attempt = new AbortController();
      signal?.throwIfAborted();
      const requestSignal = signal ? AbortSignal.any([signal, attempt.signal]) : attempt.signal;
      let timedOut = false;
      const started=now();
      // The last model also has a finite time to response headers. Once headers arrive,
      // streaming remains cancellable by the caller and is not subject to this timer.
      const timer = setTimeout(() => { timedOut = true; attempt.abort(); }, voice ? 4_000 : fastOnlyOrder ? 8_000 : streaming ? FIRST_RESPONSE_MS.stream : FIRST_RESPONSE_MS.whole);
      try {
        const requestBody = () => {
          if (!omitStreamUsage) return bodyFor(payload, model);
          const compatible = { ...payload };
          delete compatible.stream_options;
          return bodyFor(compatible, model);
        };
        let response = await deliver(requestBody(), requestSignal);
        let compatibility: CompatibilityFailure = 'unclassified';
        if (response.status === 400) {
          compatibility = await compatibilityFailure(response);
          signal?.throwIfAborted();
          if (!voice && streaming && !omitStreamUsage && payload.stream_options !== undefined &&
              compatibility === 'stream_usage_unsupported' && compatibilityRetries < MAX_COMPATIBILITY_RETRIES) {
            compatibilityRetries++;
            omitStreamUsage = true;
            log(`hafize.model ${JSON.stringify({ model, status: 400, compatibility, action: 'omit_optional_usage' })}`);
            await response.body?.cancel().catch(() => {});
            response = await deliver(requestBody(), requestSignal);
            compatibility = response.status === 400 ? await compatibilityFailure(response) : 'unclassified';
            signal?.throwIfAborted();
          }
        }
        if(voice && response.ok)response=await waitForFirstVoiceText(response,requestSignal);
        if (timer) clearTimeout(timer);
        responseModels.set(response,model);
        if (response.ok) {
          observe({model,outcome:'headers_ok',latencyMs:Math.max(0,now()-started),...lane});
          const entry = state(model);
          entry.cooldownUntil = 0;
          entry.lastFailure = null;
          entry.lastSuccessAt = now();
          if (model !== current) log(`hafize.model ${JSON.stringify({ from: current, to: model })}`);
          current = model;
          return response;
        }
        if (response.status === 401) {
          // All NVIDIA model IDs use the same provider credential: do not probe another model.
          // Keep this response intact so the outer router can continue to independent free providers.
          providerAuthCooldownUntil = now() + NVIDIA_AUTH_COOLDOWN_MS;
          providerAuthLastRejectedAt = now();
          observe({ model, outcome: 'provider_failure', latencyMs: Math.max(0, now() - started), ...lane });
          log(`hafize.model ${JSON.stringify({ provider: 'nvidia', model, status: 401, action: 'provider_key_rejected', cooldownMs: NVIDIA_AUTH_COOLDOWN_MS })}`);
          return response;
        }
        if (response.status === 400 && compatibility === 'function_degraded') {
          const canSwitch = !isLast && Array.isArray(payload.messages) && payload.messages.length > 0;
          observe({model,outcome:'provider_failure',latencyMs:Math.max(0,now()-started),...lane});
          // This is an upstream function outage, not a bad user request. Quarantine only
          // this model, retain the original conversation/tool payload, and try the next
          // already-configured candidate. The chain itself bounds the number of attempts.
          penalize(model, 'degraded');
          log(`hafize.model ${JSON.stringify({ model, status: 400, compatibility, action: canSwitch ? 'try_next_model' : 'stop' })}`);
          if (!canSwitch) return response;
          if (outageStop()) {
            log(`hafize.model ${JSON.stringify({ model, status: 400, compatibility, action: 'degraded_chain_probe_stop' })}`);
            return response;
          }
          await response.body?.cancel().catch(() => {});
          continue;
        }
        if (response.status === 400) {
          const canSwitch = !voice && !isLast && compatibilityRetries < MAX_COMPATIBILITY_RETRIES &&
            Array.isArray(payload.messages) && payload.messages.length > 0 &&
            (compatibility === 'context_limit' ||
              (compatibility === 'tool_unsupported' && Array.isArray(payload.tools) && payload.tools.length > 0));
          log(`hafize.model ${JSON.stringify({ model, status: 400, compatibility, action: canSwitch ? 'try_compatible_model' : 'stop' })}`);
          if (!canSwitch) return response;
          compatibilityRetries++;
          // Request-dependent rejection is not a global model outage.
          // Preserve the entire conversation, tool schemas and tool results.
          await response.body?.cancel().catch(() => {});
          continue;
        }
        // Hafize's own background pacing said "not now": no provider was asked, no model failed.
        if (isLocallyDeferredNvidiaResponse(response)) return response;
        const reason = failureReason(response.status);
        // A rejected key or an unclassified malformed request is terminal.
        if (!reason) return response;
        observe({model,outcome:'provider_failure',latencyMs:Math.max(0,now()-started),...lane});
        const wait = response.headers.get('retry-after')?.trim() ?? '';
        const retryAfter = /^\d+$/.test(wait) ? Number(wait) * 1000 : Date.parse(wait) - now();
        if (reason === 'rate') {
          // NVIDIA's request limit belongs to the key, not the model. One more model is tried in
          // case it was a single model's capacity; a second 429 means the key is limited, so the
          // walk stops instead of burning (and cooling down) the whole chain.
          if (rateLimited) {
            if (rateLimited.previous) states.set(rateLimited.model, rateLimited.previous); else states.delete(rateLimited.model);
            log(`hafize.model ${JSON.stringify({ model, status: 429, action: 'key_rate_limited_stop' })}`);
            return response;
          }
          const previous = states.get(model);
          rateLimited = { model, previous: previous ? { ...previous } : null };
        }
        penalize(model, reason, Number.isFinite(retryAfter) ? retryAfter : 0);
        if (isLast) return response;
        if (outageStop()) { log(`hafize.model ${JSON.stringify({ model, status: response.status, action: 'chain_outage_stop' })}`); return response; }
        log(`hafize.model ${JSON.stringify({ skipped: model, reason, status: response.status })}`);
        await response.body?.cancel().catch(() => {});
      } catch (error) {
        if (timer) clearTimeout(timer);
        // The user stopped it: nothing is wrong with the model.
        if (signal?.aborted || isAgentCallBudgetExceeded(error)) throw error;
        lastError = error;
        const reason: FailureReason = timedOut ? 'slow' : 'failing';
        observe({model,outcome:timedOut?'slow':'provider_failure',latencyMs:Math.max(0,now()-started),...lane});
        penalize(model, reason);
        if (isLast) throw error;
        if (outageStop()) { log(`hafize.model ${JSON.stringify({ model, reason, action: 'chain_outage_stop' })}`); throw error; }
        log(`hafize.model ${JSON.stringify({ skipped: model, reason })}`);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('MODEL_CHAIN_EMPTY');
  }

  /** A stream broke after it began: the model that answered sits out and the round can be retried. */
  const penalizeCurrent = (reason: FailureReason = 'failing') => { if (current) penalize(current, reason); };
  const modelFor = (response: Response) => responseModels.get(response) ?? null;
  const penalizeModel = (model: string | null, reason: FailureReason = 'failing') => { if (model && (chain.includes(model) || extraCandidates.includes(model))) {penalize(model,reason);observe({model,outcome:'stream_failure',latencyMs:0});} };

  const status = () => ({
    top: chain[0] ?? '',
    providerAuthentication: {
      coolingDown: providerAuthCooldownUntil > now(),
      retryInSeconds: Math.max(0, Math.ceil((providerAuthCooldownUntil - now()) / 1000)),
      lastRejectedAt: providerAuthLastRejectedAt ? new Date(providerAuthLastRejectedAt).toISOString() : null
    },
    current,
    extraCandidates: extraCandidates.filter(model => !chain.includes(model)).map(model => ({model,ready:ready(model),lastFailure:state(model).lastFailure,retryInSeconds:ready(model)?0:Math.ceil((state(model).cooldownUntil-now())/1000)})),
    chain: chain.map((model) => {
      const entry = state(model);
      return { model, ready: ready(model), lastFailure: entry.lastFailure, retryInSeconds: ready(model) ? 0 : Math.ceil((entry.cooldownUntil - now()) / 1000), lastSuccessAt: entry.lastSuccessAt ? new Date(entry.lastSuccessAt).toISOString() : null };
    })
  });

  return Object.freeze({ send, shouldRoute, penalizeCurrent, modelFor, penalizeModel, status, top: () => chain[0] ?? '' });
}
