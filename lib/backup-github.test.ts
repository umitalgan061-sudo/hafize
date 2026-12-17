import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createBackupService, decryptSnapshot, publicBackupProof, publicBackupState, replicatedTarget, upstashTarget, type BackupTarget } from './backup.ts';
import { githubTarget } from './backup-github.ts';
import { redactSecrets, REDACTED, secretValues } from './backup-redact.ts';
import { openHafizeDb } from './hafize-db.ts';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { createMemoryBackend } from './memory-backend.ts';

const TOKEN = 'github_pat_backuponly_0123456789';
const env = { HAFIZE_BACKUP_GITHUB_REPO: 'umit/hafize-yedek', HAFIZE_BACKUP_GITHUB_TOKEN: TOKEN };

/** In-memory GitHub git database: blobs, trees, commits and refs, as the REST git API exposes them. */
function fakeGithub({ repo = { private: true, visibility: 'private', full_name: 'umit/hafize-yedek', permissions: { admin: true, push: true, pull: true } } as Record<string, unknown>, empty = false, scopes = null as string | null } = {}) {
  const blobs = new Map<string, string>(), trees = new Map<string, Array<{ path: string; sha: string }>>(), commits = new Map<string, { tree: string; parents: string[] }>(), refs = new Map<string, string>();
  const sha = (x: string) => createHash('sha1').update(x).digest('hex');
  let down = false; const seen: string[] = [];
  const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (down) throw new TypeError('network');
    const auth = (init?.headers as Record<string, string>).Authorization;
    if (auth !== `Bearer ${TOKEN}`) return Response.json({}, { status: 401 });
    const path = new URL(String(url)).pathname.replace('/repos/umit/hafize-yedek', '');
    const method = init?.method ?? 'GET'; seen.push(`${method} ${path}`);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (method === 'GET' && path === '') return Response.json(repo, scopes === null ? {} : { headers: { 'x-oauth-scopes': scopes } });
    if (method === 'POST' && path === '/git/blobs') { if (empty) return Response.json({}, { status: 409 }); const s = sha(body.content); blobs.set(s, body.content); return Response.json({ sha: s }, { status: 201 }); }
    if (method === 'POST' && path === '/git/trees') { const s = sha(JSON.stringify(body.tree)); trees.set(s, body.tree); return Response.json({ sha: s }, { status: 201 }); }
    if (method === 'POST' && path === '/git/commits') { const s = sha(JSON.stringify(body) + Math.random()); commits.set(s, { tree: body.tree, parents: body.parents }); return Response.json({ sha: s }, { status: 201 }); }
    const ref = /^\/git\/refs\/heads\/(.+)$/.exec(path)?.[1];
    const readRef = /^\/git\/ref\/heads\/(.+)$/.exec(path)?.[1];
    if (readRef && method === 'GET') { const head = refs.get(decodeURIComponent(readRef)); return head ? Response.json({object:{sha:head}}) : Response.json({}, {status:404}); }
    const commitOf = /^\/git\/commits\/(\w+)$/.exec(path)?.[1];
    if (commitOf && method === 'GET') { const commit=commits.get(commitOf); return commit ? Response.json({tree:{sha:commit.tree}}) : Response.json({}, {status:404}); }
    if (ref && method === 'PATCH') { if (!refs.has(ref) || (body.force === false && !commits.get(body.sha)?.parents.includes(refs.get(ref)!))) return Response.json({}, { status: 422 }); refs.set(ref, body.sha); return Response.json({}, { status: 200 }); }
    if (ref && method === 'DELETE') { refs.delete(ref); return new Response(null, { status: 204 }); }
    if (method === 'POST' && path === '/git/refs') { const name=body.ref.replace('refs/heads/', ''); if(refs.has(name))return Response.json({}, {status:422}); refs.set(name, body.sha); return Response.json({}, { status: 201 }); }
    const treeOf = /^\/git\/trees\/(.+)$/.exec(path)?.[1];
    if (treeOf && method === 'GET') { if (empty) return Response.json({}, { status: 409 }); const head = refs.get(decodeURIComponent(treeOf)); const entries = trees.get(treeOf) ?? (head ? trees.get(commits.get(head)!.tree) : undefined); if (!entries) return Response.json({}, { status: 404 }); return Response.json({ tree: entries.map((e) => ({ ...e, type: 'blob', mode: '100644' })) }); }
    const blob = /^\/git\/blobs\/(\w+)$/.exec(path)?.[1];
    if (blob && method === 'GET') return Response.json({ content: blobs.get(blob)!.replace(/(.{60})/g, '$1\n'), encoding: 'base64' });
    return Response.json({}, { status: 404 });
  });
  const branchFiles = () => { const head = refs.get('hafize-backups'); return head ? trees.get(commits.get(head)!.tree)!.map((e) => e.path) : []; };
  return { fetchImpl: fetchImpl as unknown as typeof fetch, refs, commits, blobs, branchFiles, seen, offline: (v: boolean) => { down = v; } };
}
function install(target: BackupTarget, clock: { t: number }, secrets: readonly string[] = [], automatic = false) {
  const db = openHafizeDb(':memory:');
  const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
  const memory = createMemoryBackend({ db, crypto });
  const service = createBackupService({ db, memory, imagesDir: mkdtempSync(join(tmpdir(), 'hz-img-')), userSkillsDir: mkdtempSync(join(tmpdir(), 'hz-sk-')), target, passphrase: 'otomatik-yedek-anahtari', includeImages: false, now: () => new Date(clock.t), secrets, automatic, checkEveryMs: 600_000 });
  return { db, memory, service };
}
const name = (t: number) => `hafize-backup-${new Date(t).toISOString().replace(/[:.]/g, '-').slice(0, 19)}.hzb`;

