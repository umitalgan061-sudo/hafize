import type { DatabaseSync } from 'node:sqlite';
import { nextMaintenanceAt } from './nightly-maintenance-status.ts';

const DAY = 86_400_000;
const latestSlot = (now: number) => Date.parse(nextMaintenanceAt(now)) - DAY;

/**
 * Counts from the nightly health checks. Only numbers and flags: no note text,
 * ids, owners or prompts, because the record is also kept in the encrypted backup.
 * -1 means the value could not be read.
 */
export type NightlyChecks = {
  integrity: 'ok' | 'failed';
  memoryNotes: number;
  memoryDuplicates: number;
  memoryUnreadable: number;
  memoryUnchanged180d: number;
  backupAgeHours: number;
  backupHeld: number;
  schedulesDegraded: boolean;
  unreadResults30d: number;
};
type Report = { scheduledAt: number; ranAt: number; experts: number; failedExperts: number; checks?: NightlyChecks };

const COUNT_FIELDS = ['memoryNotes', 'memoryDuplicates', 'memoryUnreadable', 'memoryUnchanged180d', 'backupAgeHours', 'backupHeld', 'unreadResults30d'] as const;

function validChecks(value: unknown): value is NightlyChecks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const c = value as Record<string, unknown>;
  if (Object.keys(c).length !== COUNT_FIELDS.length + 2) return false;
  return (c.integrity === 'ok' || c.integrity === 'failed') && typeof c.schedulesDegraded === 'boolean'
    && COUNT_FIELDS.every((key) => Number.isSafeInteger(c[key]) && (c[key] as number) >= -1 && (c[key] as number) <= 10_000_000);
}

function valid(value: unknown, now: number): value is Report {
  if (!value || typeof value !== 'object') return false;
  const r = value as Report;
  return [r.scheduledAt, r.ranAt, r.experts, r.failedExperts].every(Number.isSafeInteger)
    && r.ranAt <= now && r.ranAt >= now - 30 * DAY && latestSlot(r.ranAt) === r.scheduledAt
    && r.experts > 0 && r.failedExperts >= 0 && r.failedExperts <= r.experts
    && (r.checks === undefined || validChecks(r.checks));
}

/** One local record, also used by the encrypted backup. Stores no prompts or user information. */
export function nativeNightlyLedger(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS hafize_native_maintenance (id INTEGER PRIMARY KEY CHECK(id=1), scheduled_at INTEGER NOT NULL, ran_at INTEGER NOT NULL, experts INTEGER NOT NULL, failed_experts INTEGER NOT NULL)');
  const columns = db.prepare('PRAGMA table_info(hafize_native_maintenance)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'checks')) db.exec('ALTER TABLE hafize_native_maintenance ADD COLUMN checks TEXT');
  const readRow = db.prepare('SELECT scheduled_at AS scheduledAt, ran_at AS ranAt, experts, failed_experts AS failedExperts, checks FROM hafize_native_maintenance WHERE id=1');
  const save = db.prepare('INSERT INTO hafize_native_maintenance VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET scheduled_at=excluded.scheduled_at, ran_at=excluded.ran_at, experts=excluded.experts, failed_experts=excluded.failed_experts, checks=excluded.checks WHERE excluded.scheduled_at > scheduled_at');
  function read(): Report | undefined {
    const row = readRow.get() as (Omit<Report, 'checks'> & { checks: string | null }) | undefined;
    if (!row) return undefined;
    const { checks, ...base } = row;
    let parsed: unknown;
    try { parsed = checks ? JSON.parse(checks) : undefined; } catch { parsed = undefined; }
    return validChecks(parsed) ? { ...base, checks: parsed } : { ...base };
  }
  return {
    read,
    adopt(report: unknown, now: number) {
      if (!valid(report, now)) return false;
      return save.run(report.scheduledAt, report.ranAt, report.experts, report.failedExperts, report.checks ? JSON.stringify(report.checks) : null).changes > 0;
    }
  };
}

/** The rest of the health checks, supplied by the server; everything but the SQLite check. */
export type NightlyChecksSource = () => Omit<NightlyChecks, 'integrity'>;

/** While awake, aim at 01:00 UTC. On a cold start, run only the latest due slot.
 * This routine is synchronous, local and bounded. Online model probes retain their own budget.
 * It only reads and counts: it never deletes or changes notes, rules, results or backups. */
export function createNativeNightlyMaintenance(db: DatabaseSync, audit: () => readonly { passed: boolean }[], now = Date.now, checks?: NightlyChecksSource) {
  const ledger = nativeNightlyLedger(db);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function healthChecks(): NightlyChecks | undefined {
    if (!checks) return undefined;
    try {
      const rows = db.prepare('PRAGMA quick_check').all() as Array<Record<string, unknown>>;
      const integrity = rows.length === 1 && Object.values(rows[0]!)[0] === 'ok' ? 'ok' : 'failed';
      const result = { ...checks(), integrity } as NightlyChecks;
      return validChecks(result) ? result : undefined;
    } catch { return undefined; }
  }
  function runDue() {
    const ranAt = now();
    const scheduledAt = latestSlot(ranAt);
    // Read-only checks run before the write lock, and only when this slot is due.
    const due = (ledger.read()?.scheduledAt ?? -Infinity) < scheduledAt;
    if (!due) return null;
    const health = healthChecks();
    db.exec('BEGIN IMMEDIATE');
    try {
      let report: Report | null = null;
      if ((ledger.read()?.scheduledAt ?? -Infinity) < scheduledAt) {
        const experts = audit();
        if (!experts.length) throw Error('NIGHTLY_EMPTY_EXPERT_REGISTRY');
        if (health?.integrity !== 'failed') db.exec('PRAGMA optimize');
        report = { scheduledAt, ranAt, experts: experts.length, failedExperts: experts.filter(expert => !expert.passed).length, ...(health ? { checks: health } : {}) };
        if (!ledger.adopt(report, ranAt)) throw Error('NIGHTLY_REPORT_WRITE_FAILED');
      }
      db.exec('COMMIT');
      return report;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function wake() {
    const target = Date.parse(nextMaintenanceAt(now()));
    let failed = false;
    try {
      const report = runDue();
      if (report) console.info(JSON.stringify({ event: 'hafize.native_nightly', ...report }));
    } catch {
      console.warn('hafize.native_nightly failed');
      failed = true;
    }
    // Count the time spent reading notes and checking SQLite against today's
    // deadline. A long scan must not shift tomorrow's 04:00 timer.
    const remaining = target - now();
    const delay = failed ? Math.min(remaining, 5 * 60_000) : remaining;
    timer = setTimeout(wake, Math.max(1, delay));
    timer.unref();
  }
  return {
    runDue,
    latest: ledger.read,
    start() {
      if (!timer) {
        // Give boot reconciliation its initial opportunity, without blocking on an offline replica.
        timer = setTimeout(wake, Math.max(1, Math.min(15_000, Date.parse(nextMaintenanceAt(now())) - now())));
        timer.unref();
      }
    },
    stop() { clearTimeout(timer); timer = undefined; }
  };
}
