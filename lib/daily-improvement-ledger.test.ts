import { createNativeNightlyMaintenance } from './native-nightly-maintenance.ts';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBackupService, folderTarget } from './backup.ts';
import { createDailyImprovement, DAY_MS } from './daily-improvement.ts';
import { createDailyImprovementLedger } from './daily-improvement-ledger.ts';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { openHafizeDb } from './hafize-db.ts';
import { createMemoryBackend } from './memory-backend.ts';

const T0 = Date.UTC(2026, 11, 14, 1, 0, 0);
const cycle = (db: ReturnType<typeof openHafizeDb>, now: () => number) => createDailyImprovement({ db, lab: null, expertHealth: () => [], now });

describe('daily improvement ledger', () => {
  it('a restored start keeps the 24-hour budget after a disk wipe', async () => {
    let clock = T0;
    const before = openHafizeDb(':memory:');
    expect(await cycle(before, () => clock).tick()).toMatchObject({ state: 'completed' });
    const exported = createDailyImprovementLedger(before, () => clock).exportAll();
    expect(exported.claim).toMatchObject({ startedAt: T0, state: 'completed' });
    expect(exported.history).toHaveLength(1);

    clock = T0 + 3 * 60 * 60_000;
    const wiped = openHafizeDb(':memory:');
    expect(createDailyImprovementLedger(wiped, () => clock).adopt(exported)).toEqual({ claim: true, history: 1 });
    const after = cycle(wiped, () => clock);
    expect(await after.tick()).toBeNull();
    expect(after.status()).toMatchObject({ nextDueAt: new Date(T0 + DAY_MS).toISOString(), report: { state: 'completed', warnings: ['RESTORED_FROM_BACKUP'] } });
    expect(after.status().history).toHaveLength(1);
    clock = T0 + DAY_MS;
    expect(await after.tick()).toMatchObject({ state: 'completed' });
  });

  it('never replaces a newer local start and refuses future, stale or malformed entries', () => {
    const clock = T0 + DAY_MS;
    const db = openHafizeDb(':memory:');
    const ledger = createDailyImprovementLedger(db, () => clock);
    const entry = (startedAt: number) => ({ startedAt, finishedAt: null, state: 'completed', testedModels: [], deepTestedModels: [], specialists: [], changes: [] });
    expect(ledger.adopt({ claim: entry(clock - 60_000), history: [] }).claim).toBe(true);
    expect(ledger.adopt({ claim: entry(clock - 2 * 60 * 60_000), history: [] }).claim).toBe(false);
    expect(ledger.adopt({ claim: entry(clock + DAY_MS), history: [] }).claim).toBe(false);
    expect(ledger.adopt({ claim: entry(clock - 40 * DAY_MS), history: [] }).claim).toBe(false);
    expect(ledger.adopt({ claim: { ...entry(clock), state: 'hacked' }, history: [{ startedAt: 'x' }] })).toEqual({ claim: false, history: 0 });
    expect(ledger.adopt({ claim: { ...entry(clock), testedModels: [42] }, history: null })).toEqual({ claim: false, history: 0 });
    expect(ledger.exportAll().claim?.startedAt).toBe(clock - 60_000);
  });

  it('a copy taken mid-cycle restores as interrupted, not as running', () => {
    const db = openHafizeDb(':memory:');
    createDailyImprovementLedger(db, () => T0 + 60_000).adopt({ claim: { startedAt: T0, finishedAt: null, state: 'running', testedModels: ['m/a'], deepTestedModels: [], specialists: [], changes: [] }, history: [] });
    expect(cycle(db, () => T0 + 60_000).status().report).toMatchObject({ state: 'partial', error: 'DAILY_INTERRUPTED_BEFORE_REPORT', testedModels: ['m/a'] });
  });

  it('travels inside the encrypted backup and is adopted on restore', async () => {
    const target = folderTarget(mkdtempSync(join(tmpdir(), 'hafize-daily-ledger-')));
    const make = () => {
      const db = openHafizeDb(':memory:');
      const memory = createMemoryBackend({ db, crypto: createEnvelopeCrypto({ db, masterKey: randomBytes(32) }) });
      const service = createBackupService({ db, memory, imagesDir: mkdtempSync(join(tmpdir(), 'hz-img-')), userSkillsDir: mkdtempSync(join(tmpdir(), 'hz-sk-')), target, passphrase: 'yedek-parolasi-1', now: () => new Date(T0 + 60_000), dailyImprovement: createDailyImprovementLedger(db, () => T0 + 60_000) });
      return { db, memory, service };
    };
    const source = make();
    await cycle(source.db, () => T0).tick();
    const audit = () => [{passed: true}];
    const nightlyReport = createNativeNightlyMaintenance(source.db, audit, () => T0).runDue();
    // Even a maintenance-only database must survive cold-start automatic reconciliation.
    const [first, concurrent] = await Promise.all([source.service.autoSync(300_000), source.service.autoSync(300_000)]);
    expect(first.uploaded).toMatchObject({ memories: 0, rules: 0, taskResults: 0 });
    expect(first).toEqual(concurrent);
    const fresh = make();
    expect((await fresh.service.restore()).dailyImprovement).toEqual({ claim: true, history: 1 });
    const nightly = createNativeNightlyMaintenance(fresh.db, audit, () => T0 + 60_000);
    expect(nightly.latest()).toEqual(nightlyReport);
    expect(nightly.runDue()).toBeNull();
    expect(await cycle(fresh.db, () => T0 + 60_000).tick()).toBeNull();
  });
});