describe('GitHub backup target: refuses unsafe settings before sending anything', () => {
  it('accepts the owner\'s fine-grained token although the repository reports the owner\'s admin role', async () => {
    const gh = fakeGithub({ scopes: '' });
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    await target.put(name(Date.parse('2026-12-15T10:00:00Z')), Buffer.from('x'));
    expect(gh.branchFiles()).toHaveLength(1);
  });
  it('refuses a classic personal access token before any request', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env: { ...env, HAFIZE_BACKUP_GITHUB_TOKEN: 'ghp_' + 'a'.repeat(36) }, fetchImpl: gh.fetchImpl })!;
    await expect(target.list()).rejects.toMatchObject({ code: 'BACKUP_GITHUB_TOKEN_TOO_BROAD' });
    expect(gh.seen).toEqual([]);
  });
  it('needs both a repository and its own token', () => {
    expect(githubTarget({ env: {} })).toBeNull();
    expect(githubTarget({ env: { HAFIZE_BACKUP_GITHUB_REPO: 'umit/hafize-yedek' } })).toBeNull();
    expect(githubTarget({ env: { ...env, HAFIZE_BACKUP_GITHUB_REPO: 'https://github.com/umit/x' } })).toBeNull();
  });
  it.each([
    ['public repository', { repo: { private: false, visibility: 'public', permissions: { admin: false, push: true } } }, {}, 'BACKUP_GITHUB_REPO_NOT_PRIVATE'],
    ['classic token with an account-wide repo scope', { scopes: 'read:user, repo' }, {}, 'BACKUP_GITHUB_TOKEN_TOO_BROAD'],
    ['classic token with an admin scope', { scopes: 'admin:org' }, {}, 'BACKUP_GITHUB_TOKEN_TOO_BROAD'],
    ['source repository', {}, { HAFIZE_SOURCE_REPO: 'umit/hafize-yedek' }, 'BACKUP_GITHUB_REPO_IS_SOURCE'],
    ['token shared with the code agent', {}, { GITHUB_TOKEN: TOKEN }, 'BACKUP_GITHUB_TOKEN_SHARED'],
    ['repository without a first commit', { empty: true }, {}, 'BACKUP_GITHUB_REPO_EMPTY']
  ])('%s', async (_label, fake, extraEnv, code) => {
    const gh = fakeGithub(fake as Parameters<typeof fakeGithub>[0]);
    const target = githubTarget({ env: { ...env, ...extraEnv }, fetchImpl: gh.fetchImpl })!;
    await expect(target.put(name(Date.parse('2026-12-14T10:00:00Z')), Buffer.from('x'))).rejects.toMatchObject({ code });
    expect(gh.seen.filter((x) => x.startsWith('POST /git/commits'))).toEqual([]);
  });
});

