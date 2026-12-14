type GuardStatus = { reason: string | null; pausedMs: number; recoveryProbe?: boolean };

/**
 * Readiness of sign-in and the Management Centre. Owner sessions are recovered from the Upstash
 * account store after Render sleeps, so while that store is paused (quota, auth or rate limit)
 * the owner can be locked out even though the server is up. Report that as a warning instead of
 * a blanket "ready" (audit finding 29). Only fixed words are returned, never provider text.
 */
export function authReadiness(status: GuardStatus | null | undefined, accountStoreOnUpstash: boolean) {
  if (!accountStoreOnUpstash || !status) return { status: 'ready' as const };
  const reason = status.reason === 'quota' || status.reason === 'auth' || status.reason === 'rate' ? status.reason : status.reason ? 'other' : null;
  if (!reason && !status.recoveryProbe) return { status: 'ready' as const };
  return {
    status: 'warning' as const,
    detail: 'account store paused (' + (reason ?? 'recovering') + '); owner sign-in after a restart may fail until it recovers'
  };
}
