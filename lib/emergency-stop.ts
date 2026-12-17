// One owner switch that stops what Hafize is doing on its own right now: running agent turns,
// orchestrator runs and the headless browser, and pauses scheduled rules, watches and the daily
// improvement until the owner resumes. The owner's own new chat still works, and the encrypted
// backup keeps running because it protects data rather than acting. State lives in this process:
// a server restart (deploy or Render sleep) resumes automation, and the panel says so.

export type EmergencyStopState = {
  readonly active: boolean;
  readonly engagedAt: string | null;
  /** How many of each kind were stopped at the last press (agent turns, runs, browser, schedules). */
  readonly stopped: Readonly<Record<string, number>>;
  /** Parts that could not be stopped; never reported as stopped. */
  readonly failed: readonly string[];
};

type StopHook = () => number | Promise<number>;

export function createEmergencyStop({ now = () => Date.now() }: { readonly now?: () => number } = {}) {
  const stopHooks = new Map<string, StopHook>();
  const resumeHooks = new Map<string, () => void>();
  let engagedAt: number | null = null;
  let stopped: Record<string, number> = {};
  let failed: string[] = [];
  let engaging: Promise<EmergencyStopState> | null = null;

  /** Registers one part. stop answers how many things it stopped; resume undoes a pause. */
  function register(name: string, stop: StopHook, resume?: () => void): void {
    stopHooks.set(name, stop);
    if (resume) resumeHooks.set(name, resume);
  }

  async function engage(): Promise<EmergencyStopState> {
    if (engaging) return engaging;
    engagedAt ??= now();
    // Defer hooks until the shared in-flight promise is published. Concurrent presses
    // join this sweep rather than racing its result or pausing a part twice.
    const pending = Promise.resolve().then(stopRegisteredParts);
    engaging = pending;
    try { return await pending; }
    finally { if (engaging === pending) engaging = null; }
  }

  async function stopRegisteredParts(): Promise<EmergencyStopState> {
    const results: Record<string, number> = {};
    const errors: string[] = [];
    for (const [name, stop] of stopHooks) {
      try {
        const count = await stop();
        results[name] = Number.isSafeInteger(count) && count >= 0 ? count : 0;
      } catch { errors.push(name); }
    }
    stopped = results; failed = errors;
    return state();
  }

  function release(): EmergencyStopState {
    if (engaging || engagedAt === null) return state();
    engagedAt = null; stopped = {}; failed = [];
    for (const resume of resumeHooks.values()) { try { resume(); } catch { /* a part that cannot restart stays paused */ } }
    return state();
  }

  /** Owner resume must wait for asynchronous stop hooks to finish before unpausing. */
  async function releaseAfterEngage(): Promise<EmergencyStopState> {
    while (engaging) await engaging;
    return release();
  }

  function state(): EmergencyStopState {
    return { active: engagedAt !== null, engagedAt: engagedAt === null ? null : new Date(engagedAt).toISOString(), stopped: { ...stopped }, failed: [...failed] };
  }

  return Object.freeze({ register, engage, release, releaseAfterEngage, state, get active() { return engagedAt !== null; } });
}
export type EmergencyStop = ReturnType<typeof createEmergencyStop>;