describe('GitHub backup target: storage and history', () => {
  it('keeps seven snapshots on one parentless commit, so removed ones leave the branch history', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const { memory, service } = install(target, clock);
    for (let i = 0; i < 9; i++) { await memory.put({ ownerId: 'u1', content: `not ${i}` }); clock.t += 600_000; await service.backupNow(); }
    const files = gh.branchFiles();
    expect(files).toHaveLength(7);
    expect(files[0]).toBe(name(Date.parse('2026-12-14T10:30:00Z')));
    expect(gh.commits.get(gh.refs.get('hafize-backups')!)!.parents).toEqual([]);
    expect(service.verification.state).toBe('verified');
    expect([...gh.blobs.values()].map((b) => Buffer.from(b, 'base64').toString('latin1')).join('')).not.toContain('not 8');
  });
  it('survives a wiped disk through the GitHub copy and never uploads a server secret (memory already refuses credential shapes)', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const secrets = secretValues({ ...env, HAFIZE_ADMIN_PASSWORD: 'kahverengi-dag-yolu-2026', PORT: '10000' });
    const before = install(target, clock, secrets);
    await before.memory.put({ ownerId: 'u1', content: 'Ümit sabah toplantılarını sevmez.' });
    await before.memory.put({ ownerId: 'u1', content: 'Yönetici parolası kahverengi-dag-yolu-2026 diye not etmiştim' });
    const first = await before.service.autoSync(600_000);
    expect(first.uploaded).toMatchObject({ memories: 2, target: 'github', redactedSecrets: 1 });
    const stored = decryptSnapshot(await target.get(gh.branchFiles()[0]!), 'otomatik-yedek-anahtari');
    expect(JSON.stringify(stored)).not.toContain('kahverengi-dag-yolu');
    expect(JSON.stringify(stored)).toContain(REDACTED);
    const after = install(target, clock);
    expect((await after.service.autoSync(600_000)).restored).toMatchObject({ memories: 2 });
    expect(after.memory.list('u1', { namespace: 'private' }).map((m) => m.content)).toContain('Ümit sabah toplantılarını sevmez.');
  });
  it('a GitHub outage fails visibly and uploads nothing until the copy can be read', async () => {
    const gh = fakeGithub(); gh.offline(true);
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const { memory, service } = install(target, clock);
    await memory.put({ ownerId: 'u1', content: 'kayıt' });
    await expect(service.autoSync(600_000)).rejects.toMatchObject({ code: 'BACKUP_GITHUB_UNAVAILABLE' });
    expect(service.health.lastError).toBe('BACKUP_GITHUB_UNAVAILABLE');
    gh.offline(false);
    expect((await service.autoSync(600_000)).uploaded).toMatchObject({ memories: 1 });
    expect(service.health.lastError).toBeNull();
  });
});

