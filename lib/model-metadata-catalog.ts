/**
 * Read-only model capability metadata from models.dev.
 *
 * This catalog is advisory only: it never decides whether a provider is free,
 * never authorizes a model, never changes a provider route, and never sends a
 * prompt or credential to the metadata service.
 */
export const MODEL_METADATA_SOURCE = 'https://models.dev/api.json';
export const MODEL_METADATA_TTL_MS = 24 * 60 * 60_000;
export const MODEL_METADATA_RETRY_MS = 5 * 60_000;
export const MODEL_METADATA_TIMEOUT_MS = 8_000;
export const MODEL_METADATA_MAX_BYTES = 12 * 1024 * 1024;
export const MODEL_METADATA_MAX_MODELS = 50_000;

export type ModelMetadataLifecycle = 'current' | 'alpha' | 'beta' | 'deprecated';

export interface ModelMetadata {
  readonly id: string;
  readonly contextWindow?: number;
  readonly maxOutput?: number;
  readonly inputLimit?: number;
  readonly inputModalities?: readonly string[];
  readonly outputModalities?: readonly string[];
  readonly reasoning?: boolean;
  readonly reasoningEfforts?: readonly string[];
  readonly toolCall?: boolean;
  readonly structuredOutput?: boolean;
  readonly lifecycle: ModelMetadataLifecycle;
}

export interface ModelMetadataCatalogStatus {
  readonly source: typeof MODEL_METADATA_SOURCE;
  readonly state: 'fresh' | 'stale' | 'unavailable';
  readonly modelCount: number;
  readonly providerCount: number;
  readonly ageMs: number | null;
  readonly ageDays: number | null;
  readonly lastSuccessfulAt: string | null;
  readonly lastError: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function safePositiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 10_000_000
    ? value
    : undefined;
}

function decodeList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  // Models.dev v1 can publish broad modalities ("image") or exact MIME types
  // ("image/jpeg", "application/pdf") and wildcards ("audio/*").
  const values = [...new Set(value.filter((item): item is string =>
    typeof item === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,31}(?:\/(?:[a-zA-Z0-9][a-zA-Z0-9._+-]{0,31}|\*))?$/.test(item)
  ).map(item => item.toLowerCase()))].slice(0, 16);
  return values.length ? values : undefined;
}

function decodeEfforts(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values: string[] = [];
  for (const item of value) {
    const option = record(item);
    if (option?.type !== 'effort' || !Array.isArray(option.values)) continue;
    for (const effort of option.values) {
      if (typeof effort === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(effort) && !values.includes(effort)) {
        values.push(effort);
      }
    }
  }
  return values.length ? values.slice(0, 12) : undefined;
}

function decodeLifecycle(raw: Record<string, unknown>): ModelMetadataLifecycle {
  if (raw.deprecated === true || raw.deprecated_at != null || raw.retirement_date != null) return 'deprecated';
  const status = String(raw.status ?? raw.lifecycle ?? '').toLowerCase();
  if (status === 'deprecated' || status === 'retired' || status === 'disabled') return 'deprecated';
  if (status === 'alpha') return 'alpha';
  if (status === 'beta') return 'beta';
  return 'current';
}

function decodeModel(id: string, raw: Record<string, unknown>): ModelMetadata {
  const limit = record(raw.limit) ?? {};
  const modalities = record(raw.modalities) ?? {};
  const metadata: ModelMetadata = {
    id,
    lifecycle: decodeLifecycle(raw),
    ...(safePositiveInt(limit.context) !== undefined ? { contextWindow: safePositiveInt(limit.context) } : {}),
    ...(safePositiveInt(limit.output) !== undefined ? { maxOutput: safePositiveInt(limit.output) } : {}),
    ...(safePositiveInt(limit.input) !== undefined ? { inputLimit: safePositiveInt(limit.input) } : {}),
    ...(decodeList(modalities.input) ? { inputModalities: decodeList(modalities.input) } : {}),
    ...(decodeList(modalities.output) ? { outputModalities: decodeList(modalities.output) } : {}),
    ...(typeof raw.reasoning === 'boolean' ? { reasoning: raw.reasoning } : {}),
    ...(decodeEfforts(raw.reasoning_options) ? { reasoningEfforts: decodeEfforts(raw.reasoning_options) } : {}),
    ...(typeof raw.tool_call === 'boolean' ? { toolCall: raw.tool_call } : {}),
    ...(typeof raw.structured_output === 'boolean' ? { structuredOutput: raw.structured_output } : {})
  };
  return Object.freeze(metadata);
}

