import { describe, expect, it, vi } from 'vitest';
import { readTimeoutFetch, withReadTimeout } from './read-timeout.ts';

describe('read timeout for panel fetches', () => {
  it('gives a plain read a deadline', () => {
    const init = withReadTimeout({ cache: 'no-store' }, 1000);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.cache).toBe('no-store');
    expect(withReadTimeout(undefined, 1000)?.signal).toBeInstanceOf(AbortSignal);
    expect(withReadTimeout({ method: 'head' }, 1000)?.signal).toBeInstanceOf(AbortSignal);
  });

  it('never adds a deadline to a write', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
      const init = { method, body: '{}' };
      expect(withReadTimeout(init, 1000)).toBe(init);
    }
  });

  it('keeps a signal the caller already set', () => {
    const controller = new AbortController();
    const init = { signal: controller.signal };
    expect(withReadTimeout(init, 1000)).toBe(init);
  });

  it('turns a hanging read into a rejection the caller can handle', async () => {
    const hanging = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    }));
    const timed = readTimeoutFetch(hanging, 30);
    await expect(timed('/api/admin/directory?view=summary', { cache: 'no-store' })).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(hanging).toHaveBeenCalledOnce();
  });

  it('passes writes through unchanged', async () => {
    const base = vi.fn(async () => new Response('{}'));
    const timed = readTimeoutFetch(base, 30);
    const init = { method: 'POST', body: '{}' };
    await timed('/api/admin/account-delete', init);
    expect(base).toHaveBeenCalledWith('/api/admin/account-delete', init);
  });
});