describe('GitHub primary with Upstash second copy (reconciliation after the quota returns)', () => {
  function redis() {
    const h = new Map<string, string>(); let down = true; let writes = 0;
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      if (down) return Response.json({ error: 'ERR max requests limit exceeded' }, { status: 400 });
      const [cmd, , field, value] = JSON.parse(String(init?.body)) as string[];
      if (cmd === 'HSET') { writes++; h.set(field!, value!); return Response.json({ result: 1 }); }
      if (cmd === 'HGET') return Response.json({ result: h.get(field!) ?? null });
      if (cmd === 'HKEYS') return Response.json({ result: [...h.keys()] });
      if (cmd === 'HDEL') return Response.json({ result: h.delete(field!) ? 1 : 0 });
      throw Error('unexpected');
    });
    return { fetchImpl: fetchImpl as unknown as typeof fetch, h, online: () => { down = false; }, writes: () => writes };
  }
  it('writes nothing to Upstash until its older records are merged, then keeps both copies', async () => {
    const r = redis(), gh = fakeGithub();
    const clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const upstash = upstashTarget({ env: { UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'test' }, fetchImpl: r.fetchImpl })!;
    // A note that only the older Upstash copy holds (written before the quota ran out).
    const old = install(upstash, clock); r.online();
    await old.memory.put({ ownerId: 'u1', content: 'Yalnızca Upstash kopyasında olan not' });
    await old.service.backupNow();
    const upstashOnly = [...r.h.keys()];
    const down = redis(); // a second view of the same store, still over quota
    for (const [k, v] of r.h) down.h.set(k, v);
    const offlineUpstash = upstashTarget({ env: { UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'test' }, fetchImpl: down.fetchImpl })!;
    const target = replicatedTarget(githubTarget({ env, fetchImpl: gh.fetchImpl })!, [offlineUpstash], () => new Date(clock.t));
    const { memory, service } = install(target, clock);
    await memory.put({ ownerId: 'u1', content: 'Yeni not' });
    clock.t += 600_000;
    expect((await service.autoSync(600_000)).uploaded).toMatchObject({ memories: 1, target: 'replicated' });
    expect(down.writes()).toBe(0);
    expect(service.health.replicas).toMatchObject([{ kind: 'github', state: 'ok', merged: true }, { kind: 'upstash', state: 'waiting', merged: false }]);
    down.online(); clock.t += 600_000;
    const next = await service.autoSync(600_000);
    // The older copy is compared, not imported: its note waits for the owner, outside active memory.
    expect(next.restored).toBeNull();
    expect(memory.list('u1', { namespace: 'private' }).map((m) => m.content)).toEqual(['Yeni not']);
    expect(service.health.reconcile).toMatchObject({ heldTotal: 1, held: { memory: { unverified: 1 } }, last: { source: 'upstash', kinds: { memory: { compared: 1, unverified: 1 } } } });
    expect(service.heldFor('u1')).toEqual([expect.objectContaining({ kind: 'memory', decision: 'unverified', preview: 'Yalnızca Upstash kopyasında olan not' })]);
    expect(next.uploaded).toMatchObject({ memories: 1 });
    expect(down.writes()).toBe(1);
    expect([...down.h.keys()]).toContain(upstashOnly[0]);
    expect(service.health.replicas).toMatchObject([{ state: 'ok' }, { kind: 'upstash', state: 'ok', merged: true }]);
    expect(gh.branchFiles()).toHaveLength(2);
  });
  it('seeds an empty recovered replica without another primary commit', async () => {
    const gh = fakeGithub(), down = redis();
    const clock = { t: Date.parse('2026-12-14T10:00:00Z') };
    const primary = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const secondary = upstashTarget({ env: { UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'test' }, fetchImpl: down.fetchImpl })!;
    const target = replicatedTarget(primary, [secondary], () => new Date(clock.t));
    const { service, memory } = install(target, clock);
    await memory.put({ownerId:'u1',content:'İki kopya için kayıt'});
    const first = await service.autoSync(600_000);
    expect(first.uploaded).toBeTruthy();
    const count = gh.commits.size;
    down.online(); clock.t += 600_000;
    const [one, two] = await Promise.all([service.autoSync(600_000), service.autoSync(600_000)]);
    expect(one).toEqual(two);
    expect(one.uploaded).toBeNull();
    expect(down.writes()).toBe(1);
    expect(gh.commits.size).toBe(count);
    expect(await secondary.get(String(first.uploaded!.name))).toEqual(await primary.get(String(first.uploaded!.name)));
    clock.t += 600_000;
    await service.autoSync(600_000);
    expect(down.writes()).toBe(1);
  });
  it('a note deleted since the older Upstash copy stays deleted when that copy becomes readable again', async () => {
    const r = redis(), gh = fakeGithub();
    const clock = { t: Date.parse('2026-12-01T10:00:00Z') };
    const upstash = upstashTarget({ env: { UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'test' }, fetchImpl: r.fetchImpl })!;
    const old = install(upstash, clock); r.online();
    await old.memory.put({ ownerId: 'u1', content: 'Silinecek eski not', id: 'notEski1' });
    await old.memory.put({ ownerId: 'u1', content: 'Kalacak eski not', id: 'notEski2' });
    await old.service.backupNow();
    const down = redis();
    for (const [k, v] of r.h) down.h.set(k, v);
    const offlineUpstash = upstashTarget({ env: { UPSTASH_REDIS_REST_URL: 'https://test.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'test' }, fetchImpl: down.fetchImpl })!;
    clock.t = Date.parse('2026-12-15T10:00:00Z');
    const target = replicatedTarget(githubTarget({ env, fetchImpl: gh.fetchImpl })!, [offlineUpstash], () => new Date(clock.t));
    const { memory, service } = install(target, clock);
    await memory.put({ ownerId: 'u1', content: 'Silinecek eski not', id: 'notEski1' });
    clock.t += 60_000;
    expect(memory.remove('u1', ['notEski1'])).toBe(1);
    clock.t += 600_000;
    expect((await service.autoSync(600_000)).uploaded).toMatchObject({ memories: 0 });
    const sent = decryptSnapshot(await githubTarget({ env, fetchImpl: gh.fetchImpl })!.get(gh.branchFiles().at(-1)!), 'otomatik-yedek-anahtari');
    expect(sent.memoryTombstones).toEqual([{ ownerScope: 'u1', id: 'notEski1', deletedAt: expect.any(Number) }]);
    expect(JSON.stringify(sent.memoryTombstones)).not.toContain('Silinecek');
    // The quota returns on 1 January: the old copy is merged, the deleted note stays deleted.
    down.online(); clock.t += 600_000;
    const next = await service.autoSync(600_000);
    expect(next.restored).toBeNull();
    expect(service.health.reconcile.last?.kinds.memory).toMatchObject({ compared: 2, deleted: 1, unverified: 1 });
    expect(memory.list('u1', { namespace: 'private' })).toEqual([]);
    // The deleted note is not even held; the other one waits for the owner.
    expect(service.heldFor('u1').map((h) => h.id)).toEqual(['notEski2']);
  });
});

describe('deleted notes stay deleted across backups', () => {
  it('restoring an older snapshot does not bring back a note deleted later, and its tombstone travels to a fresh install', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'özel not', id: 'notOzel1' });
    await a.service.autoSync(600_000);
    const older = gh.branchFiles()[0]!;
    clock.t += 60_000;
    a.memory.remove('u1', ['notOzel1']);
    await a.memory.put({ ownerId: 'u1', content: 'başka not' });
    clock.t += 600_000;
    await a.service.autoSync(600_000);
    expect((await a.service.restore(older)).keptDeleted).toBe(1);
    expect(a.memory.get('u1', 'notOzel1')).toBeNull();
    // A wiped disk merges the newest copy and learns the deletion; the older copy then restores nothing deleted.
    clock.t += 60_000;
    const b = install(target, clock, [], true);
    await b.service.autoSync(600_000);
    expect(b.memory.tombstones().map((t) => t.id)).toEqual(['notOzel1']);
    expect((await b.service.restore(older)).keptDeleted).toBe(1);
    expect(b.memory.list('u1', { namespace: 'private' }).map((m) => m.content)).toEqual(['başka not']);
  });
  it('saving the note again ends its deletion; expiry and a full purge also leave tombstones', async () => {
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const { memory } = install(githubTarget({ env, fetchImpl: fakeGithub().fetchImpl })!, clock);
    await memory.put({ ownerId: 'u1', content: 'geri alınan not', id: 'notGeri1' });
    memory.remove('u1', ['notGeri1']);
    expect(memory.isDeleted('u1', 'private', 'notGeri1', new Date(clock.t).toISOString())).toBe(true);
    await memory.put({ ownerId: 'u1', content: 'geri alınan not', id: 'notGeri1' });
    expect(memory.isDeleted('u1', 'private', 'notGeri1', new Date(clock.t).toISOString())).toBe(false);
    await memory.put({ ownerId: 'u1', content: 'süreli not', id: 'notSure1', ttlMs: 1_000 });
    clock.t += 5_000;
    memory.pruneExpired();
    memory.purge('u1');
    expect(memory.tombstones().map((t) => t.id).sort()).toEqual(['notGeri1', 'notSure1']);
    // A restore that replaces a note with a newer copy is not a deletion.
    expect(memory.adoptTombstones([{ ownerScope: 'u1', id: 'kötü id!', deletedAt: 1 }, 'x', null])).toBe(0);
  });
});

