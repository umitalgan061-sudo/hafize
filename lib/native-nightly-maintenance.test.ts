import { expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { createNativeNightlyMaintenance } from './native-nightly-maintenance.ts';
import { createDailyImprovementLedger } from './daily-improvement-ledger.ts';

const slot = Date.UTC(2026, 11, 14, 1);
const day = 86_400_000;
it('runs only the latest Istanbul slot, including after a long sleep, and preserves its actual start', () => {
  let time = slot - 1;
  const db = new DatabaseSync(':memory:');
  const audit = vi.fn(() => [{passed: true}, {passed: false}]);
  const job = createNativeNightlyMaintenance(db, audit, () => time);
  expect(job.runDue()?.scheduledAt).toBe(slot - day);
  time = slot;
  expect(job.runDue()).toEqual({scheduledAt: slot, ranAt: slot, experts: 2, failedExperts: 1});
  expect(createNativeNightlyMaintenance(db, audit, () => time).runDue()).toBeNull();
  time += 4 * day + 54_000;
  expect(job.runDue()).toMatchObject({scheduledAt: slot + 4 * day, ranAt: time});
  expect(audit).toHaveBeenCalledTimes(3);
  db.close();
});

it('rolls back a failed check and restores only valid newer results from the backup ledger', () => {
  const db = new DatabaseSync(':memory:');
  const fresh = new DatabaseSync(':memory:');
  expect(() => createNativeNightlyMaintenance(db, () => [], () => slot).runDue()).toThrow('NIGHTLY_EMPTY');
  const perform = () => [{passed:true}];
  const result = createNativeNightlyMaintenance(db, perform, () => slot).runDue();
  const copy = createDailyImprovementLedger(db, () => slot).exportAll();
  const dest = createDailyImprovementLedger(fresh, () => slot);
  dest.adopt({...copy, nativeNightly:{...result, ranAt:slot + day}});
  expect(dest.exportAll().nativeNightly).toBeUndefined();
  dest.adopt(copy);
  expect(createNativeNightlyMaintenance(fresh, perform, () => slot).runDue()).toBeNull();
  expect(dest.exportAll().nativeNightly).toEqual(result);
  db.close(); fresh.close();
});

it('arms at the actual boundary, keeps one timer and stops it on shutdown', () => {
  vi.useFakeTimers();
  const db = new DatabaseSync(':memory:');
  try {
    vi.setSystemTime(slot - 500);
    const audit = vi.fn(() => [{passed:true}]);
    const job = createNativeNightlyMaintenance(db, audit);
    job.start(); job.start();
    vi.advanceTimersByTime(499);
    expect(audit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(job.latest()?.ranAt).toBe(slot);
    job.stop();
    vi.advanceTimersByTime(day);
    expect(audit).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); db.close(); }
});
