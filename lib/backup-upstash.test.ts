import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createBackupService, upstashTarget, UPSTASH_BACKUP_MAX_BYTES, type BackupTarget } from './backup.ts';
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
    await expect(fresh.service.autoSync(0)).rejects.toMatchObject({ code: 'UPSTASH_BACKUP_UNAVAILABLE' });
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