describe('failure scenarios, simulated (no real quota is spent)', () => {
  /** Wraps the fake so selected calls answer like GitHub does when a token expires or a limit is hit. */
  function failing(gh: ReturnType<typeof fakeGithub>, answer: () => Response | null) {
    return (async (url: unknown, init?: RequestInit) => answer() ?? gh.fetchImpl(url as string, init)) as unknown as typeof fetch;
  }
  it.each([
    ['expired or revoked token (401)', () => Response.json({ message: 'Bad credentials' }, { status: 401 }), 'BACKUP_GITHUB_AUTH'],
    ['token without write access (403)', () => Response.json({}, { status: 403, headers: { 'x-ratelimit-remaining': '4000' } }), 'BACKUP_GITHUB_AUTH'],
    ['secondary rate limit (429)', () => Response.json({}, { status: 429 }), 'BACKUP_GITHUB_RATE_LIMITED'],
    ['hourly quota used up (403, remaining 0)', () => Response.json({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }), 'BACKUP_GITHUB_RATE_LIMITED'],
    ['GitHub server error (502)', () => new Response('bad gateway', { status: 502 }), 'BACKUP_GITHUB_UNAVAILABLE']
  ])('%s: fails with a fixed code, uploads nothing, recovers when GitHub answers again', async (_label, response, code) => {
    const gh = fakeGithub(); let broken = true;
    const target = githubTarget({ env, fetchImpl: failing(gh, () => broken ? response() : null) })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const { memory, service } = install(target, clock, [], true);
    await memory.put({ ownerId: 'u1', content: 'kayıt' });
    await expect(service.autoSync(600_000)).rejects.toMatchObject({ code });
    expect(gh.branchFiles()).toEqual([]);
    expect(service.health).toMatchObject({ lastError: code, lastCheckOutcome: 'failed', lastSuccessAt: null });
    expect(publicBackupState(service)).toBe('error');
    expect(JSON.stringify(service.health)).not.toContain(TOKEN);
    broken = false; clock.t += 600_000;
    expect((await service.autoSync(600_000)).uploaded).toMatchObject({ memories: 1 });
    expect(service.health).toMatchObject({ lastError: null, lastCheckOutcome: 'uploaded', lastSuccessAt: new Date(clock.t).toISOString(), nextCheckAt: new Date(clock.t + 600_000).toISOString() });
  });
  it('a corrupted or truncated copy is refused, reported, and leaves local data untouched', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'sağlam not' });
    await a.service.autoSync(600_000);
    const [sha, content] = [...gh.blobs][0]!;
    const bytes = Buffer.from(content, 'base64');
    // Ciphertext only: the magic header, then salt, IV and tag; no readable note text.
    expect(bytes.subarray(0, 4).toString()).toBe('HZB1');
    expect(bytes.toString('latin1')).not.toContain('sağlam');
    const flipped = Buffer.from(bytes); flipped[flipped.length - 1]! ^= 0xff;
    gh.blobs.set(sha, flipped.toString('base64'));
    expect(await a.service.verifyLatest()).toMatchObject({ state: 'unreadable', code: 'BACKUP_DECRYPT_FAILED' });
    const b = install(target, clock, [], true);
    await b.memory.put({ ownerId: 'u1', content: 'yerel not' });
    await expect(b.service.restore()).rejects.toMatchObject({ code: 'BACKUP_DECRYPT_FAILED' });
    expect(b.memory.list('u1', { namespace: 'private' }).map((m) => m.content)).toEqual(['yerel not']);
    gh.blobs.set(sha, bytes.subarray(0, 20).toString('base64'));
    expect(await a.service.verifyLatest()).toMatchObject({ state: 'unreadable', code: 'BACKUP_FORMAT_INVALID' });
    // A corrupt newest copy stops the automatic cycle before any upload, so it cannot be replaced by a partial one unseen.
    await expect(b.service.autoSync(600_000)).rejects.toMatchObject({ code: 'BACKUP_FORMAT_INVALID' });
    expect(gh.branchFiles()).toHaveLength(1);
  });
  it('public proof word: verified after the first upload is read back, restored after a restart merge', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const first = install(target, clock, [], true);
    expect(publicBackupProof(first.service)).toBe('none');
    await first.memory.put({ ownerId: 'u1', content: 'kanıt notu' });
    await first.service.autoSync(600_000);
    expect(publicBackupProof(first.service)).toBe('verified');
    clock.t += 60_000;
    const restarted = install(target, clock, [], true);
    await restarted.service.autoSync(600_000);
    expect(restarted.service.verification.restoredAtBoot).toBe(true);
    expect(['restored', 'verified']).toContain(publicBackupProof(restarted.service));
    expect(publicBackupProof(null)).toBe('none');
  });
  it('a wrong key cannot open a copy', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'gizli not' });
    await a.service.autoSync(600_000);
    expect(() => decryptSnapshot(Buffer.from([...gh.blobs.values()][0]!, 'base64'), 'baska-bir-anahtar')).toThrow(expect.objectContaining({ code: 'BACKUP_DECRYPT_FAILED' }));
  });
  it('"back up now" on a freshly wiped disk merges the GitHub copy first and never uploads an empty snapshot', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const before = install(target, clock, [], true);
    await before.memory.put({ ownerId: 'u1', content: 'uyku öncesi not' });
    await before.service.autoSync(600_000);
    // Render restart: empty disk, and the owner presses the button before the timer runs.
    clock.t += 60_000;
    const wiped = install(target, clock, [], true);
    const first = await wiped.service.syncNow();
    expect(first.restored).toMatchObject({ memories: 1 });
    expect(first.outcome).toBe('uploaded');
    expect(gh.branchFiles()).toHaveLength(2);
    expect(decryptSnapshot(await target.get(gh.branchFiles().at(-1)!), 'otomatik-yedek-anahtari').memories).toHaveLength(1);
    expect(await wiped.service.syncNow()).toMatchObject({ outcome: 'unchanged', uploaded: null });
    // A disk that is empty and has nothing on GitHub uploads nothing at all.
    const gh2 = fakeGithub();
    const empty = install(githubTarget({ env, fetchImpl: gh2.fetchImpl })!, clock, [], true);
    expect(await empty.service.syncNow()).toMatchObject({ outcome: 'empty', uploaded: null });
    expect(gh2.branchFiles()).toEqual([]);
    expect(empty.service.health).toMatchObject({ lastCheckOutcome: 'empty', lastSuccessAt: null });
    expect(publicBackupState(empty.service)).toBe('empty');
    expect(publicBackupState(wiped.service)).toBe('ok');
    expect(publicBackupState(null)).toBe('off');
  });
  it('after a restart the last successful backup comes from the repository, not from process memory', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'not' });
    await a.service.autoSync(600_000);
    clock.t += 3_600_000;
    // Reading works, writing is rate limited: the restart still knows the 10:00 copy exists.
    const readOnly = githubTarget({ env, fetchImpl: (async (url: unknown, init?: RequestInit) => init?.method === 'POST' ? Response.json({}, { status: 429 }) : gh.fetchImpl(url as string, init)) as unknown as typeof fetch })!;
    const b = install(readOnly, clock, [], true);
    expect(b.service.health.lastSuccessAt).toBeNull();
    await expect(b.service.autoSync(600_000)).rejects.toMatchObject({ code: 'BACKUP_GITHUB_RATE_LIMITED' });
    expect(b.memory.list('u1', { namespace: 'private' })).toHaveLength(1);
    expect(b.service.health).toMatchObject({ lastSuccessAt: '2026-12-15T10:00:00.000Z', lastUploadAt: null, lastCheckOutcome: 'failed', lastError: 'BACKUP_GITHUB_RATE_LIMITED' });
  });
});

