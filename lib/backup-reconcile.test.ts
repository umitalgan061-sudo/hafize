// Three-way reconciliation of an older second copy (Upstash once its quota returns) with the active
// database and the primary copy. Every scenario runs on local folders and in-memory databases.
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBackupService, decryptSnapshot, folderTarget, MEMORY_DELETION_MARKS_SINCE, type BackupTarget } from './backup.ts';
import { createBackupQuarantine, MAX_QUARANTINE } from './backup-quarantine.ts';
import { openHafizeDb } from './hafize-db.ts';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { createMemoryBackend } from './memory-backend.ts';
import { createRecordTombstones } from './record-tombstones.ts';
import { createTaskResults } from './task-results.ts';

const PASS = 'izole-uzlastirma-anahtari';
type R = { id: string; ownerId: string; name: string; task: string; agentId: string; createdAt: string; lastFiredAt: string | null; trigger: unknown };

function install(target: BackupTarget, clock: { t: number }) {
  const db = openHafizeDb(':memory:');
  const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
  const memory = createMemoryBackend({ db, crypto, now: () => clock.t });
  const ruleList: R[] = [];
  const rules = { all: () => ruleList, adopt: (raw: unknown) => { const r = raw as R; if (!r?.id || ruleList.some((x) => x.id === r.id || (x.ownerId === r.ownerId && x.name === r.name))) return false; ruleList.push({ ...r }); return true; } };
  const tombstones = createRecordTombstones(db, () => clock.t);
  const removeRule = (id: string) => { ruleList.splice(ruleList.findIndex((r) => r.id === id), 1); tombstones.mark('rule', id); };
  const taskResults = createTaskResults({ db, cipherFor: (o) => crypto.forOwner(o), now: () => clock.t });
  const service = createBackupService({ db, memory, imagesDir: mkdtempSync(join(tmpdir(), 'hz-img-')), userSkillsDir: mkdtempSync(join(tmpdir(), 'hz-sk-')), target, passphrase: PASS, includeImages: false, now: () => new Date(clock.t), rules, taskResults, quarantineCipher: (o) => crypto.forOwner(o || '__shared__') });
  return { db, memory, rules, ruleList, removeRule, taskResults, service };
}
const rule = (id: string, ownerId: string, name: string, createdAt: string): R => ({ id, ownerId, name, task: 'Sabah özetini hazırla', agentId: 'hafize', createdAt, lastFiredAt: null, trigger: { kind: 'cron', expression: '0 9 * * *' } });
/** An older install that wrote one copy to its own folder (the "Upstash" copy). */
async function olderCopy(clock: { t: number }, fill: (old: ReturnType<typeof install>) => Promise<void> | void) {
  const dir = mkdtempSync(join(tmpdir(), 'hz-old-'));
  const source = folderTarget(dir);
  const old = install(source, clock);
  await fill(old);
  await old.service.backupNow();
  return { source, name: (await source.list()).at(-1)! };
}
const active = (memory: ReturnType<typeof install>['memory'], owner = 'u1') => memory.list(owner, { namespace: 'private' }).map((m) => m.content).sort();

