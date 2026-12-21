import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createBackupService, partitionedUpstashTarget, upstashTarget, UPSTASH_BACKUP_MAX_BYTES, type BackupTarget } from './backup.ts';
import { openHafizeDb } from './hafize-db.ts';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { createMemoryBackend } from './memory-backend.ts';
import { createRuleEngine } from './rule-engine.ts';
import { createTaskResults } from './task-results.ts';

const env = { UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'test' };
function redis() {
  const hashes = new Map<string, Map<string, string>>();
  let down = false;
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (down) return Response.json({ error: 'ERR max requests limit exceeded' }, { status: 400 });
    const [cmd, key, field, value] = JSON.parse(String(init?.body)) as string[];
    const h = hashes.get(key!) ?? new Map<string, string>(); hashes.set(key!, h);
    let result: unknown;
    if (cmd === 'HSET') { h.set(field!, value!); result = 1; }
    else if (cmd === 'HGET') result = h.get(field!) ?? null;
    else if (cmd === 'HKEYS') result = [...h.keys()];
    else if (cmd === 'HDEL') result = h.delete(field!) ? 1 : 0;
    else throw Error('unexpected');
    return Response.json({ result });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, hashes, offline: (v: boolean) => { down = v; } };
}
function install(target: BackupTarget, clock: { t: number }) {
  const db = openHafizeDb(':memory:');
  const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
  const memory = createMemoryBackend({ db, crypto });
  const rows = new Map<string, unknown>();
  const rules = createRuleEngine({ store: { load: () => [], save: (rule) => { rows.set(rule.id, rule); }, remove: (id) => { rows.delete(id); } }, run: async () => {} });
  const taskResults = createTaskResults({ db, cipherFor: (owner) => crypto.forOwner(owner) });
  const service = createBackupService({ db, memory, imagesDir: mkdtempSync(join(tmpdir(), 'hz-img-')), userSkillsDir: mkdtempSync(join(tmpdir(), 'hz-sk-')), target, passphrase: 'otomatik-yedek-anahtari', includeImages: false, rules, taskResults, now: () => new Date(clock.t) });
  return { db, memory, rules, taskResults, service };
}

describe('automatic Upstash backup (audit finding 6)', () => {
  it('survives a wiped disk: memories, rules and task results come back after a restart', async () => {
    const r = redis(), clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const target = upstashTarget({ env, fetchImpl: r.fetchImpl })!;
    const before = install(target, clock);
    expect(await before.service.autoSync(300_000)).toEqual({ restored: null, uploaded: null });
    await before.memory.put({ ownerId: 'u1', content: 'Ümit sabah toplantılarını sevmez.' });
    const rule = before.rules.create('u1', { name: 'sabah-ozeti', trigger: { kind: 'cron', expression: '0 8 * * *' }, task: 'Sabah özeti hazırla', agentId: 'hafize' });
    before.taskResults.record({ ownerId: 'u1', task: 'Hava durumu', ok: true, content: 'Güneşli' });
    const first = await before.service.autoSync(300_000);
    expect(first.uploaded).toMatchObject({ memories: 1, rules: 1, taskResults: 1, target: 'upstash' });
    const stored = [...r.hashes.values()][0]!;
    expect([...stored.values()].join('')).not.toContain('sabah');
    clock.t += 300_000;
    expect((await before.service.autoSync(300_000)).uploaded).toBeNull();

    const after = install(target, clock);
    const restart = await after.service.autoSync(300_000);
    expect(restart.restored).toMatchObject({ memories: 1, rules: 1, taskResults: 1 });
    expect(after.memory.list('u1')[0]?.content).toBe('Ümit sabah toplantılarını sevmez.');
    expect(after.rules.list('u1')[0]).toMatchObject({ id: rule.id, name: 'sabah-ozeti', task: 'Sabah özeti hazırla' });
    expect(after.taskResults.list('u1')[0]).toMatchObject({ task: 'Hava durumu', content: 'Güneşli', ok: true });
  });

  it('never uploads while the copy cannot be read, so a good snapshot is not pushed out', async () => {
    const r = redis(), clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const target = upstashTarget({ env, fetchImpl: r.fetchImpl })!;
    const a = install(target, clock);
    await a.memory.put({ ownerId: 'u1', content: 'Önemli not' });
    await a.service.autoSync(0);
    const fresh = install(target, clock);
    r.offline(true);
    await fresh.memory.put({ ownerId: 'u1', content: 'Kesinti sırasında yeni not' });
    clock.t += 600_000;
    await expect(fresh.service.autoSync(0)).rejects.toMatchObject({ code: 'UPSTASH_BACKUP_QUOTA', status: 507 });
    expect(fresh.service.baselineMerged).toBe(false);
    r.offline(false);
    const recovered = await fresh.service.autoSync(0);
    expect(recovered.restored).toMatchObject({ memories: 1 });
    expect(recovered.uploaded).toMatchObject({ memories: 2 });
    expect(fresh.memory.list('u1').map((m) => m.content).sort()).toEqual(['Kesinti sırasında yeni not', 'Önemli not']);
  });

  it('keeps two snapshots, skips empty disks and refuses an oversized snapshot loudly', async () => {
    const r = redis(), clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const target = upstashTarget({ env, fetchImpl: r.fetchImpl })!;
    expect(target).toMatchObject({ kind: 'upstash', keep: 2, maxBytes: UPSTASH_BACKUP_MAX_BYTES });
    const a = install(target, clock);
    expect((await a.service.autoSync(0)).uploaded).toBeNull();
    for (let i = 0; i < 3; i++) { await a.memory.put({ ownerId: 'u1', content: `Not ${i}` }); clock.t += 60_000; await a.service.autoSync(0); }
    expect((await target.list())).toHaveLength(2);
    const tiny: BackupTarget = { ...target, maxBytes: 10 };
    const b = install(tiny, clock);
    await b.memory.put({ ownerId: 'u1', content: 'x' });
    await expect(b.service.backupNow()).rejects.toMatchObject({ code: 'BACKUP_TOO_LARGE' });
    expect(b.service.lastError).toBe('BACKUP_TOO_LARGE');
  });

  it('is only built for a real Upstash endpoint', () => {
    expect(upstashTarget({ env: {} })).toBeNull();
    expect(upstashTarget({ env: { ...env, UPSTASH_REDIS_REST_URL: 'https://evil.example.com/' } })).toBeNull();
  });
});