describe('backup before the server stops (Render SIGTERM)', () => {
  it('uploads a note saved after the last timer run, so a deploy or sleep does not lose it', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'ilk not' });
    await a.service.autoSync(600_000);
    expect(gh.branchFiles()).toHaveLength(1);
    clock.t += 120_000;
    await a.memory.put({ ownerId: 'u1', content: 'yeniden başlatmadan hemen önce kaydedilen not' });
    expect(await a.service.flushBeforeExit(5_000)).toBe('uploaded');
    expect(gh.branchFiles()).toHaveLength(2);
    // The next process on a wiped disk gets both notes back.
    clock.t += 60_000;
    const b = install(target, clock, [], true);
    await b.service.autoSync(600_000);
    expect(b.memory.list('u1', { namespace: 'private' }).map((m) => m.content).sort()).toEqual(['ilk not', 'yeniden başlatmadan hemen önce kaydedilen not']);
    // Nothing new: no upload.
    expect(await b.service.flushBeforeExit(5_000)).toBe('unchanged');
  });
  it('does nothing before the boot merge and never uploads an empty disk', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'not' });
    expect(await a.service.flushBeforeExit(5_000)).toBe('skipped');
    expect(gh.seen.filter((x) => x.startsWith('POST'))).toEqual([]);
    const gh2 = fakeGithub();
    const empty = install(githubTarget({ env, fetchImpl: gh2.fetchImpl })!, clock, [], true);
    await empty.service.autoSync(600_000);
    expect(await empty.service.flushBeforeExit(5_000)).toBe('empty');
    expect(gh2.branchFiles()).toEqual([]);
  });
  it('gives up after its time limit when GitHub hangs, and reports a failure instead of throwing', async () => {
    const gh = fakeGithub();
    const target = githubTarget({ env, fetchImpl: gh.fetchImpl })!;
    const clock = { t: Date.parse('2026-12-15T10:00:00Z') };
    const a = install(target, clock, [], true);
    await a.memory.put({ ownerId: 'u1', content: 'not' });
    await a.service.autoSync(600_000);
    await a.memory.put({ ownerId: 'u1', content: 'ikinci not' });
    let hang = false;
    const hanging = { ...target, put: (n: string, d: Buffer) => hang ? new Promise<void>(() => {}) : target.put(n, d) } as BackupTarget;
    const h = install(hanging, clock, [], true);
    await h.service.autoSync(600_000);
    hang = true;
    await h.memory.put({ ownerId: 'u1', content: 'askıda kalan yükleme' });
    const started = Date.now();
    expect(await h.service.flushBeforeExit(200)).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(2_000);
    gh.offline(true);
    expect(await a.service.flushBeforeExit(5_000)).toBe('failed');
  });
});

