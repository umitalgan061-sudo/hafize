// Coarse process vitals for the live health view and the release log: how long start-up took and
// how much memory the process holds, rounded to whole megabytes. Render's free instance has 512 MB,
// so a release that grows memory should be visible release to release. No paths, ids or counts.
export const RENDER_FREE_MEMORY_MB = 512;
let listenedAtMs: number | null = null;
/** Called once when the HTTP server starts listening; later calls are ignored. */
export function markListening(uptimeSeconds: number = process.uptime()): void {
  if (listenedAtMs === null && Number.isFinite(uptimeSeconds) && uptimeSeconds >= 0) listenedAtMs = Math.round(uptimeSeconds * 1000);
}
export function processVitals(usage: { rss: number; heapUsed: number } = process.memoryUsage()): { startupMs: number | null; memoryMb: number | null; heapMb: number | null } {
  const mb = (bytes: number) => Number.isFinite(bytes) && bytes >= 0 ? Math.round(bytes / 1_048_576) : null;
  return { startupMs: listenedAtMs, memoryMb: mb(usage.rss), heapMb: mb(usage.heapUsed) };
}
/** For tests only. */
export function resetProcessVitals(): void { listenedAtMs = null; }
