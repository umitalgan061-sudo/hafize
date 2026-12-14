import type { DatabaseSync } from 'node:sqlite';
import { nextMaintenanceAt } from './nightly-maintenance-status.ts';

const DAY = 86_400_000;
const latestSlot = (now: number) => Date.parse(nextMaintenanceAt(now)) - DAY;
type Report = { scheduledAt: number; ranAt: number; experts: number; failedExperts: number };

function valid(value: unknown, now: number): value is Report {
  if (!value || typeof value !== 'object') return false;
  const r = value as Report;
  return [r.scheduledAt, r.ranAt, r.experts, r.failedExperts].every(Number.isSafeInteger)
    && r.ranAt <= now && r.ranAt >= now - 30 * DAY && latestSlot(r.ranAt) === r.scheduledAt
    && r.experts > 0 && r.failedExperts >= 0 && r.failedExperts <= r.experts;
}

/** One local record, also used by the encrypted backup. Stores no prompts or user information. */
export function nativeNightlyLedger(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS hafize_native_maintenance (id INTEGER PRIMARY KEY CHECK(id=1), scheduled_at INTEGER NOT NULL, ran_at INTEGER NOT NULL, experts INTEGER NOT NULL, failed_experts INTEGER NOT NULL)');
  const read = db.prepare('SELECT scheduled_at AS scheduledAt, ran_at AS ranAt, experts, failed_experts AS failedExperts FROM hafize_native_maintenance WHERE id=1');
  const save = db.prepare('INSERT INTO hafize_native_maintenance VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET scheduled_at=excluded.scheduled_at, ran_at=excluded.ran_at, experts=excluded.experts, failed_experts=excluded.failed_experts WHERE excluded.scheduled_at > scheduled_at');
  return {
    read: () => read.get() as Report | undefined,
    adopt(report: unknown, now: number) {
      if (!valid(report, now)) return false;
      return save.run(report.scheduledAt, report.ranAt, report.experts, report.failedExperts).changes > 0;
    }
  };
}

/** While awake, aim at 01:00 UTC. On a cold start, run only the latest due slot.
 * This routine is synchronous, local and bounded. Online model probes retain their own budget. */
export function createNativeNightlyMaintenance(db: DatabaseSync, audit: () => readonly { passed: boolean }[], now = Date.now) {
  const ledger = nativeNightlyLedger(db);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function runDue() {
    const ranAt = now();
    const scheduledAt = latestSlot(ranAt);
    db.exec('BEGIN IMMEDIATE');
    try {
      let report: Report | null = null;
      if ((ledger.read()?.scheduledAt ?? -Infinity) < scheduledAt) {
        const experts = audit();
        if (!experts.length) throw Error('NIGHTLY_EMPTY_EXPERT_REGISTRY');
        db.exec('PRAGMA optimize');
        report = { scheduledAt, ranAt, experts: experts.length, failedExperts: experts.filter(expert => !expert.passed).length };
        if (!ledger.adopt(report, ranAt)) throw Error('NIGHTLY_REPORT_WRITE_FAILED');
      }
      db.exec('COMMIT');
      return report;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function wake() {
    let delay = Date.parse(nextMaintenanceAt(now())) - now();
    try {
      const report = runDue();
      if (report) console.info(JSON.stringify({ event: 'hafize.native_nightly', ...report }));
    } catch {
      console.warn('hafize.native_nightly failed');
      delay = Math.min(delay, 5 * 60_000);
    }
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