/** Decode provider-scoped IDs without guessing across unrelated providers. */
export function decodeModelsDevMetadata(data: unknown): { models: Map<string, ModelMetadata>; providerCount: number } {
  const providers = record(data);
  if (!providers) throw new Error('MODEL_METADATA_INVALID_ROOT');

  const models = new Map<string, ModelMetadata>();
  let providerCount = 0;
  const providerEntries = Object.entries(providers).slice(0, 2_000);
  for (const [providerKey, rawProvider] of providerEntries) {
    const provider = record(rawProvider);
    const rawModels = record(provider?.models);
    if (!provider || !rawModels) continue;
    providerCount++;
    const providerId = typeof provider.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(provider.id)
      ? provider.id
      : providerKey;
    for (const [modelKey, rawModel] of Object.entries(rawModels)) {
      if (models.size >= MODEL_METADATA_MAX_MODELS) break;
      const raw = record(rawModel);
      if (!raw || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,199}$/.test(modelKey)) continue;
      const rawId = typeof raw.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,199}$/.test(raw.id)
        ? raw.id
        : modelKey;
      const metadata = decodeModel(rawId, raw);
      // Prefer the provider-scoped serving id; retain raw/canonical ids only as exact aliases.
      const aliases = [
        `${providerKey}/${modelKey}`,
        `${providerId}/${modelKey}`,
        rawId,
        ...(!rawId.includes('/') ? [`${providerKey}/${rawId}`, `${providerId}/${rawId}`] : [])
      ];
      for (const alias of aliases) {
        const key = alias.toLowerCase();
        if (!models.has(key)) models.set(key, metadata);
      }
    }
  }
  if (!models.size) throw new Error('MODEL_METADATA_EMPTY');
  return { models, providerCount };
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error('MODEL_METADATA_TOO_LARGE');
  if (!response.body) {
    const raw = await response.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) throw new Error('MODEL_METADATA_TOO_LARGE');
    return raw;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('MODEL_METADATA_TOO_LARGE');
      }
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

function errorCode(error: unknown): string {
  if (error instanceof Error && error.message.startsWith('MODEL_METADATA_')) return error.message.slice(0, 80);
  if (error && typeof error === 'object' && 'name' in error && String((error as {name:unknown}).name) === 'TimeoutError') return 'MODEL_METADATA_TIMEOUT';
  return 'MODEL_METADATA_NETWORK';
}

export function createModelMetadataCatalog({
  fetchImpl = globalThis.fetch,
  now = Date.now,
  ttlMs = MODEL_METADATA_TTL_MS,
  retryMs = MODEL_METADATA_RETRY_MS,
  timeoutMs = MODEL_METADATA_TIMEOUT_MS,
  maxBytes = MODEL_METADATA_MAX_BYTES
}: {
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly ttlMs?: number;
  readonly retryMs?: number;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
} = {}) {
  let models = new Map<string, ModelMetadata>();
  let providerCount = 0;
  let fetchedAt = 0;
  let lastAttemptAt = -Infinity;
  let lastError: string | null = null;
  let inFlight: Promise<ModelMetadataCatalogStatus> | null = null;

  const status = (): ModelMetadataCatalogStatus => {
    const ageMs = fetchedAt > 0 ? Math.max(0, now() - fetchedAt) : null;
    const fresh = ageMs !== null && ageMs < ttlMs;
    return Object.freeze({
      source: MODEL_METADATA_SOURCE,
      state: fresh ? 'fresh' : models.size ? 'stale' : 'unavailable',
      modelCount: new Set(models.values()).size,
      providerCount,
      ageMs,
      ageDays: ageMs === null ? null : Math.floor(ageMs / 86_400_000),
      lastSuccessfulAt: fetchedAt ? new Date(fetchedAt).toISOString() : null,
      lastError
    });
  };

  function get(modelId: string): ModelMetadata | undefined {
    if (typeof modelId !== 'string' || modelId.length > 220) return undefined;
    return models.get(modelId.toLowerCase());
  }

  async function refresh(signal?: AbortSignal): Promise<ModelMetadataCatalogStatus> {
    signal?.throwIfAborted();
    if (fetchedAt && now() - fetchedAt >= 0 && now() - fetchedAt < ttlMs) return status();
    if (inFlight) return inFlight;
    if (lastAttemptAt > 0 && now() - lastAttemptAt >= 0 && now() - lastAttemptAt < retryMs) return status();

    lastAttemptAt = now();
    inFlight = (async () => {
      const timeout = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const response = await fetchImpl(MODEL_METADATA_SOURCE, {
          method: 'GET',
          redirect: 'error',
          cache: 'no-store',
          signal: combined,
          headers: { Accept: 'application/json' }
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new Error('MODEL_METADATA_HTTP_' + response.status);
        }
        const text = await readBoundedBody(response, maxBytes);
        let parsed: unknown;
        try { parsed = JSON.parse(text); } catch { throw new Error('MODEL_METADATA_INVALID_JSON'); }
        const decoded = decodeModelsDevMetadata(parsed);
        signal?.throwIfAborted();
        models = decoded.models;
        providerCount = decoded.providerCount;
        fetchedAt = now();
        lastError = null;
      } catch (error) {
        if (signal?.aborted) throw error;
        lastError = errorCode(error);
      }
      return status();
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  return Object.freeze({ get, refresh, status });
}

export type ModelMetadataCatalog = ReturnType<typeof createModelMetadataCatalog>;