describe('second-copy reconciliation never writes old records into active memory by itself', () => {
  it('holds missing notes, keeps newer active ones, skips duplicates and known deletions, and a second run changes nothing', async () => {
    const clock = { t: Date.parse('2026-12-01T10:00:00Z') };
    const old = await olderCopy(clock, async ({ memory }) => {
      await memory.put({ ownerId: 'u1', content: 'Yalnızca eski kopyada', id: 'notYalniz' });
      await memory.put({ ownerId: 'u1', content: 'Eski sürüm', id: 'notSurum' });
      await memory.put({ ownerId: 'u1', content: 'Aynı metin', id: 'notKopyaA' });
      await memory.put({ ownerId: 'u1', content: 'Silinen not', id: 'notSilinen' });
      await memory.put({ ownerId: 'u2', content: 'Başka kullanıcının notu', id: 'notU2' });
    });
    clock.t = Date.parse('2026-12-20T10:00:00Z');
    const here = install(folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-'))), clock);
    await here.memory.put({ ownerId: 'u1', content: 'Yeni sürüm', id: 'notSurum' });
    await here.memory.put({ ownerId: 'u1', content: '  aynı   METİN ', id: 'notKopyaB' });
    await here.memory.put({ ownerId: 'u1', content: 'Silinen not', id: 'notSilinen' });
    here.memory.remove('u1', ['notSilinen']);
    const before = active(here.memory);

    const report = await here.service.reconcile(old.name, old.source);
    expect(report.kinds.memory).toMatchObject({ compared: 5, present: 1, duplicate: 1, deleted: 1, unverified: 2 });
    expect(active(here.memory)).toEqual(before);
    expect(here.service.heldFor('u1').map((h) => [h.id, h.decision])).toEqual([['notYalniz', 'unverified']]);
    // Each owner sees only their own held records.
    expect(here.service.heldFor('u2').map((h) => h.id)).toEqual(['notU2']);

    const again = await here.service.reconcile(old.name, old.source);
    expect(again.kinds.memory).toMatchObject({ unverified: 2, alreadyHeld: 2 });
    expect(again.heldTotal).toBe(2);
    expect(active(here.memory)).toEqual(before);
  });

  it('marks a missing note recoverable only when it changed after deletion marks existed, and an older active version as newer', async () => {
    const clock = { t: MEMORY_DELETION_MARKS_SINCE + 3_600_000 };
    const old = await olderCopy(clock, async ({ memory }) => {
      await memory.put({ ownerId: 'u1', content: 'Kayıp ama silinmemiş', id: 'notKayip' });
      await memory.put({ ownerId: 'u1', content: 'Güncellenmiş sürüm', id: 'notGuncel' });
    });
    const here = install(folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-'))), { t: clock.t });
    const hereClock = { t: MEMORY_DELETION_MARKS_SINCE + 60_000 };
    const earlier = install(folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-'))), hereClock);
    await earlier.memory.put({ ownerId: 'u1', content: 'İlk sürüm', id: 'notGuncel' });
    hereClock.t = clock.t + 60_000;
    const report = await earlier.service.reconcile(old.name, old.source);
    expect(report.kinds.memory).toMatchObject({ recoverable: 1, newer: 1 });
    expect(active(earlier.memory)).toEqual(['İlk sürüm']);
    expect(Object.fromEntries(earlier.service.heldFor('u1').map((h) => [h.id, h.decision]))).toEqual({ notKayip: 'recoverable', notGuncel: 'newer' });
    expect(here.service.heldFor('u1')).toEqual([]);
  });

  it('a deletion mark in the old copy never removes an active note here', async () => {
    const clock = { t: Date.parse('2026-12-16T10:00:00Z') };
    const old = await olderCopy(clock, async ({ memory }) => {
      await memory.put({ ownerId: 'u1', content: 'x', id: 'notOrtak' });
      clock.t += 1_000; memory.remove('u1', ['notOrtak']);
    });
    const here = install(folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-'))), clock);
    clock.t -= 5_000;
    await here.memory.put({ ownerId: 'u1', content: 'Burada hâlâ duran not', id: 'notOrtak' });
    clock.t += 60_000;
    const report = await here.service.reconcile(old.name, old.source);
    expect(report.deletionMarks).toEqual({ marked: 0, keptLocal: 1 });
    expect(active(here.memory)).toEqual(['Burada hâlâ duran not']);
  });
});

describe('held records: survive disk wipes, owner decides, deletions win', () => {
  it('travel inside the primary copy and come back held (not active) after the disk is lost', async () => {
    const clock = { t: Date.parse('2026-12-01T10:00:00Z') };
    const old = await olderCopy(clock, async ({ memory }) => { await memory.put({ ownerId: 'u1', content: 'Bekleyen not', id: 'notBekle' }); });
    clock.t = Date.parse('2026-12-20T10:00:00Z');
    const primary = folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-')));
    const a = install(primary, clock);
    await a.memory.put({ ownerId: 'u1', content: 'Aktif not', id: 'notAktif' });
    await a.service.reconcile(old.name, old.source);
    await a.service.backupNow();
    const sent = decryptSnapshot(await primary.get((await primary.list()).at(-1)!), PASS);
    expect(sent.quarantine).toHaveLength(1);
    expect(sent.reconcileReports).toHaveLength(1);
    const fresh = install(primary, clock);
    const restored = await fresh.service.restore();
    expect(restored).toMatchObject({ memories: 1, heldRestored: 1 });
    expect(active(fresh.memory)).toEqual(['Aktif not']);
    expect(fresh.service.heldFor('u1').map((h) => h.id)).toEqual(['notBekle']);
    expect(fresh.service.reconcileStatus().last?.source).toBe('folder');
  });

  it('recover brings one record back for its owner only; a later deletion makes recovery refuse it; discard stays deleted on the next run', async () => {
    const clock = { t: Date.parse('2026-12-01T10:00:00Z') };
    const old = await olderCopy(clock, async ({ memory }) => {
      await memory.put({ ownerId: 'u1', content: 'Geri alınacak', id: 'notGeri' });
      await memory.put({ ownerId: 'u1', content: 'Bırakılacak', id: 'notBirak' });
      await memory.put({ ownerId: 'u1', content: 'Sonra silinecek', id: 'notSonra' });
    });
    clock.t = Date.parse('2026-12-20T10:00:00Z');
    const here = install(folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-'))), clock);
    await here.service.reconcile(old.name, old.source);
    // Another owner cannot see or touch u1's records.
    expect(await here.service.recoverHeld('u2', 'memory', 'notGeri')).toEqual({ outcome: 'not_found' });
    expect(await here.service.recoverHeld('u2', 'memory', 'notGeri', 'u1')).toEqual({ outcome: 'forbidden' });
    expect(here.service.discardHeld('connector:x', 'memory', 'notGeri', 'u1')).toEqual({ outcome: 'forbidden' });
    expect(await here.service.recoverHeld('u1', 'memory', 'notGeri')).toEqual({ outcome: 'recovered' });
    expect(active(here.memory)).toEqual(['Geri alınacak']);
    expect(here.service.discardHeld('u1', 'memory', 'notBirak')).toEqual({ outcome: 'discarded' });
    // A deletion recorded later (e.g. through another copy) wins over a held version.
    here.memory.markTombstonesIfAbsent([{ ownerScope: 'u1', id: 'notSonra', deletedAt: clock.t }]);
    expect(await here.service.recoverHeld('u1', 'memory', 'notSonra')).toEqual({ outcome: 'deleted' });
    const rerun = await here.service.reconcile(old.name, old.source);
    expect(rerun.kinds.memory).toMatchObject({ compared: 3, present: 1, deleted: 2 });
    expect(rerun.heldTotal).toBe(0);
    expect(active(here.memory)).toEqual(['Geri alınacak']);
  });

  it('applies the same rules to scheduled rules and task results', async () => {
    const clock = { t: Date.parse('2026-12-01T10:00:00Z') };
    let resultId = '';
    let deletedResult = '';
    const old = await olderCopy(clock, async ({ rules, taskResults }) => {
      rules.adopt(rule('rule_sabah', 'u1', 'sabah-ozeti', '2026-11-20T08:00:00Z'));
      rules.adopt(rule('rule_silinen', 'u1', 'silinen-gorev', '2026-11-20T08:00:00Z'));
      rules.adopt(rule('rule_ayniad', 'u1', 'haftalik-rapor', '2026-11-20T08:00:00Z'));
      resultId = taskResults.record({ ownerId: 'u1', task: 'Rapor', ok: true, content: 'Sonuç metni' })!;
      deletedResult = taskResults.record({ ownerId: 'u1', task: 'Eski', ok: true, content: 'Silinecek sonuç' })!;
    });
    clock.t = Date.parse('2026-12-20T10:00:00Z');
    const here = install(folderTarget(mkdtempSync(join(tmpdir(), 'hz-gh-'))), clock);
    here.rules.adopt(rule('rule_silinen', 'u1', 'silinen-gorev', '2026-11-20T08:00:00Z'));
    here.removeRule('rule_silinen');
    here.rules.adopt(rule('rule_yeni', 'u1', 'haftalik-rapor', '2026-12-18T08:00:00Z'));
    here.taskResults.adopt({ ownerId: 'u1', id: deletedResult, task: 'Eski', ok: true, content: 'x', createdAt: '2026-12-01T10:00:00Z' });
    here.taskResults.remove('u1', deletedResult);

    const report = await here.service.reconcile(old.name, old.source);
    expect(report.kinds.rule).toMatchObject({ compared: 3, deleted: 1, duplicate: 1, unverified: 1 });
    expect(report.kinds.task_result).toMatchObject({ compared: 2, deleted: 1, unverified: 1 });
    expect(here.ruleList.map((r) => r.id).sort()).toEqual(['rule_yeni']);
    expect(here.taskResults.list('u1')).toEqual([]);
    expect(await here.service.recoverHeld('u1', 'rule', 'rule_sabah')).toEqual({ outcome: 'recovered' });
    expect(await here.service.recoverHeld('u1', 'task_result', resultId)).toEqual({ outcome: 'recovered' });
    expect(here.ruleList.map((r) => r.id).sort()).toEqual(['rule_sabah', 'rule_yeni']);
    expect(here.taskResults.list('u1').map((r) => r.content)).toEqual(['Sonuç metni']);
    expect((await here.service.reconcile(old.name, old.source)).heldTotal).toBe(0);
  });
});

describe('holding area limits', () => {
  it('refuses new entries when full instead of dropping older ones, and keeps payloads encrypted at rest', () => {
    const db = openHafizeDb(':memory:');
    const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
    const q = createBackupQuarantine({ db, cipherFor: (o) => crypto.forOwner(o) });
    const insert = db.prepare("INSERT INTO backup_quarantine (kind, owner_id, id, decision, version, source, snapshot, payload_enc, first_seen, last_seen) VALUES ('memory', 'u1', ?, 'unverified', 1, 'upstash', 's', 'x', 1, 1)");
    for (let i = 0; i < MAX_QUARANTINE; i++) insert.run(`n${i}`);
    expect(q.hold({ kind: 'memory', ownerId: 'u1', id: 'yeni', decision: 'unverified', version: 1, source: 'upstash', snapshot: 's', payload: { content: 'gizli metin' } })).toBe('full');
    expect(q.size()).toBe(MAX_QUARANTINE);
    db.exec('DELETE FROM backup_quarantine');
    expect(q.hold({ kind: 'memory', ownerId: 'u1', id: 'yeni', decision: 'unverified', version: 1, source: 'upstash', snapshot: 's', payload: { content: 'gizli metin' } })).toBe('added');
    const raw = db.prepare('SELECT payload_enc FROM backup_quarantine').get() as { payload_enc: string };
    expect(raw.payload_enc).not.toContain('gizli');
    expect(q.get('memory', 'u1', 'yeni')?.payload).toEqual({ content: 'gizli metin' });
  });
});