describe('secret redaction', () => {
  it('replaces server secrets and credential shapes, leaves ordinary text', () => {
    const secrets = secretValues({ HAFIZE_MASTER_KEY: 'a'.repeat(64), SHORT_TOKEN: 'abc', HAFIZE_SITE: 'https://example.org/long-url' });
    expect(secrets).toEqual(['a'.repeat(64)]);
    const { value, redacted } = redactSecrets({ m: ['x' + 'a'.repeat(64), 'sk-proj-abcdefghijklmnopqrstuvwx', 'Merhaba dünya', '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'] }, secrets);
    expect(redacted).toBe(3);
    expect(value.m).toEqual(['x' + REDACTED, REDACTED, 'Merhaba dünya', REDACTED]);
  });
});

describe('private GitHub emergency control storage', () => {
  const pass = 'synthetic-control-passphrase';
  it('uses an isolated append-only ref and survives new process / disk loss without changing snapshots', async () => {
    const gh = fakeGithub();
    const target = githubTarget({env,fetchImpl:gh.fetchImpl})!;
    const snapshot = name(Date.parse('2026-12-15T10:00:00Z'));
    await target.put(snapshot,Buffer.from('snapshot'));
    const snapshotHead=gh.refs.get('hafize-backups');
    const store=target.emergencyStore(pass);
    expect(await store.read()).toBeNull();
    const stop=await store.write(null,1234);
    const fresh=githubTarget({env,fetchImpl:gh.fetchImpl})!.emergencyStore(pass);
    expect(await fresh.read()).toEqual(stop);
    const released=await fresh.write(stop.revision,null);
    expect(await store.read()).toEqual(released);
    expect(gh.commits.get(released.revision)?.parents).toEqual([stop.revision]);
    expect(gh.refs.get('hafize-backups')).toBe(snapshotHead);
    expect(await target.list()).toEqual([snapshot]);
    expect([...gh.blobs.values()].map(v=>Buffer.from(v,'base64').toString('utf8')).join('')).not.toContain('engagedAt');
  });
  it('rejects stale releases and unreadable / unsafe control records', async () => {
    const gh=fakeGithub(),store=githubTarget({env,fetchImpl:gh.fetchImpl})!.emergencyStore(pass);
    const initial=await store.write(null,1000);
    const newer=await store.write(initial.revision,2000);
    await expect(store.write(initial.revision,null)).rejects.toMatchObject({code:'EMERGENCY_CLOUD_CONFLICT'});
    expect(await store.read()).toEqual(newer);
    await expect(githubTarget({env,fetchImpl:gh.fetchImpl})!.emergencyStore('another-passphrase').read()).rejects.toMatchObject({code:'BACKUP_DECRYPT_FAILED'});
    gh.offline(true);
    await expect(store.read()).rejects.toMatchObject({code:'BACKUP_GITHUB_UNAVAILABLE'});
    const unsafe=fakeGithub({repo:{private:false,visibility:'public'}});
    await expect(githubTarget({env,fetchImpl:unsafe.fetchImpl})!.emergencyStore(pass).write(null,1)).rejects.toMatchObject({code:'BACKUP_GITHUB_REPO_NOT_PRIVATE'});
    expect(unsafe.seen.some(x=>x.startsWith('POST'))).toBe(false);
  });
});
