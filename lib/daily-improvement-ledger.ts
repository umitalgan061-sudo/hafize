import { nativeNightlyLedger } from './native-nightly-maintenance.ts';
import type { DatabaseSync } from 'node:sqlite';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 30 * DAY_MS;
const STATES = new Set(['running', 'completed', 'partial', 'failed']);
const ids = (value: unknown) => Array.isArray(value) && value.length <= 200 && value.every(item => typeof item === 'string' && item.length <= 200) ? value as string[] : null;
const text = (value: unknown) => value === null || (typeof value === 'string' && value.length <= 300);

type Entry = { startedAt: number; finishedAt: string | null; state: string; testedModels: string[]; deepTestedModels: string[]; specialists: string[]; changes: { kind: string; before: string | null; after: string | null }[] };
export type DailyLedgerSnapshot = { claim: Entry | null; history: Entry[]; nativeNightly?: ReturnType<ReturnType<typeof nativeNightlyLedger>['read']> };

/**
 * The daily cycle remembers its last start in SQLite, which Render's free plan wipes on every
 * sleep. Without that record the cycle starts again after each wake and spends the free NVIDIA
 * quota twice in one day. This ledger carries only when it ran and which models it touched
 * (no user data, no prompts, no keys) inside the encrypted backup, and adopts a newer start
 * after a restore, so the 24-hour budget holds across wipes.
 */
export function createDailyImprovementLedger(db: DatabaseSync, now: () => number = Date.now) {
  db.exec('CREATE TABLE IF NOT EXISTS hafize_daily_improvement (id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL, report TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS hafize_daily_improvement_history (started_at INTEGER PRIMARY KEY, report TEXT NOT NULL)');
  const nightly = nativeNightlyLedger(db);
  const summarize = (startedAt: number, raw: string): Entry | null => {
    try {
      const report = JSON.parse(raw) as Record<string, unknown>;
      return parse({ startedAt, finishedAt: report.finishedAt ?? null, state: report.state, testedModels: report.testedModels ?? [], deepTestedModels: report.deepTestedModels ?? [], specialists: report.specialists ?? [], changes: report.changes ?? [] });
    } catch { return null; }
  };
  function parse(value: unknown): Entry | null {
    if (!value || typeof value !== 'object') return null;
    const v = value as Record<string, unknown>;
    const startedAt = v.startedAt;
    if (typeof startedAt !== 'number' || !Number.isSafeInteger(startedAt) || startedAt > now() + 5 * 60_000 || startedAt < now() - MAX_AGE_MS) return null;
    if (typeof v.state !== 'string' || !STATES.has(v.state)) return null;
    if (v.finishedAt !== null && (typeof v.finishedAt !== 'string' || !Number.isFinite(Date.parse(v.finishedAt)))) return null;
    const testedModels = ids(v.testedModels), deepTestedModels = ids(v.deepTestedModels), specialists = ids(v.specialists);
    if (!testedModels || !deepTestedModels || !specialists) return null;
    if (!Array.isArray(v.changes) || v.changes.length > 50) return null;
    const changes = v.changes.map(item => item && typeof item === 'object' ? item as Record<string, unknown> : {});
    if (!changes.every(c => typeof c.kind === 'string' && c.kind.length <= 100 && text(c.before) && text(c.after))) return null;
    return { startedAt, finishedAt: v.finishedAt as string | null, state: v.state, testedModels, deepTestedModels, specialists, changes: changes.map(c => ({ kind: String(c.kind), before: (c.before ?? null) as string | null, after: (c.after ?? null) as string | null })) };
  }
  const report = (entry: Entry) => JSON.stringify({
    startedAt: new Date(entry.startedAt).toISOString(),
    // A cycle that was still running when the copy was taken did not finish on this server.
    finishedAt: entry.state === 'running' ? new Date(entry.startedAt).toISOString() : entry.finishedAt,
    state: entry.state === 'running' ? 'partial' : entry.state,
    experts: [], liveProbes: false, testedModels: entry.testedModels, deepTestedModels: entry.deepTestedModels,
    specialists: entry.specialists, taskLeaders: {}, changes: entry.changes,
    error: entry.state === 'running' ? 'DAILY_INTERRUPTED_BEFORE_REPORT' : null, warnings: ['RESTORED_FROM_BACKUP']
  });

  function exportAll(): DailyLedgerSnapshot {
    const row = db.prepare('SELECT started_at, report FROM hafize_daily_improvement WHERE id=1').get() as { started_at: number; report: string } | undefined;
    const history = (db.prepare('SELECT started_at, report FROM hafize_daily_improvement_history ORDER BY started_at DESC LIMIT 14').all() as { started_at: number; report: string }[])
      .flatMap(item => { const entry = summarize(item.started_at, item.report); return entry ? [entry] : []; });
    return { claim: row ? summarize(row.started_at, row.report) : null, history, nativeNightly: nightly.read() };
  }

  /** Never replaces a newer local start, never adds a start from the future or older than 30 days. */
  function adopt(raw: unknown) {
    if (!raw || typeof raw !== 'object') return { claim: false, history: 0 };
    const snapshot = raw as Record<string, unknown>;
    const claim = parse(snapshot.claim);
    const history = Array.isArray(snapshot.history) ? snapshot.history.slice(0, 14).map(parse).filter((entry): entry is Entry => entry !== null) : [];
    let adopted = false, added = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      nightly.adopt(snapshot.nativeNightly, now());
      if (claim) adopted = db.prepare('INSERT INTO hafize_daily_improvement(id,started_at,report) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET started_at=excluded.started_at,report=excluded.report WHERE hafize_daily_improvement.started_at<excluded.started_at').run(claim.startedAt, report(claim)).changes > 0;
      for (const entry of history) added += Number(db.prepare('INSERT OR IGNORE INTO hafize_daily_improvement_history(started_at,report) VALUES(?,?)').run(entry.startedAt, report(entry)).changes);
      db.exec('DELETE FROM hafize_daily_improvement_history WHERE started_at NOT IN (SELECT started_at FROM hafize_daily_improvement_history ORDER BY started_at DESC LIMIT 14)');
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return { claim: adopted, history: added };
  }
  return { exportAll, adopt };
}
export type DailyImprovementLedger = ReturnType<typeof createDailyImprovementLedger>;
