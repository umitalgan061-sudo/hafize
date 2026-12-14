/** Waits for a person before spending provider calls on background model probes (audit finding 18).
 *
 * Render's free service sleeps after 15 idle minutes and forgets everything in /tmp, including when
 * each model was last probed. Every wake, even one caused by a health check, used to start the
 * Mistral protocol probe, the daily lab cycle, the Inkling probes, the Groq and dedicated refreshes
 * and the OpenRouter check, so the same probes ran again and again on NVIDIA's limited free quota.
 * Now they start a short while after the first signed-in API request of a wake, and the periodic
 * cycle runs only while someone used Hafize recently. Nothing here touches user data. */
export const PROBE_WARMUP_MS = 60_000;
export const PROBE_ACTIVE_WINDOW_MS = 30 * 60_000;

export function createBackgroundProbeGate({
  start,
  now = Date.now,
  warmupMs = PROBE_WARMUP_MS,
  activeWindowMs = PROBE_ACTIVE_WINDOW_MS,
  always = false,
  schedule = (run: () => void, ms: number) => { const timer = setTimeout(run, ms); timer.unref?.(); }
}: {
  start: () => void;
  now?: () => number;
  warmupMs?: number;
  activeWindowMs?: number;
  /** Old behaviour (HAFIZE_BACKGROUND_PROBES=always): probe at boot and on every periodic tick. */
  always?: boolean;
  schedule?: (run: () => void, ms: number) => void;
}) {
  let lastActivity = 0;
  let started = false;
  const begin = () => { if (started) return; started = true; try { start(); } catch { /* a probe must not break requests */ } };
  if (always) begin();
  return Object.freeze({
    /** A signed-in API request reached the server. Cheap: no I/O. */
    noteActivity() {
      lastActivity = now();
      if (!started) { started = true; schedule(() => { started = false; begin(); }, warmupMs); }
    },
    recentlyActive: () => always || (lastActivity > 0 && now() - lastActivity < activeWindowMs),
    status: () => ({ started, always, lastActivityAgoMs: lastActivity ? Math.max(0, now() - lastActivity) : null })
  });
}
