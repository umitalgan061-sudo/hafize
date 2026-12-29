import {
  HafizeApiError,
  isRecord,
  parseAgents,
  parseHealth,
  parseModels,
  stringValue,
  type AgentsResponse,
  type ApiRequestOptions,
  type HealthResponse,
  type ModelsResponse
} from './hafize-types.ts';

const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_TIMEOUT_MS = 60_000;
const MAX_RETRIES = 3;
const MAX_RETRY_DELAY_MS = 1_500;

function apiFetch(): typeof fetch {
  const auth = (globalThis as typeof globalThis & { HafizeAuth?: { fetch?: typeof fetch } }).HafizeAuth;
  return auth?.fetch || globalThis.fetch.bind(globalThis);
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(resolve, ms);
    if (!signal) return;
    const abort = () => {
      globalThis.clearTimeout(timer);
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
  });
}

function retryDelay(attempt: number): number {
  const jitter = Math.floor(Math.random() * 120);
  return Math.min(MAX_RETRY_DELAY_MS, 300 * (attempt + 1) + jitter);
}

function traceIdOf(response: Response): string | null {
  return response.headers.get('X-Hafize-Trace-Id') || null;
}

async function readPayload(response: Response): Promise<unknown> {
  try {
    return await response.clone().json();
  } catch {
    return null;
  }
}

function apiErrorMessage(code: string, status: number): string {
  switch (code) {
    case 'AUTH_REQUIRED':
    case 'AUTH_SESSION_FAILED':
      return 'Oturum doğrulanamadı. Sayfayı yenileyip yeniden giriş yap, ardından dosyayı tekrar ekle.';
    case 'DOCUMENT_TOO_LARGE':
    case 'IMAGE_TOO_LARGE':
    case 'BODY_TOO_LARGE':
      return 'Dosya tek yükleme sınırını aşıyor. Metin içeriğini 16 MiB’tan küçük parçalara bölerek yeniden ekle.';
    case 'DOCUMENT_STORAGE_QUOTA':
    case 'IMAGE_STORAGE_QUOTA':
      return 'Hafize’nin ücretsiz dosya deposu kota sınırına ulaştı. Dosya kaydedilmedi; mevcut dosyalar silinmedi. Küçük metinleri geçici sohbet eki olarak gönderebilirsin.';
    case 'DOCUMENT_STORAGE_CAPACITY':
    case 'IMAGE_STORAGE_CAPACITY':
      return 'Dosya saklama kotası dolmuş. Hiçbir eski dosya otomatik silinmedi; saklama alanını yönetip tekrar dene.';
    case 'DOCUMENT_STORAGE_RATE_LIMIT':
    case 'IMAGE_STORAGE_RATE_LIMIT':
      return 'Ücretsiz dosya deposuna kısa sürede çok fazla istek gönderildi. Küçük metinler geçici sohbet eki olarak gönderilebilir; kalıcı dosya kaydı için kota açılmasını bekle.';
    case 'DOCUMENT_STORAGE_AUTH':
    case 'IMAGE_STORAGE_AUTH':
      return 'Ücretsiz dosya deposu erişim anahtarı reddedildi. Yönetici Upstash bağlantı ayarlarını kontrol etmeli.';
    case 'DOCUMENT_STORAGE_UNAVAILABLE':
    case 'IMAGE_STORAGE_UNAVAILABLE':
      return 'Dosya saklama servisine şu anda ulaşılamıyor. Dosya kaydedilmedi; biraz sonra yeniden dene.';
    case 'DOCUMENT_STORAGE_NOT_CONFIGURED':
    case 'IMAGE_STORAGE_NOT_CONFIGURED':
      return 'Dosya saklama bağlantısı yapılandırılmamış. Yönetici yapılandırmasını kontrol etmeli.';
    case 'DOCUMENT_EMPTY':
      return 'Boş bir dosya eklenemiyor.';
    case 'INVALID_JSON_BODY':
      return 'Dosya yükleme isteği okunamadı. Tekrar deneyebilirsin.';
    case 'RATE_LIMITED':
      return 'Çok kısa sürede fazla istek gönderildi. Biraz bekleyip tekrar dene.';
    default:
      if (status === 413) return 'Gönderilen içerik sunucu sınırını aşıyor. Dosyayı küçültüp tekrar dene.';
      if (status === 507) return 'Dosya saklama alanı dolu. Saklama alanını yönetip tekrar dene.';
      if (status >= 500) return `Sunucu isteği tamamlayamadı (${code}, HTTP ${status}). Biraz sonra yeniden dene.`;
      return `İstek reddedildi (${code}, HTTP ${status}).`;
  }
}

