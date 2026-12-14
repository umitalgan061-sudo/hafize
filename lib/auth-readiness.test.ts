import { describe, expect, it } from 'vitest';
import { authReadiness } from './auth-readiness.ts';

describe('auth readiness', () => {
  it('is ready when the account store is not on Upstash or is healthy', () => {
    expect(authReadiness({ reason: 'quota', pausedMs: 1 }, false)).toEqual({ status: 'ready' });
    expect(authReadiness({ reason: null, pausedMs: 0 }, true)).toEqual({ status: 'ready' });
    expect(authReadiness(null, true)).toEqual({ status: 'ready' });
  });

  it('warns with fixed words while the account store is paused or recovering', () => {
    expect(authReadiness({ reason: 'quota', pausedMs: 5000 }, true)).toEqual({ status: 'warning', detail: expect.stringContaining('(quota)') });
    expect(authReadiness({ reason: null, pausedMs: 0, recoveryProbe: true }, true).detail).toContain('(recovering)');
    expect(authReadiness({ reason: 'ERR max requests <script>', pausedMs: 1 }, true).detail).toContain('(other)');
  });
});
