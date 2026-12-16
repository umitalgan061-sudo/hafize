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

it('records nightly health counts, keeps them through the backup ledger and never needs them to run', () => {
  const db = new DatabaseSync(':memory:');
  const fresh = new DatabaseSync(':memory:');
  const counts = { memoryNotes: 12, memoryDuplicates: 2, memoryUnreadable: 0, memoryUnchanged180d: 3, backupAgeHours: 1, backupHeld: 4, schedulesDegraded: true, unreadResults30d: 0 };
  const result = createNativeNightlyMaintenance(db, () => [{passed:true}], () => slot, () => counts).runDue();
  expect(result?.checks).toEqual({ integrity: 'ok', ...counts });
  const copy = createDailyImprovementLedger(db, () => slot).exportAll();
  expect(copy.nativeNightly?.checks).toEqual({ integrity: 'ok', ...counts });
  const dest = createDailyImprovementLedger(fresh, () => slot);
  dest.adopt({ ...copy, nativeNightly: { ...copy.nativeNightly!, checks: { ...counts, integrity: 'ok', memoryNotes: 'x' } } });
  expect(dest.exportAll().nativeNightly).toBeUndefined();
  dest.adopt({ ...copy, nativeNightly: { ...copy.nativeNightly!, checks: { ...counts, integrity: 'ok', note: 'gizli metin' } } });
  expect(dest.exportAll().nativeNightly).toBeUndefined();
  dest.adopt(copy);
  expect(dest.exportAll().nativeNightly?.checks).toEqual({ integrity: 'ok', ...counts });
  // A failing check source never blocks the maintenance itself.
  const other = new DatabaseSync(':memory:');
  const plain = createNativeNightlyMaintenance(other, () => [{passed:true}], () => slot, () => { throw new Error('boom'); }).runDue();
  expect(plain).toEqual({ scheduledAt: slot, ranAt: slot, experts: 1, failedExperts: 0 });
  db.close(); fresh.close(); other.close();
});

it('adds the checks column to a ledger written by an older version', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE hafize_native_maintenance (id INTEGER PRIMARY KEY CHECK(id=1), scheduled_at INTEGER NOT NULL, ran_at INTEGER NOT NULL, experts INTEGER NOT NULL, failed_experts INTEGER NOT NULL)');
  db.prepare('INSERT INTO hafize_native_maintenance VALUES(1,?,?,?,?)').run(slot - day, slot - day, 3, 0);
  const job = createNativeNightlyMaintenance(db, () => [{passed:true}], () => slot);
  expect(job.latest()).toEqual({ scheduledAt: slot - day, ranAt: slot - day, experts: 3, failedExperts: 0 });
  expect(job.runDue()?.scheduledAt).toBe(slot);
  db.close();
});

it('does not acquire a write lock for an already completed slot',()=>{
 const db=new DatabaseSync(':memory:');
 try {
   const run=createNativeNightlyMaintenance(db,()=>[{passed:true}],()=>slot);
   run.runDue();
   db.exec('BEGIN IMMEDIATE');
   expect(run.runDue()).toBeNull();
   db.exec('ROLLBACK');
 } finally { db.close(); }
});
it('catches the 04:00 boundary even when the previous cold-start check spans it',()=>{
 vi.useFakeTimers();
 const db=new DatabaseSync(':memory:');
 try {
   let now=slot-16000;
   const job=createNativeNightlyMaintenance(db,()=>{now=slot+300;return [{passed:true}];},()=>now);
   job.start();
   vi.advanceTimersByTime(15001);
   expect(job.latest()?.scheduledAt).toBe(slot);
   job.stop();
 } finally { vi.useRealTimers();db.close(); }
});
