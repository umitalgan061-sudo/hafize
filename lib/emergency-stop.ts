// One owner switch that stops what Hafize is doing on its own right now: running agent turns,
// orchestrator runs and the headless browser, and pauses scheduled rules, watches and the daily
// improvement until the owner resumes. The owner's own new chat still works, and the encrypted
// backup keeps running because it protects data rather than acting. A local SQLite latch
// survives restarts that retain the database. The configured private GitHub control store
// also survives a wiped database; a missing or unreadable marker blocks autonomous admission.
import type { DatabaseSync } from 'node:sqlite';
import type { CloudEmergencyStore } from './emergency-cloud-store.ts';

export type EmergencyStopState = {
  readonly active: boolean;
  readonly engagedAt: string | null;
  /** How many of each kind were stopped at the last press (agent turns, runs, browser, schedules). */
  readonly stopped: Readonly<Record<string, number>>;
  /** Parts that could not be stopped; never reported as stopped. */
  readonly failed: readonly string[];
  readonly cloud?: 'checking' | 'ready' | 'missing' | 'unavailable';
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
  let cloud: CloudEmergencyStore | undefined;
  let cloudStatus: EmergencyStopState['cloud'];
  let cloudRevision: string | null | undefined;
  let cloudQueue: Promise<void> = Promise.resolve();
  let cloudClosed = false;
  const active = () => engagedAt !== null || (cloud !== undefined && cloudStatus !== 'ready');
  try { engagedAt = store?.read() ?? null; }
  catch { engagedAt = now(); storageFailed = true; }

  function persist(value: number | null): boolean {
    try { store?.write(value); storageFailed = false; return true; }
    catch { storageFailed = true; return false; }
  }

  function queueCloud<T>(work: () => Promise<T>): Promise<T> {
    const pending = cloudQueue.then(work);
    cloudQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }
  function cloudFailure() {
    cloudStatus = 'unavailable';
    cloudRevision = undefined;
  }
  function resumeParts() {
    for (const resume of resumeHooks.values()) { try { resume(); } catch { /* a part that cannot restart stays paused */ } }
  }
  // Set the admission latch synchronously, BEFORE starting any remote read.
  function configureCloud(remote: CloudEmergencyStore): Promise<void> {
    if (cloud || cloudClosed) throw Error('EMERGENCY_CLOUD_ALREADY_CONFIGURED');
    cloud = remote;
    cloudStatus = 'checking';
    const epoch = stopEpoch;
    return queueCloud(async () => {
      try {
        const record = await remote.read();
        if (cloudClosed) return;
        cloudRevision = record?.revision ?? null;
        if (record?.engagedAt != null && engagedAt === null) {
          engagedAt = record.engagedAt;
          persist(engagedAt);
        }
        // Preserve a stop from the surviving local disk rather than allowing a stale
        // remote release (or missing marker) to clear it. Never auto-release a stop.
        if (engagedAt !== null && record?.engagedAt == null) {
          const verified = await remote.write(cloudRevision, engagedAt);
          if (cloudClosed) return;
          cloudRevision = verified.revision;
          cloudStatus = 'ready';
        } else cloudStatus = record ? 'ready' : 'missing';
        if (!active() && epoch === stopEpoch) resumeParts();
      } catch { if (!cloudClosed) cloudFailure(); }
    });
  }
  function stopInCloud(value: number): Promise<void> {
    const remote = cloud;
    if (!remote) return Promise.resolve();
    return queueCloud(async () => {
      if (cloudClosed) return;
      try {
        // Stopping is safe even if another process changed the revision. Read fresh
        // and conditionally append; conflicts or uncertain outcomes stay stopped.
        const current = await remote.read();
        if (cloudClosed) return;
        const record = await remote.write(current?.revision ?? null, value);
        if (cloudClosed) return;
        cloudRevision = record.revision;
        cloudStatus = 'ready';
      } catch { if (!cloudClosed) cloudFailure(); }
    });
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
    const pending = cloud
      ? Promise.all([Promise.resolve().then(stopRegisteredParts), stopInCloud(engagedAt)]).then(() => state())
      : Promise.resolve().then(stopRegisteredParts);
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

  function releaseLocal(): EmergencyStopState {
    // If recording the release fails, keep the latch active and do not resume hooks.
    if (!persist(null)) {
      engagedAt ??= now();
      return state();
    }
    engagedAt = null; stopped = {}; failed = [];
    resumeParts();
    return state();
  }
  function release(): EmergencyStopState {
    if (cloud || engaging || engagedAt === null) return state();
    return releaseLocal();
  }

  /** Owner resume must wait for asynchronous stop hooks to finish before unpausing. */
  async function releaseAfterEngage(): Promise<EmergencyStopState> {
    const requestedEpoch = stopEpoch;
    while (engaging) await engaging;
    if (requestedEpoch !== stopEpoch || cloudClosed) return state();
    const remote = cloud;
    if (!remote) return release();
    return queueCloud(async () => {
      if (requestedEpoch !== stopEpoch || cloudClosed || !active()) return state();
      try {
        // If boot or a previous write failed, refresh the revision. A new stop
        // racing this explicit release will either change the revision or epoch.
        if (cloudRevision === undefined) {
          const current = await remote.read();
          if (cloudClosed || requestedEpoch !== stopEpoch) return state();
          cloudRevision = current?.revision ?? null;
          if (current?.engagedAt != null && engagedAt === null) {
            engagedAt = current.engagedAt;
            persist(engagedAt);
          }
        }
        if (requestedEpoch !== stopEpoch) return state();
        const verified = await remote.write(cloudRevision, null);
        if (cloudClosed) return state();
        cloudRevision = verified.revision;
        cloudStatus = 'ready';
        if (requestedEpoch !== stopEpoch) return state();
        return releaseLocal();
      } catch {
        if (!cloudClosed) cloudFailure();
        return state();
      }
    });
  }

  function state(): EmergencyStopState {
    return { active: active(), engagedAt: engagedAt === null ? null : new Date(engagedAt).toISOString(), stopped: { ...stopped }, failed: [...failed, ...(storageFailed ? ['storage'] : []), ...(cloudStatus === 'unavailable' ? ['cloud'] : [])], ...(cloudStatus ? {cloud:cloudStatus} : {}) };
  }

  return Object.freeze({ register, engage, release, releaseAfterEngage, state, configureCloud, closeCloud(){cloudClosed=true;}, get active() { return active(); } });
}
export type EmergencyStop = ReturnType<typeof createEmergencyStop>;