function errorFromResponse(response: Response, payload: unknown): HafizeApiError {
  const body = isRecord(payload) ? payload : {};
  const code = stringValue(body.error, 'API_ERROR').slice(0, 100);
  const serverMessage = stringValue(body.message, '');
  const message = (serverMessage || apiErrorMessage(code, response.status)).slice(0, 240);
  const retryable = response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500;
  return new HafizeApiError(message, {
    code,
    status: response.status,
    traceId: traceIdOf(response),
    retryable
  });
}

export { HafizeApiError } from './hafize-types.ts';

export class HafizeApiClient {
  readonly baseUrl: string;
  readonly fetchImpl: typeof fetch;

  constructor(baseUrl = '', fetchImpl: typeof fetch = apiFetch()) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  private buildUrl(path: string): string {
    return `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
    const retries = Math.min(MAX_RETRIES, Math.max(0, options.retry ?? 1));
    const headers = new Headers(options.headers);
    headers.set('Accept', headers.get('Accept') || 'application/json');

    // The user can take longer than 8–12 seconds to enter the access key.
    // Complete the interactive login BEFORE starting the API network timer.
    // Only the browser's actual built-in auth fetch uses this wait; injected
    // fetch implementations in tests/embeds keep their original semantics.
    const auth = (globalThis as typeof globalThis & {
      HafizeAuth?: { fetch?: typeof fetch; ensureAuthenticated?: () => Promise<void> }
    }).HafizeAuth;
    if (auth?.fetch === this.fetchImpl && typeof auth.ensureAuthenticated === 'function') {
      try {
        await auth.ensureAuthenticated();
      } catch (error) {
        throw new HafizeApiError(
          error instanceof Error ? error.message : 'Giriş sunucusuna bağlanılamadı.',
          { code: 'AUTH_SESSION_FAILED', retryable: false }
        );
      }
    }

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timeout = globalThis.setTimeout(
        () => controller.abort(new DOMException('Request timeout', 'TimeoutError')),
        timeoutMs
      );
      const parentSignal = options.signal;
      const abortParent = () => controller.abort(parentSignal?.reason ?? new DOMException('Aborted', 'AbortError'));

      try {
        if (parentSignal?.aborted) abortParent();
        else parentSignal?.addEventListener('abort', abortParent, { once: true });
        const response = await this.fetchImpl(this.buildUrl(path), {
          ...options,
          signal: controller.signal,
          headers
        });
        if (!response.ok) {
          throw errorFromResponse(response, await readPayload(response));
        }
        return await response.json() as T;
      } catch (error) {
        const normalized = error instanceof HafizeApiError
          ? error
          : new HafizeApiError(
              error instanceof Error ? error.message : 'Ağ isteği başarısız.',
              {
                code: error instanceof DOMException && error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR',
                retryable: true
              }
            );
        if (!normalized.retryable || attempt >= retries) throw normalized;
        await delay(retryDelay(attempt), parentSignal);
      } finally {
        globalThis.clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abortParent);
      }
    }
    throw new HafizeApiError('Ağ isteği başarısız.');
  }

  health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request('/api/health', { signal, timeoutMs: 8000, retry: 1 }).then(parseHealth);
  }

  models(provider: 'nvidia' | 'local' | 'opencode-go' | 'opencode-zen' = 'nvidia', signal?: AbortSignal): Promise<ModelsResponse> {
    const path = provider === 'nvidia' ? '/api/models' : `/api/models?provider=${encodeURIComponent(provider)}`;
    return this.request(path, { signal, timeoutMs: 15_000, retry: 1 }).then(parseModels);
  }

  agents(signal?: AbortSignal): Promise<AgentsResponse> {
    return this.request('/api/agents', { signal, timeoutMs: 8000, retry: 1 }).then(parseAgents);
  }

  private send<T = unknown>(path: string, method: string, body?: unknown, timeoutMs = 15_000): Promise<T> {
    return this.request<T>(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      timeoutMs,
      retry: method === 'GET' ? 1 : 0
    });
  }

  resolveApproval(id: string, approved: boolean, mode = 'once'): Promise<unknown> {
    return this.send(`/api/approvals/${encodeURIComponent(id)}`, 'POST', { approved, mode });
  }

  undoAction(id: string): Promise<{ undone?: boolean; summary?: string }> {
    return this.send(`/api/actions/${encodeURIComponent(id)}/undo`, 'POST', {});
  }

  listActions(): Promise<{ actions?: Array<Record<string, unknown>> }> {
    return this.send('/api/actions?limit=30', 'GET');
  }

  uploadImage(data: string, name: string): Promise<{ id: string; url: string; mime: string }> {
    return this.send('/api/uploads/image', 'POST', { data, name }, 60_000);
  }

  /** A voice recording: written out on the worker (Whisper) and kept as a document; only the reference reaches the composer. */
  uploadAudio(data: string, name: string): Promise<{ id: string; url: string; name: string; size: number; yazildi?: boolean; hata?: string }> {
    return this.send('/api/uploads/audio', 'POST', { data, name }, 180_000);
  }

  /** Uploads a text/code document; only the returned reference reaches the composer. */
  uploadDocument(content: string, name: string, mime: string): Promise<{ id: string; url: string; name: string; size: number }> {
    return this.send('/api/uploads/document', 'POST', { content, name, mime }, 60_000);
  }

  listDocuments(): Promise<{ documents?: Array<Record<string, unknown>> }> {
    return this.send('/api/documents', 'GET');
  }

  deleteDocument(id: string): Promise<{ removed?: boolean }> {
    return this.send(`/api/documents/${encodeURIComponent(id)}`, 'DELETE');
  }

  sendFeedback(feedback: { messageId: string; rating: string; traceId?: string; variant?: string }): Promise<unknown> {
    return this.send('/api/feedback', 'POST', feedback);
  }

  memoryList(kind = ''): Promise<{ records?: Array<Record<string, unknown>> }> {
    return this.send(`/api/memory?limit=500${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`, 'GET');
  }

  memoryAdd(content: string, kind = 'semantic', id?: string): Promise<{ record?: Record<string, unknown> }> {
    return this.send('/api/memory', 'POST', { content, kind, ...(id ? { id } : {}) });
  }

  memoryDelete(id: string): Promise<unknown> {
    return this.send(`/api/memory/${encodeURIComponent(id)}`, 'DELETE');
  }

  memoryPurge(): Promise<unknown> {
    return this.send('/api/memory?confirm=all', 'DELETE');
  }

  memoryImportNotes(notes: ReadonlyArray<{ id: string; text: string }>): Promise<{ imported?: number }> {
    return this.send('/api/memory/import', 'POST', { notes });
  }

  memoryExport(): Promise<string> {
    return this.fetchImpl(this.buildUrlPublic('/api/memory/export'), { headers: { Accept: 'application/x-ndjson' } }).then((response) => {
      if (!response.ok) throw new HafizeApiError('Hafıza dışa aktarılamadı.', { code: 'MEMORY_EXPORT_FAILED', status: response.status });
      return response.text();
    });
  }

  platform<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if (!/^\/api\/(capabilities|observability|experts|orchestrator|backup|actions|skills\/(catalog|updates)|prompts|images|emergency-stop|learning|benchmark)(\/|\?|$)/.test(path)) return Promise.reject(new HafizeApiError('Geçersiz istek.', { code: 'INVALID_PLATFORM_PATH' }));
    return this.send<T>(path, method, body, method === 'GET' ? 15_000 : 120_000);
  }

  private buildUrlPublic(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  // A consent grant is a write, so it is never retried.
  grantSkillConsent(grant: { skillId: string; scopes: string[]; mode: string; argsHash?: string }, signal?: AbortSignal): Promise<unknown> {
    return this.request('/api/skills/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(grant),
      signal,
      timeoutMs: 8000,
      retry: 0
    });
  }
}

export const hafizeApi = new HafizeApiClient();