describe('backup verification after the quota returns', () => {
  it('reads the first upload back, decrypts it and reports counts only', async () => {
    const r = redis(), clock = { t: Date.parse('2027-01-01T00:05:00Z') };
    const target = upstashTarget({ env, fetchImpl: r.fetchImpl })!;
    const a = install(target, clock);
    expect(a.service.verification).toMatchObject({ state: 'never', restoredAtBoot: false });
    await a.memory.put({ ownerId: 'u1', content: 'Gizli not metni' });
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    await a.service.autoSync(300_000);
    expect(a.service.verification).toMatchObject({ state: 'verified', code: null, counts: { memories: 1 } });
    expect(JSON.stringify(log.mock.calls)).not.toContain('Gizli');
    expect(JSON.stringify(log.mock.calls)).not.toContain('u1');
    // A later upload within a day is not read back again.
    const reads = () => (r.fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(c => String((c[1] as RequestInit).body).startsWith('["HGET"')).length;
    const before = reads();
    await a.memory.put({ ownerId: 'u1', content: 'İkinci not' });clock.t += 300_000;
    await a.service.autoSync(300_000);
    expect(reads()).toBe(before);
    // A restart merges the newest copy back, which also proves it restores.
    const b = install(target, clock);
    await b.service.autoSync(300_000);
    expect(b.service.verification.restoredAtBoot).toBe(true);
  });

  it('reports a copy that cannot be decrypted or is missing, and an owner check changes nothing', async () => {
    const r = redis(), clock = { t: Date.parse('2027-01-01T00:05:00Z') };
    const target = upstashTarget({ env, fetchImpl: r.fetchImpl })!;
    const a = install(target, clock);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(await a.service.verifyLatest()).toMatchObject({ state: 'unreadable', code: 'BACKUP_NOT_FOUND' });
    await a.memory.put({ ownerId: 'u1', content: 'Not' });
    await a.service.autoSync(300_000);
    const stored = [...r.hashes.values()][0]!;
    const name = [...stored.keys()][0]!;
    const snapshot = stored.get(name);
    expect(await a.service.verifyLatest()).toMatchObject({ state: 'verified' });
    stored.set(name, Buffer.from('bozuk').toString('base64'));
    expect(await a.service.verifyLatest()).toMatchObject({ state: 'unreadable', code: 'BACKUP_FORMAT_INVALID' });
    stored.set(name, snapshot!);
    r.offline(true);
    expect(await a.service.verifyLatest()).toMatchObject({ state: 'unreadable', code: 'UPSTASH_BACKUP_QUOTA' });
    expect(stored.get(name)).toBe(snapshot);
  });
});


describe('two-account Upstash backup partition',()=>{
 it('writes new snapshots to Redis #2 and retains read/list access to old Redis #1 snapshots',async()=>{
  const primaryRedis=redis(),secondaryRedis=redis();
  const primary=upstashTarget({env,fetchImpl:primaryRedis.fetchImpl})!;
  const secondary=upstashTarget({
   env:{...env,UPSTASH_REDIS_REST_URL_2:undefined,UPSTASH_REDIS_REST_TOKEN_2:undefined,
    UPSTASH_REDIS_REST_URL:'https://secondary.upstash.io',UPSTASH_REDIS_REST_TOKEN:'secondary-token'},
   fetchImpl:secondaryRedis.fetchImpl
  })!;
  const oldName='hafize-backup-2026-12-20T10-00-00.hzb';
  const newName='hafize-backup-2026-12-21T10-00-00.hzb';
  await primary.put(oldName,Buffer.from('legacy snapshot'));
  const target=partitionedUpstashTarget(primary,secondary);
  await target.put(newName,Buffer.from('new snapshot'));
  expect(await target.list()).toEqual([oldName,newName]);
  expect((await target.get(oldName)).toString()).toBe('legacy snapshot');
  expect((await target.get(newName)).toString()).toBe('new snapshot');
  expect([...primaryRedis.hashes.values()][0]?.has(newName)).toBe(false);
  expect([...secondaryRedis.hashes.values()][0]?.has(newName)).toBe(true);
 });

 it('does not fall back to the primary when a new secondary backup write fails',async()=>{
  const primaryRedis=redis();
  const primary=upstashTarget({env,fetchImpl:primaryRedis.fetchImpl})!;
  const secondary:BackupTarget={kind:'upstash',put:async()=>{throw new Error('secondary unavailable');},get:async()=>{throw new Error('not found');},list:async()=>[],remove:async()=>{}};
  const target=partitionedUpstashTarget(primary,secondary);
  await expect(target.put('hafize-backup-2026-12-21T10-00-00.hzb',Buffer.from('snapshot'))).rejects.toThrow('secondary unavailable');
  expect(primaryRedis.fetchImpl).not.toHaveBeenCalled();
 });
});


it('fails closed rather than treating an unreachable legacy database as an empty backup history',async()=>{
 const primaryRedis=redis(),secondaryRedis=redis();
 const primary=upstashTarget({env,fetchImpl:primaryRedis.fetchImpl})!;
 const secondary=upstashTarget({
  env:{UPSTASH_REDIS_REST_URL:'https://secondary.upstash.io',UPSTASH_REDIS_REST_TOKEN:'secondary-token'},
  fetchImpl:secondaryRedis.fetchImpl
 })!;
 const target=partitionedUpstashTarget(primary,secondary);
 primaryRedis.offline(true);
 await expect(target.list()).rejects.toMatchObject({code:'UPSTASH_BACKUP_QUOTA',status:507});
});


describe('secondary Upstash backup when the legacy account quota is exhausted',()=>{
 it('continues using Redis #2 when GitHub is the authoritative recovery primary',async()=>{
  const primaryRedis=redis(),secondaryRedis=redis();
  const legacy=upstashTarget({env,fetchImpl:primaryRedis.fetchImpl})!;
  const secondary=upstashTarget({
   env:{UPSTASH_REDIS_REST_URL:'https://secondary.upstash.io',UPSTASH_REDIS_REST_TOKEN:'secondary-token'},
   fetchImpl:secondaryRedis.fetchImpl
  })!;
  primaryRedis.offline(true);
  const target=partitionedUpstashTarget(legacy,secondary,{allowSecondaryOnlyOnPrimaryReadFailure:true});
  expect(await target.list()).toEqual([]);
  const name='hafize-backup-2026-12-21T12-00-00.hzb';
  await target.put(name,Buffer.from('encrypted snapshot'));
  expect(await target.list()).toEqual([name]);
  expect(await target.get(name)).toEqual(Buffer.from('encrypted snapshot'));
  const legacyCommands=primaryRedis.fetchImpl.mock.calls.map((call)=>JSON.parse(String(call[1]?.body))[0]);
  expect(legacyCommands).toEqual(['HKEYS','HKEYS']); // read-only legacy listing attempts; never writes to Redis #1
  expect(secondaryRedis.fetchImpl).toHaveBeenCalled();
 });

 it('still fails closed when no independent GitHub recovery primary exists',async()=>{
  const primaryRedis=redis(),secondaryRedis=redis();
  const legacy=upstashTarget({env,fetchImpl:primaryRedis.fetchImpl})!;
  const secondary=upstashTarget({
   env:{UPSTASH_REDIS_REST_URL:'https://secondary.upstash.io',UPSTASH_REDIS_REST_TOKEN:'secondary-token'},
   fetchImpl:secondaryRedis.fetchImpl
  })!;
  primaryRedis.offline(true);
  const target=partitionedUpstashTarget(legacy,secondary);
  await expect(target.list()).rejects.toMatchObject({code:'UPSTASH_BACKUP_QUOTA',status:507});
 });
});
