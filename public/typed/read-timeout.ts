// Browsers never time a fetch out on their own. A read that the server or the network
// leaves hanging keeps a panel on "Yükleniyor…" forever, so plain reads (GET/HEAD
// without a caller signal) get a deadline here and fall into the caller's existing
// error path instead. Writes are left alone on purpose: a client-side timeout on a
// POST can report failure for an action the server actually completed.
export const READ_TIMEOUT_MS = 20_000;

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function withReadTimeout(init: RequestInit | undefined, timeoutMs = READ_TIMEOUT_MS): RequestInit | undefined {
  const method = String(init?.method || 'GET').toUpperCase();
  if (init?.signal || (method !== 'GET' && method !== 'HEAD')) return init;
  if (typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') return init;
  return { ...(init || {}), signal: AbortSignal.timeout(timeoutMs) };
}

export function readTimeoutFetch(base: FetchLike = (input, init) => globalThis.fetch(input, init), timeoutMs = READ_TIMEOUT_MS): FetchLike {
  return (input, init) => {
    // A Request carries a method and an abort signal even when init overrides other
    // options (such as cache or headers). Never replace that signal with a deadline:
    // doing so could detach caller cancellation or time out an inherited POST.
    if (typeof Request !== 'undefined' && input instanceof Request) {
      return init === undefined ? base(input) : base(input, init);
    }
    return base(input, withReadTimeout(init, timeoutMs));
  };
}
