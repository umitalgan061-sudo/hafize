// One owner switch that stops what Hafize is doing on its own right now: running agent turns,
// orchestrator runs and the headless browser, and pauses scheduled rules, watches and the daily
// improvement until the owner resumes. The owner's own new chat still works, and the encrypted
// backup keeps running because it protects data rather than acting. A local SQLite latch
// survives restarts that retain the database. Full loss of the database is not yet covered.
import type { DatabaseSync } from 'node:sqlite';

export type EmergencyStopState = {
  readonly active: boolean;
  readonly engagedAt: string | null;
  /** How many of each kind were stopped at the last press (agent turns, runs, browser, schedules). */
  readonly stopped: Readonly<Record<string, number>>;
  /** Parts that could not be stopped; never reported as stopped. */
  readonly failed: readonly string[];
};

type StopHook = () => number | Promise<number>;
type StopStore = { read(): number | null; write(value: number | null): void };

/** Local latch; no owner data, tokens or task payloads. */
export function emergencyStopStore(db: DatabaseSync): StopStore {
  const read = db.prepare('SELECT engaged_at FROM emergency_stop_latch WHERE id=1');
  const write = db.prepare('INSERT INTO emergency_stop_latch (id,engaged_at) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET engaged_at=excluded.engaged_at');
  return {
    read() {
      const value = (read.get() as { engaged_at: number | null } | undefined)?.engaged_at ?? null;
      if (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > 8.64e15)) throw Error('EMERGENCY_STOP_LATCH_INVALID');
      return value;
    },
    write(value) { write.run(value); }
  };
}

export function createEmergencyStop({ now = () => Date.now(), store }: { readonly now?: () => number; readonly store?: StopStore } = {}) {
  const stopHooks = new Map<string, StopHook>();
  const resumeHooks = new Map<string, () => void>();
  let engagedAt: number | null = null;
  let stopped: Record<string, number> = {};
  let failed: string[] = [];
  let engaging: Promise<EmergencyStopState> | null = null;
  let stopEpoch = 0;
  let storageFailed = false;
  try { engagedAt = store?.read() ?? null; }
  catch { engagedAt = now(); storageFailed = true; }

  function persist(value: number | null): boolean {
    try { store?.write(value); storageFailed = false; return true; }
    catch { storageFailed = true; return false; }
  }

  /** Registers one part. stop answers how many things it stopped; resume undoes a pause. */
  function register(name: string, stop: StopHook, resume?: () => void): void {
    stopHooks.set(name, stop);
    if (resume) resumeHooks.set(name, resume);
  }

  async function engage(): Promise<EmergencyStopState> {
    stopEpoch++;
    engagedAt ??= now();
    // Never let storage failure prevent the in-process stop hooks from running.
    persist(engagedAt);
    if (engaging) return engaging;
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
    // If recording the release fails, keep the latch active and do not resume hooks.
    if (!persist(null)) return state();
    engagedAt = null; stopped = {}; failed = [];
    for (const resume of resumeHooks.values()) { try { resume(); } catch { /* a part that cannot restart stays paused */ } }
    return state();
  }

  /** Owner resume must wait for asynchronous stop hooks to finish before unpausing. */
  async function releaseAfterEngage(): Promise<EmergencyStopState> {
    const requestedEpoch = stopEpoch;
    while (engaging) await engaging;
    if (requestedEpoch !== stopEpoch) return state();
    return release();
  }

  function state(): EmergencyStopState {
    return { active: engagedAt !== null, engagedAt: engagedAt === null ? null : new Date(engagedAt).toISOString(), stopped: { ...stopped }, failed: [...failed, ...(storageFailed ? ['storage'] : [])] };
  }

  return Object.freeze({ register, engage, release, releaseAfterEngage, state, get active() { return engagedAt !== null; } });
}
export type EmergencyStop = ReturnType<typeof createEmergencyStop>;
