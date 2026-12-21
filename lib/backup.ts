// Encrypted snapshots of everything the server keeps for the user (memories, generated images,
// user skills, orchestrator runs) to a user-chosen place: a local or cloud-synced folder (OneDrive,
// Google Drive, iCloud Drive, NAS share) or a WebDAV server (Nextcloud, NAS). Snapshots are gzip +
// AES-256-GCM with a key derived from HAFIZE_BACKUP_PASSPHRASE (scrypt). Restore merges per record,
// last writer wins, so restoring an older snapshot never overwrites newer notes.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { readUpstashReply } from './upstash-rest-guard.ts';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import {REPLAY_SAFE,MAX_RUN_INSTRUCTIONS,ORCHESTRATOR_MAX_STEPS,ORCHESTRATOR_MAX_WALL_MS,ORCHESTRATOR_MAX_TOOL_CALLS,type RunState} from './orchestrator.ts';
import {validatePlan} from './task-plan.ts';
import type { MemoryBackend } from './memory-backend.ts';
import { redactSecrets } from './backup-redact.ts';
import { createRecordTombstones } from './record-tombstones.ts';
import { createBackupQuarantine, type QuarantineDecision, type QuarantineKind, type ReconcileReport } from './backup-quarantine.ts';

const MAGIC = Buffer.from('HZB1');
const MAX_IMAGE_BYTES = 200 * 1024 * 1024;
const KEEP_SNAPSHOTS = 14;
/** From these times on every deletion leaves a mark (notes since #1514, rules and task results
 * since the release that added their marks). A record from an older copy that is missing here and
 * has no mark is only "recoverable" when it changed after this time; anything older might have
 * been deleted before marks existed, so it is held as "unverified". */
export const MEMORY_DELETION_MARKS_SINCE = Date.parse('2026-12-15T22:00:00Z');
export const RECORD_DELETION_MARKS_SINCE = Date.parse('2026-12-16T06:00:00Z');
const DELETION_MARKS_KEEP_MS = 400 * 24 * 60 * 60_000;
type QuarantineCipher = { encrypt(plain: string): string; decrypt(sealed: string): string };
const plainCipher: QuarantineCipher = { encrypt: (v) => Buffer.from(v, 'utf8').toString('base64'), decrypt: (v) => Buffer.from(v, 'base64').toString('utf8') };

export class BackupError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.name = 'BackupError'; this.code = code; this.status = status; }
}

export function encryptSnapshot(data: unknown, passphrase: string): Buffer {
  if (!passphrase || passphrase.length < 8) throw new BackupError('BACKUP_PASSPHRASE_TOO_SHORT');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(data), 'utf8'))), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function decryptSnapshot(buffer: Buffer, passphrase: string): Record<string, unknown> {
  if (buffer.length < 48 || !buffer.subarray(0, 4).equals(MAGIC)) throw new BackupError('BACKUP_FORMAT_INVALID');
  const salt = buffer.subarray(4, 20);
  const iv = buffer.subarray(20, 32);
  const tag = buffer.subarray(32, 48);
  try {
    const key = scryptSync(passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(MAGIC);
    decipher.setAuthTag(tag);
    return JSON.parse(gunzipSync(Buffer.concat([decipher.update(buffer.subarray(48)), decipher.final()]),{maxOutputLength:320*1024*1024}).toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new BackupError('BACKUP_DECRYPT_FAILED', 403);
  }
}

export interface BackupTarget {
  readonly kind: 'folder' | 'webdav' | 'upstash' | 'github' | 'replicated';
  /** Largest snapshot the target accepts; bigger snapshots fail loudly instead of being cut. */
  readonly maxBytes?: number;
  /** How many snapshots to keep on the target. */
  readonly keep?: number;
  put(name: string, data: Buffer): Promise<void>;
  get(name: string): Promise<Buffer>;
  list(): Promise<string[]>;
  remove(name: string): Promise<void>;
}

export function folderTarget(dir: string): BackupTarget {
  return {
    kind: 'folder',
    async put(name, data) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, basename(name)), data); },
    async get(name) { return readFileSync(join(dir, basename(name))); },
    async list() { return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.hzb')).sort() : []; },
    async remove(name) { rmSync(join(dir, basename(name)), { force: true }); }
  };
}

export function webdavTarget({ url, username = '', password = '', fetchImpl = globalThis.fetch }: { readonly url: string; readonly username?: string; readonly password?: string; readonly fetchImpl?: typeof fetch }): BackupTarget {
  if (!/^https:\/\//.test(url)) throw new BackupError('WEBDAV_HTTPS_REQUIRED');
  const base = url.endsWith('/') ? url : `${url}/`;
  const headers: Record<string, string> = username ? { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` } : {};
  const request = async (method: string, name: string, body?: Buffer, extra: Record<string, string> = {}) => {
    const response = await fetchImpl(base + encodeURIComponent(basename(name)), { method, headers: { ...headers, ...extra }, ...(body ? { body: new Uint8Array(body) } : {}), signal: AbortSignal.timeout(60_000) });
    if (!response.ok && !(method === 'DELETE' && response.status === 404)) throw new BackupError(`WEBDAV_${method}_FAILED`, 502);
    return response;
  };
  return {
    kind: 'webdav',
    async put(name, data) { await request('PUT', name, data, { 'Content-Type': 'application/octet-stream' }); },
    async get(name) { return Buffer.from(await (await request('GET', name)).arrayBuffer()); },
    async list() {
      const response = await fetchImpl(base, { method: 'PROPFIND', headers: { ...headers, Depth: '1' }, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new BackupError('WEBDAV_LIST_FAILED', 502);
      return [...(await response.text()).matchAll(/<(?:\w+:)?href>([^<]+)<\/(?:\w+:)?href>/gi)].map((match) => decodeURIComponent(match[1]!.split('/').filter(Boolean).pop() || '')).filter((name) => name.endsWith('.hzb')).sort();
    },
    async remove(name) { await request('DELETE', name); }
  };
}

/** Automatic snapshot target on the Upstash Redis the server already uses (audit finding 6):
 * Render Free wipes the SQLite file on every sleep, so memories, rules and task results need a
 * copy elsewhere. One hash key holds the newest two snapshots (base64). The snapshot is already
 * encrypted with the backup passphrase before it gets here. Calls go through the shared Upstash
 * circuit, so a quota outage pauses backups instead of hammering Upstash. */
export const UPSTASH_BACKUP_MAX_BYTES = 700 * 1024;
export function upstashTarget({ env, fetchImpl = globalThis.fetch }: { readonly env: Record<string, string | undefined>; readonly fetchImpl?: typeof fetch }): BackupTarget | null {
  let endpoint: URL;
  try { endpoint = new URL(env.UPSTASH_REDIS_REST_URL || ''); } catch { return null; }
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';
  if (endpoint.protocol !== 'https:' || !/^[a-z0-9-]+\.upstash\.io$/i.test(endpoint.hostname) || endpoint.port || endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !token || token.length > 4096) return null;
  const namespace = /^[a-z0-9-]{1,40}$/.test(env.HAFIZE_BACKUP_UPSTASH_NAMESPACE || '') ? env.HAFIZE_BACKUP_UPSTASH_NAMESPACE! : 'default';
  const key = `hafize:backup:v1:{${namespace}}`;
  async function cmd(args: (string | number)[]): Promise<unknown> {
    let response: Response;
    try { response = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(20_000) }); }
    catch { throw new BackupError('UPSTASH_BACKUP_UNAVAILABLE', 503); }
    const { data, pressure } = await readUpstashReply(response);
    // Preserve provider pressure as an actionable state. In particular, a free-plan
    // command quota is not a transient network failure and must not be retried as one.
    if (pressure === 'quota') throw new BackupError('UPSTASH_BACKUP_QUOTA', 507);
    if (pressure === 'auth') throw new BackupError('UPSTASH_BACKUP_AUTH', 503);
    if (pressure === 'rate_limit') throw new BackupError('UPSTASH_BACKUP_RATE_LIMIT', 429);
    if (!response.ok || !data || typeof data !== 'object' || (data as { error?: unknown }).error || !Object.hasOwn(data, 'result')) throw new BackupError('UPSTASH_BACKUP_UNAVAILABLE', 503);
    return (data as { result: unknown }).result;
  }
  const valid = (name: string) => snapshotTime(name) !== null;
  return {
    kind: 'upstash', maxBytes: UPSTASH_BACKUP_MAX_BYTES, keep: 2,
    async put(name, data) { if (!valid(name)) throw new BackupError('BACKUP_NAME_INVALID'); await cmd(['HSET', key, name, data.toString('base64')]); },
    async get(name) { const raw = await cmd(['HGET', key, basename(name)]); if (typeof raw !== 'string') throw new BackupError('BACKUP_NOT_FOUND', 404); return Buffer.from(raw, 'base64'); },
    async list() { const raw = await cmd(['HKEYS', key]); return Array.isArray(raw) ? raw.filter((name): name is string => typeof name === 'string' && valid(name)).sort() : []; },
    async remove(name) { await cmd(['HDEL', key, basename(name)]); }
  };
}

/**
 * A logical Upstash backup target split across two independent databases.
 * New snapshots are written only to the secondary database; the primary remains
 * readable for snapshots created before the split. Lists merge both indexes.
 */
export function partitionedUpstashTarget(
 primary:BackupTarget|null,
 secondary:BackupTarget,
 options:{readonly allowSecondaryOnlyOnPrimaryReadFailure?:boolean}={}
):BackupTarget{
 return {
  kind:'upstash',
  maxBytes:secondary.maxBytes,
  keep:secondary.keep,
  async put(name,data){await secondary.put(name,data);},
  async get(name){
   try{return await secondary.get(name);}
   catch(secondaryError){
    if(!primary)throw secondaryError;
    try{return await primary.get(name);}
    catch(primaryError){throw primaryError??secondaryError;}
   }
  },
  async list(){
   const sources=await Promise.allSettled([...(primary?[primary.list()]:[]),secondary.list()]);
   const secondaryResult=sources[primary?1:0]!;
   if(secondaryResult.status==='rejected')throw secondaryResult.reason;
   if(primary){
    const legacyResult=sources[0]!;
    if(legacyResult.status==='rejected'){
     // When GitHub is configured as the authoritative primary backup, it has
     // already been reconciled by replicatedTarget before this replica is listed.
     // A quota-exhausted legacy Redis must not block Redis #2 from becoming the
     // active replica. Its records are left untouched; get(name) can still try
     // the legacy store when a caller knows an old snapshot name.
     if(!options.allowSecondaryOnlyOnPrimaryReadFailure)throw legacyResult.reason;
     return [...new Set(secondaryResult.value)].sort();
    }
    return [...new Set([...legacyResult.value,...secondaryResult.value])].sort();
   }
   return [...new Set(secondaryResult.value)].sort();
  },
  async remove(name){
   const tasks=[...(primary?[primary.remove(name)]:[]),secondary.remove(name)];
   await Promise.all(tasks);
  }
 };
}

export type ReplicaHealth = {
  readonly kind: BackupTarget['kind'];
  /** waiting: its newest snapshot is not merged yet, so nothing is written to it (an upload would push out records not yet merged). */
  readonly state: 'unknown' | 'ok' | 'failed' | 'waiting';
  readonly code: string | null; readonly at: string | null; readonly merged: boolean; readonly lastOkAt: string | null;
};
export type ReplicatedTarget = BackupTarget & {
  readonly replicas: readonly BackupTarget[];
  health(): ReplicaHealth[];
  retryPending(minIntervalMs: number): Promise<void>;
  /** Called after a replica's newest snapshot was merged into the local database. */
  markMerged(index: number): void;
  note(index: number, code: string | null): void;
};
/** Writes every snapshot to the primary (must succeed) and to each secondary that is reachable and
 * already reconciled. Each replica keeps its own number of snapshots. A failing secondary never
 * fails the backup; its state is shown in the admin centre. */
export function replicatedTarget(primary: BackupTarget, secondaries: readonly BackupTarget[], now: () => Date = () => new Date()): ReplicatedTarget {
  const replicas = [primary, ...secondaries];
  const health: ReplicaHealth[] = replicas.map((r) => ({ kind: r.kind, state: 'unknown', code: null, at: null, merged: false, lastOkAt: null }));
  // A secondary that is not reconciled yet reads as waiting, with the reason it could not be read.
  const note = (i: number, code: string | null) => {
    const at = now().toISOString();
    const state = code && i > 0 && !health[i]!.merged ? 'waiting' : code ? 'failed' : 'ok';
    health[i] = { ...health[i]!, state, code, at, lastOkAt: code ? health[i]!.lastOkAt : at };
  };
  const codeOf = (error: unknown) => error instanceof BackupError ? error.code : 'BACKUP_FAILED';
  async function prune(r: BackupTarget) {
    const all = await r.list();
    for (const old of all.slice(0, Math.max(0, all.length - (r.keep ?? KEEP_SNAPSHOTS)))) await r.remove(old).catch(() => {});
  }
  const pending = new Set<number>();
  let latest: { name: string } | null = null;
  let lastAttempt = -Infinity;
  async function copySecondary(i: number, snapshot: { name: string }, data: Buffer) {
    const r = replicas[i]!;
    if (!health[i]!.merged || latest !== snapshot) return;
    if (r.maxBytes && data.length > r.maxBytes) { pending.delete(i); note(i, 'BACKUP_TOO_LARGE'); return; }
    try {
      await r.put(snapshot.name, data);
      if (latest !== snapshot) return;
      await prune(r);
      if (latest === snapshot) { pending.delete(i); note(i, null); }
    } catch (error) { if (latest === snapshot) note(i, codeOf(error)); }
  }
  return {
    kind: 'replicated', replicas, maxBytes: primary.maxBytes, keep: Number.MAX_SAFE_INTEGER,
    health: () => health.map((h) => ({ ...h })),
    markMerged(i) { if (health[i]) health[i] = { ...health[i]!, merged: true }; },
    note(i, code) { note(i, code); },
    async put(name, data) {
      try { await primary.put(name, data); await prune(primary); note(0, null); } catch (error) { note(0, codeOf(error)); throw error; }
      const snapshot = latest = { name };
      lastAttempt = now().getTime();
      for (let i = 1; i < replicas.length; i++) {
        pending.add(i);
        if (health[i]!.merged) await copySecondary(i, snapshot, data);
        else if (!health[i]!.code) note(i, 'BACKUP_RECONCILE_PENDING');
      }
    },
    async retryPending(minIntervalMs) {
      const snapshot = latest;
      const ready = [...pending].filter(i => health[i]!.merged);
      if (!snapshot || !ready.length || now().getTime() - lastAttempt < minIntervalMs) return;
      lastAttempt = now().getTime();
      let data: Buffer;
      try { data = await primary.get(snapshot.name); }
      catch (error) { if (latest === snapshot) for (const i of ready) note(i, codeOf(error)); return; }
      for (const i of ready) await copySecondary(i, snapshot, data);
    },
    async get(name) {
      let last: unknown = new BackupError('BACKUP_NOT_FOUND', 404);
      for (const r of replicas) { try { return await r.get(name); } catch (error) { last = error; } }
      throw last;
    },
    async list() {
      const names = new Set<string>();
      try { for (const n of await primary.list()) names.add(n); } catch (error) { note(0, codeOf(error)); throw error; }
      for (const [offset, r] of secondaries.entries()) { try { for (const n of await r.list()) names.add(n); } catch (error) { note(offset + 1, codeOf(error)); } }
      return [...names].sort();
    },
    // Each replica prunes itself on put; the service-level prune never removes anything here.
    async remove() {}
  };
}
const isReplicated = (t: BackupTarget | null): t is ReplicatedTarget => Boolean(t && t.kind === 'replicated' && 'replicas' in t);

export const BACKUP_VERIFY_EVERY_MS = 24 * 60 * 60_000;
export type BackupVerification = {
  /** never: no upload or check yet (e.g. Upstash quota closed); verified: read back, decrypted and identical. */
  readonly state: 'never' | 'verified' | 'mismatch' | 'unreadable';
  readonly at: string | null; readonly name: string | null; readonly code: string | null;
  readonly counts: Record<string, number> | null;
  /** The newest snapshot was merged back at start-up, which is itself a working restore. */
  readonly restoredAtBoot: boolean;
};

/** Creation time encoded in a snapshot name, or null for a name this service did not write. */
export function snapshotTime(name: string | undefined): number | null {
  const match = /^hafize-backup-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.hzb$/.exec(name ?? '');
  if (!match) return null;
  const time = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`);
  return Number.isNaN(time) ? null : time;
}

type RuleBackup = { all(): ReadonlyArray<{ readonly id: string; readonly ownerId: string; readonly name: string }>; adopt(rule: unknown): boolean };
type ResultBackup = { exportAll(limit?: number): readonly unknown[]; adopt(result: unknown): boolean };
type DailyBackup = { exportAll(): unknown; adopt(value: unknown): { claim: boolean; history: number } };
export type BackupCheckOutcome = 'uploaded' | 'unchanged' | 'empty' | 'too_soon' | 'failed';
export function createBackupService({ db, memory, imagesDir, userSkillsDir, target, passphrase, now = () => new Date(), includeImages = true, rules, taskResults, dailyImprovement, verifyEveryMs = BACKUP_VERIFY_EVERY_MS, secrets = [], automatic = false, checkEveryMs = null, quarantineCipher }: {
  readonly db: DatabaseSync; readonly memory: MemoryBackend; readonly imagesDir: string; readonly userSkillsDir: string;
  readonly target: BackupTarget | null; readonly passphrase: string; readonly now?: () => Date;
  /** Images already have their own durable store on Upstash; leave them out of small targets. */
  readonly includeImages?: boolean; readonly rules?: RuleBackup; readonly taskResults?: ResultBackup;
  /** When the daily self-improvement cycle last started, so a disk wipe does not run it twice a day. */
  readonly dailyImprovement?: DailyBackup;
  /** How often an upload is read back and decrypted to prove it can be restored. */
  readonly verifyEveryMs?: number;
  /** The server's own secret values; any copy of them in user data is replaced before encryption. */
  readonly secrets?: readonly string[];
  /** Automatic targets (Upstash, GitHub) merge the newest copy before any upload; a manual upload uses the same path. */
  readonly automatic?: boolean;
  /** How often the server's timer checks for changes, so the admin centre can show the next check. */
  readonly checkEveryMs?: number | null;
  /** Encrypts records held from an older second copy with their owner's key. */
  readonly quarantineCipher?: (ownerId: string) => QuarantineCipher;
}) {
  const recordTombstones = createRecordTombstones(db, () => now().getTime());
  const quarantine = createBackupQuarantine({ db, cipherFor: quarantineCipher ?? (() => plainCipher), now: () => now().getTime() });
  let lastRedacted = 0;
  let lastResult: Record<string, unknown> | null = null;
  let lastError: string | null = null;
  let lastFingerprint = '';
  let lastUploadAt = -Infinity;
  let lastVerifyAt = -Infinity;
  // Newest snapshot time seen on the target (read during the start-up merge), so a restart does not
  // show "no backup yet" while the repository already holds one.
  let latestRemoteAt: number | null = null;
  let lastCheck: { at: number; outcome: BackupCheckOutcome } | null = null;
  const checked = (outcome: BackupCheckOutcome) => { lastCheck = { at: now().getTime(), outcome }; };
  let verification: BackupVerification = { state: 'never', at: null, name: null, code: null, counts: null, restoredAtBoot: false };
  const counts = (snapshot: Record<string, unknown>) => Object.fromEntries(['memories', 'rules', 'taskResults', 'orchestratorRuns', 'skills', 'images'].map(k => [k, Array.isArray(snapshot[k]) ? (snapshot[k] as unknown[]).length : 0]));
  function record(next: Omit<BackupVerification, 'at' | 'restoredAtBoot'>) {
    verification = { ...next, at: now().toISOString(), restoredAtBoot: verification.restoredAtBoot };
    // Counts and codes only: never names of owners, memory text or keys.
    console.info(JSON.stringify({ event: 'hafize.backup.verify', state: verification.state, code: verification.code, target: target?.kind ?? null, counts: verification.counts }));
    return verification;
  }
  /** Reads a snapshot back from the target, decrypts it and compares it with what was sent. Changes nothing. */
  async function verify(name: string, expected: string | null) {
    lastVerifyAt = now().getTime();
    let decoded: Record<string, unknown>;
    try { decoded = decryptSnapshot(await target!.get(name), passphrase); }
    catch (error) { return record({ state: 'unreadable', name, code: error instanceof BackupError ? error.code : 'BACKUP_VERIFY_FAILED', counts: null }); }
    if (decoded.format !== 'hafize-backup/v1') return record({ state: 'mismatch', name, code: 'BACKUP_FORMAT_INVALID', counts: null });
    const same = expected === null || fingerprint(decoded as ReturnType<typeof collect>) === expected;
    return record({ state: same ? 'verified' : 'mismatch', name, code: same ? null : 'BACKUP_CONTENT_MISMATCH', counts: counts(decoded) });
  }
  /** Owner-triggered check of the newest snapshot: one list and one read on the target. */
  async function verifyLatest() {
    if (!target || !passphrase) throw new BackupError('BACKUP_TARGET_NOT_CONFIGURED', 503);
    let latest: string | undefined;
    try { latest = (await target.list()).at(-1); }
    catch (error) { return record({ state: 'unreadable', name: null, code: error instanceof BackupError ? error.code : 'BACKUP_VERIFY_FAILED', counts: null }); }
    if (!latest) return record({ state: 'unreadable', name: null, code: 'BACKUP_NOT_FOUND', counts: null });
    return verify(latest, null);
  }

  function collect() {
    const owners = (db.prepare("SELECT DISTINCT owner_id FROM memories WHERE owner_id NOT LIKE '\\_\\_%' ESCAPE '\\'").all() as Array<{ owner_id: string }>).map((row) => row.owner_id);
    const memories = owners.flatMap((ownerId) => memory.list(ownerId, { namespace: 'private', limit: 5_000 }).map((record) => ({ ownerId, ...record })));
    const shared = memory.list('', { namespace: 'shared', limit: 5_000 }).map((record) => ({ ownerId: '', ...record }));
    let imageBytes = 0;
    const images = !includeImages ? [] : (db.prepare('SELECT * FROM images ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).flatMap((row) => {
      const file = readdirSync(imagesDir).find((name) => name.startsWith(String(row.id)));
      if (!file) return [];
      const size = statSync(join(imagesDir, file)).size;
      if (imageBytes + size > MAX_IMAGE_BYTES) return [];
      imageBytes += size;
      return [{ ...row, file, data: readFileSync(join(imagesDir, file)).toString('base64') }];
    });
    const skills = existsSync(userSkillsDir) ? readdirSync(userSkillsDir).filter((name) => /\.(json|js)$/.test(name)).map((name) => ({ name, content: readFileSync(join(userSkillsDir, name), 'utf8') })) : [];
    const runs = db.prepare('SELECT id, owner_id, trace_id, goal, status, state, created_at, updated_at FROM orchestrator_runs ORDER BY updated_at DESC LIMIT 200').all();
    const ruleRows = rules ? [...rules.all()] : [];
    const resultRows = taskResults ? [...taskResults.exportAll(2_000)] : [];
    const clean = redactSecrets({ memories: [...memories, ...shared], memoryTombstones: memory.tombstones(), recordTombstones: recordTombstones.exportAll(), quarantine: quarantine.exportAll(), reconcileReports: quarantine.reports(20), skills, orchestratorRuns: runs as unknown[], rules: ruleRows, taskResults: resultRows, ...(dailyImprovement ? { dailyImprovement: dailyImprovement.exportAll() } : {}) }, secrets);
    lastRedacted = clean.redacted;
    return { format: 'hafize-backup/v1', createdAt: now().toISOString(), images, ...clean.value };
  }
  // The same content gives the same fingerprint whatever the time it was collected.
  const fingerprint = (snapshot: ReturnType<typeof collect>) => createHash('sha256').update(JSON.stringify({ ...snapshot, createdAt: '' })).digest('hex');

  async function backupNow(collected?: ReturnType<typeof collect>) {
    if (!target) throw new BackupError('BACKUP_TARGET_NOT_CONFIGURED', 503);
    const snapshot = collected ?? collect();
    const name = `hafize-backup-${now().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.hzb`;
    const data = encryptSnapshot(snapshot, passphrase);
    try {
      if (target.maxBytes && data.length > target.maxBytes) throw new BackupError('BACKUP_TOO_LARGE', 507);
      await target.put(name, data);
      const all = await target.list();
      for (const old of all.slice(0, Math.max(0, all.length - (target.keep ?? KEEP_SNAPSHOTS)))) await target.remove(old).catch(() => {});
    } catch (error) { lastError = error instanceof BackupError ? error.code : 'BACKUP_FAILED'; throw error; }
    lastError = null; lastFingerprint = fingerprint(snapshot); lastUploadAt = now().getTime(); latestRemoteAt = Math.max(latestRemoteAt ?? 0, snapshotTime(name) ?? 0) || null;
    // The first upload of a process, then one a day, is read back to prove it restores.
    if (now().getTime() - lastVerifyAt >= verifyEveryMs) await verify(name, lastFingerprint);
    lastResult = { name, bytes: data.length, memories: snapshot.memories.length, images: snapshot.images.length, skills: snapshot.skills.length, orchestratorRuns:snapshot.orchestratorRuns.length, rules: snapshot.rules.length, taskResults: snapshot.taskResults.length, redactedSecrets: lastRedacted, at: snapshot.createdAt, target: target.kind };
    return lastResult;
  }

  /** Uploads only when something changed, at most once per minIntervalMs. Costs nothing remote
   * when nothing changed, so it can run often enough to beat Render's 15-minute sleep. */
  async function backupIfChanged(minIntervalMs: number) {
    if (!target || !passphrase) return null;
    if (now().getTime() - lastUploadAt < minIntervalMs) { checked('too_soon'); return null; }
    const snapshot = collect();
    // An empty disk has nothing worth keeping; uploading it would only push a real copy out.
    // A deletion is data too: deleting the last note must still reach the copy. A wiped disk has no tombstones.
    const ledger = snapshot.dailyImprovement as { claim?: unknown; history?: unknown[]; nativeNightly?: unknown } | undefined;
    const hasLedger = Boolean(ledger?.claim || ledger?.history?.length || ledger?.nativeNightly);
    if (!snapshot.memories.length && !snapshot.memoryTombstones.length && !snapshot.recordTombstones.length && !snapshot.quarantine.length && !snapshot.rules.length && !snapshot.taskResults.length && !snapshot.orchestratorRuns.length && !snapshot.skills.length && !snapshot.images.length && !hasLedger) { checked('empty'); return null; }
    if (fingerprint(snapshot) === lastFingerprint) { checked('unchanged'); return null; }
    try { const uploaded = await backupNow(snapshot); checked('uploaded'); return uploaded; }
    catch (error) { checked('failed'); throw error; }
  }

  // The newest snapshot on the target decides, not process uptime: a timer alone would never fire
  // on a server that restarts more often than the interval.
  async function backupIfDue(intervalMs: number) {
    if (!target) return null;
    let latest: number | null;
    try { latest = snapshotTime((await target.list()).at(-1)); } catch (error) { checked('failed'); throw error; }
    if (latest != null) latestRemoteAt = Math.max(latestRemoteAt ?? 0, latest);
    if (latest != null && now().getTime() - latest < intervalMs) { checked('too_soon'); return null; }
    try { const uploaded = await backupNow(); checked('uploaded'); return uploaded; } catch (error) { checked('failed'); throw error; }
  }

  let baselineMerged = false;
  /** Automatic cycle for small always-on targets (Upstash). First merges the newest snapshot into
   * the local database (a record never replaces a newer one, so this is safe also when the disk
   * was not wiped), and only after that merge succeeded uploads changes. While the target cannot
   * be read nothing is uploaded, so an older good copy is never pushed out by a partial one.
   * Restored notes keep their text search; embeddings are rebuilt by the slow background backfill
   * instead of one NVIDIA call per note at start-up. */
  async function syncOnce(minIntervalMs: number) {
    if (!target || !passphrase) return { restored: null, uploaded: null };
    let restored: Awaited<ReturnType<typeof restore>> | null = null;
    if (isReplicated(target)) {
      // Reconcile replica by replica: the primary must merge before anything is uploaded; a
      // secondary that cannot be read yet (Upstash quota) stays "waiting" and gets no writes until
      // its own newest snapshot has been merged, so none of its records is pushed out unread.
      for (const [i, replica] of target.replicas.entries()) {
        if (target.health()[i]!.merged) continue;
        try {
          const newest = (await replica.list()).at(-1);
          const newestAt = snapshotTime(newest);
          if (newestAt != null) latestRemoteAt = Math.max(latestRemoteAt ?? 0, newestAt);
          if (newest && i === 0) {
            const result = await restore(newest, { deferEmbedding: true, from: replica });
            restored = restored ? { ...result, memories: restored.memories + result.memories, rules: restored.rules + result.rules, taskResults: restored.taskResults + result.taskResults, restoredRuns: restored.restoredRuns + result.restoredRuns } : result;
            verification = { ...verification, restoredAtBoot: true };
          } else if (newest) {
            // A second copy (Upstash) may be weeks older than the primary: its records are compared
            // and held for the owner, never written into active memory by themselves.
            await reconcile(newest, replica);
          }
          target.markMerged(i); target.note(i, null);
          if (i === 0) { baselineMerged = true; lastFingerprint = ''; }
        } catch (error) {
          const code = error instanceof BackupError ? error.code : 'BACKUP_RESTORE_FAILED';
          target.note(i, code);
          if (i === 0) { lastError = code; checked('failed'); throw error; }
        }
      }
      // A replica merged just now has not received the current state yet.
      if (restored) lastFingerprint = '';
    } else if (!baselineMerged) {
      try {
        const names = await target.list();
        const newestAt = snapshotTime(names.at(-1));
        if (newestAt != null) latestRemoteAt = Math.max(latestRemoteAt ?? 0, newestAt);
        if (names.length) { restored = await restore(undefined, { deferEmbedding: true }); verification = { ...verification, restoredAtBoot: true }; }
        baselineMerged = true;
        lastFingerprint = '';
      } catch (error) { lastError = error instanceof BackupError ? error.code : 'BACKUP_RESTORE_FAILED'; checked('failed'); throw error; }
    }
    const uploaded = await backupIfChanged(minIntervalMs);
    // Never seed a replica from an older snapshot if current changes are awaiting upload.
    if (!uploaded && lastCheck?.outcome === 'unchanged' && isReplicated(target)) await target.retryPending(minIntervalMs);
    return { restored, uploaded };
  }
  let syncing: ReturnType<typeof syncOnce> | null = null;
  function autoSync(minIntervalMs: number) {
    syncing ??= syncOnce(minIntervalMs).finally(() => { syncing = null; });
    return syncing;
  }

  // Snapshots may predate a successful external mutation. Import only missing
  // records. A restored plan containing ANY mutation is history-only; a read-only
  // plan can be resumed explicitly, with current tool permissions and no new writes.
  function restoreRuns(raw:unknown){
    if(!Array.isArray(raw))return {restoredRuns:0,historyOnlyRuns:0,skippedRuns:0};
    let restoredRuns=0,historyOnlyRuns=0,skippedRuns=0;
    const validId=/^[a-zA-Z0-9_-]{1,160}$/;
    for(const row of raw.slice(0,200)){
      try{
        if(!row||typeof row!=='object'||typeof row.state!=='string'||row.state.length>8*1024*1024||typeof row.id!=='string'||!validId.test(row.id)||typeof row.owner_id!=='string'||!row.owner_id.trim()||row.owner_id.length>200)throw Error();
        if(db.prepare('SELECT 1 FROM orchestrator_runs WHERE id=?').get(row.id)){skippedRuns++;continue;}
        const state=JSON.parse(row.state) as RunState;
        if(state.runId!==row.id||state.ownerId!==row.owner_id||state.traceId!==row.trace_id||!validId.test(state.traceId)||typeof state.goal!=='string'||!state.goal.trim()||state.goal.length>1000||!Array.isArray(state.constraints)||state.constraints.length>MAX_RUN_INSTRUCTIONS||!state.constraints.every(x=>typeof x==='string'&&x.length<=300)||!Array.isArray(state.plan)||state.plan.length>ORCHESTRATOR_MAX_STEPS||!state.steps||!state.budget||!state.usage)throw Error();
        const bounds=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
        if(!bounds(state.budget.maxSteps,1,ORCHESTRATOR_MAX_STEPS)||!bounds(state.budget.maxWallMs,10000,ORCHESTRATOR_MAX_WALL_MS)||!bounds(state.budget.maxTokens,1000,2_000_000)||!bounds(state.budget.maxToolCalls,1,ORCHESTRATOR_MAX_TOOL_CALLS)||!bounds(state.usage.stepsRun,0,ORCHESTRATOR_MAX_STEPS)||!bounds(state.usage.toolCalls,0,ORCHESTRATOR_MAX_TOOL_CALLS)||!bounds(state.usage.tokens,0,10_000_000)||!bounds(state.usage.wallMs,0,ORCHESTRATOR_MAX_WALL_MS*2)||!bounds(state.usage.startedAt,0,Number.MAX_SAFE_INTEGER)||!bounds(state.revisions,0,100)||!Array.isArray(state.criticNotes))throw Error();
        if(!['running','awaiting_approval','succeeded','failed','aborted'].includes(state.status)||state.status!==row.status)throw Error();
        const plan=validatePlan(state.plan,new Set(state.plan.map(s=>s.tool)),ORCHESTRATOR_MAX_STEPS);
        if(plan.length!==Object.keys(state.steps).length||plan.some(s=>!Object.hasOwn(state.steps,s.id)||!['pending','running','succeeded','failed','skipped','awaiting_approval'].includes(state.steps[s.id]!.status)||!bounds(state.steps[s.id]!.attempts,0,4)))throw Error();
        state.plan=plan;state.restoredFromBackup=true;
        const mutation=plan.some(s=>!REPLAY_SAFE.has(s.tool));
        if(mutation){state.restoredHistoryOnly=true;if(state.status==='running'||state.status==='awaiting_approval'){state.status='aborted';state.abortReason='restored_mutation_history_only';}historyOnlyRuns++;}
        for(const step of Object.values(state.steps))delete step.approved;
        db.prepare('INSERT INTO orchestrator_runs (id,owner_id,trace_id,goal,status,state,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(state.runId,state.ownerId,state.traceId,state.goal.slice(0,500),state.status,JSON.stringify(state),state.usage.startedAt,now().getTime());
        restoredRuns++;
      }catch{skippedRuns++;}
    }
    return {restoredRuns,historyOnlyRuns,skippedRuns};
  }
  async function restore(name?: string, { deferEmbedding = false, from }: { readonly deferEmbedding?: boolean; readonly from?: BackupTarget } = {}) {
    const source = from ?? target;
    if (!source) throw new BackupError('BACKUP_TARGET_NOT_CONFIGURED', 503);
    const names = await source.list();
    const chosen = name ? names.find((item) => item === basename(name)) : names.at(-1);
    if (!chosen) throw new BackupError('BACKUP_NOT_FOUND', 404);
    const snapshot = decryptSnapshot(await source.get(chosen), passphrase);
    if (snapshot.format !== 'hafize-backup/v1') throw new BackupError('BACKUP_FORMAT_INVALID');
    let restoredMemories = 0; let skipped = 0; let restoredImages = 0;
    // Deletions first: a note deleted on one side stays deleted, whichever copy is older.
    const deletedByBackup = memory.adoptTombstones(snapshot.memoryTombstones);
    let keptDeleted = 0;
    for (const item of (snapshot.memories as Array<Record<string, unknown>>) || []) {
      const ownerId = String(item.ownerId || '');
      const namespace = String(item.namespace || 'private');
      if (namespace === 'private' && !ownerId) { skipped += 1; continue; }
      if (memory.isDeleted(ownerId, namespace, String(item.id), String(item.updatedAt))) { keptDeleted += 1; skipped += 1; continue; }
      const existing = memory.get(ownerId, String(item.id));
      if (existing && existing.updatedAt >= String(item.updatedAt)) { skipped += 1; continue; }
      if (existing) memory.remove(ownerId, [existing.id], { replace: true });
      try {
        await memory.put({ ownerId: ownerId || 'restore', content: item.content, namespace, consentScope: namespace, kind: item.kind, tags: item.tags, source: String(item.source || 'restore'), sourceRef: String(item.sourceRef || ''), id: String(item.id), deferEmbedding });
        restoredMemories += 1;
      } catch { skipped += 1; }
    }
    mkdirSync(imagesDir, { recursive: true });
    for (const image of (snapshot.images as Array<Record<string, unknown>>) || []) {
      if (!/^img_[a-f0-9]{20}\.(png|jpg|webp|gif|svg)$/.test(String(image.file))) continue;
      if (db.prepare('SELECT 1 FROM images WHERE id = ?').get(String(image.id))) continue;
      writeFileSync(join(imagesDir, String(image.file)), Buffer.from(String(image.data), 'base64'));
      db.prepare('INSERT INTO images (id, owner_id, model, prompt, seed, mime, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(String(image.id), String(image.owner_id), String(image.model), String(image.prompt), Number(image.seed) || 0, String(image.mime), Number(image.created_at) || Date.now());
      restoredImages += 1;
    }
    mkdirSync(userSkillsDir, { recursive: true });
    let restoredSkills = 0;
    for (const skill of (snapshot.skills as Array<{ name: string; content: string }>) || []) {
      if (!/^[a-z0-9][a-z0-9_.-]{0,80}\.(json|js)$/.test(skill.name) || existsSync(join(userSkillsDir, skill.name))) continue;
      writeFileSync(join(userSkillsDir, skill.name), skill.content);
      restoredSkills += 1;
    }
    const runs=restoreRuns(snapshot.orchestratorRuns);
    let restoredRules = 0, restoredResults = 0;
    recordTombstones.adopt(snapshot.recordTombstones);
    if (rules && Array.isArray(snapshot.rules)) for (const rule of snapshot.rules.slice(0, 1_000)) {
      const id = rule && typeof rule === 'object' ? String((rule as { id?: unknown }).id ?? '') : '';
      if (id && recordTombstones.has('rule', id)) { keptDeleted += 1; continue; }
      if (rules.adopt(rule)) restoredRules += 1;
    }
    if (taskResults && Array.isArray(snapshot.taskResults)) for (const result of snapshot.taskResults.slice(0, 10_000)) {
      const id = result && typeof result === 'object' ? String((result as { id?: unknown }).id ?? '') : '';
      if (id && recordTombstones.has('task_result', id)) { keptDeleted += 1; continue; }
      if (taskResults.adopt(result)) restoredResults += 1;
    }
    // Held records travel inside this server's own copies, so a disk wipe does not lose them;
    // they come back held, never active, and only when they are not known deleted or active.
    const heldRestored = quarantine.adopt(snapshot.quarantine, (entry) => heldIsSettled(entry.kind, entry.ownerId, entry.id, entry.payload));
    quarantine.adoptReports(snapshot.reconcileReports);
    let daily = { claim: false, history: 0 };
    if (dailyImprovement && snapshot.dailyImprovement) { try { daily = dailyImprovement.adopt(snapshot.dailyImprovement); } catch { /* a bad ledger never blocks a restore */ } }
    return { ...runs, dailyImprovement: daily, rules: restoredRules, taskResults: restoredResults, heldRestored, restored: chosen, memories: restoredMemories, deletedByBackup, keptDeleted, skipped, images: restoredImages, skills: restoredSkills, snapshotCreatedAt: snapshot.createdAt };
  }

  // ---- Second-copy reconciliation (three-way: active database, primary copy, older second copy)
  const taskResultExists = (id: string) => Boolean(db.prepare('SELECT 1 FROM task_results WHERE id = ?').get(id));
  const ruleExists = (id: string) => Boolean(rules?.all().some((rule) => rule.id === id));
  const memoryVersion = (payload: Record<string, unknown>) => { const t = Date.parse(String(payload.updatedAt ?? '')); return Number.isFinite(t) ? t : 0; };
  const ruleVersion = (payload: Record<string, unknown>) => Math.max(0, ...[payload.createdAt, payload.lastFiredAt].map((v) => Date.parse(String(v ?? ''))).filter(Number.isFinite));
  const resultVersion = (payload: Record<string, unknown>) => { const t = Date.parse(String(payload.createdAt ?? '')); return Number.isFinite(t) ? t : 0; };
  /** True when a held record no longer needs holding: it is known deleted, or the active copy is at least as new. */
  function heldIsSettled(kind: QuarantineKind, ownerId: string, id: string, payload: Record<string, unknown>): boolean {
    if (kind === 'memory') {
      if (memory.isDeleted(ownerId, payload.namespace ?? 'private', id, String(payload.updatedAt ?? ''))) return true;
      const active = memory.get(ownerId, id);
      return Boolean(active && active.updatedAt >= String(payload.updatedAt ?? ''));
    }
    if (kind === 'rule') return recordTombstones.has('rule', id) || ruleExists(id);
    return recordTombstones.has('task_result', id) || taskResultExists(id);
  }
  const normalized = (text: unknown) => String(text ?? '').normalize('NFC').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
  const contentHash = (text: unknown) => createHash('sha256').update(normalized(text)).digest('hex');

  /** Compares an older second copy with the active database and the primary copy's deletion marks.
   * Writes nothing active: missing or newer records are held for their owner, known deletions are
   * never brought back, duplicates are skipped. Running it again on the same copy changes nothing. */
  async function reconcile(name: string, source: BackupTarget): Promise<ReconcileReport> {
    const snapshot = decryptSnapshot(await source.get(name), passphrase);
    if (snapshot.format !== 'hafize-backup/v1') throw new BackupError('BACKUP_FORMAT_INVALID');
    const atMs = now().getTime();
    const tally = { memory: {} as Record<string, number>, rule: {} as Record<string, number>, task_result: {} as Record<string, number> };
    const bump = (kind: QuarantineKind, key: string) => { tally[kind][key] = (tally[kind][key] ?? 0) + 1; };
    // Deletion marks from the old copy are kept only where nothing with that id is active here.
    const deletionMarks = memory.markTombstonesIfAbsent(snapshot.memoryTombstones);
    for (const mark of Array.isArray(snapshot.memoryTombstones) ? snapshot.memoryTombstones as Array<Record<string, unknown>> : []) if (typeof mark?.id === 'string') quarantine.dropEverywhere('memory', mark.id);
    for (const mark of Array.isArray(snapshot.recordTombstones) ? (snapshot.recordTombstones as Array<Record<string, unknown>>).slice(0, 40_000) : []) {
      const kind = mark?.kind === 'rule' || mark?.kind === 'task_result' ? mark.kind : null;
      const id = typeof mark?.id === 'string' ? mark.id : '';
      if (!kind || !id) continue;
      const active = kind === 'rule' ? ruleExists(id) : taskResultExists(id);
      if (active) { deletionMarks.keptLocal += 1; continue; }
      if (recordTombstones.adopt([mark])) { deletionMarks.marked += 1; quarantine.dropEverywhere(kind, id); }
    }
    let full = false;
    const holdOne = (kind: QuarantineKind, ownerId: string, id: string, decision: QuarantineDecision, version: number, payload: Record<string, unknown>) => {
      const outcome = quarantine.hold({ kind, ownerId, id, decision, version, source: source.kind, snapshot: name, payload });
      if (outcome === 'full') { full = true; bump(kind, 'notHeldFull'); return; }
      if (outcome === 'invalid') { bump(kind, 'invalid'); return; }
      bump(kind, decision); if (outcome === 'same') bump(kind, 'alreadyHeld');
    };
    const missingDecision = (version: number, since: number): QuarantineDecision => version >= Math.max(since, atMs - DELETION_MARKS_KEEP_MS) && version <= atMs + 60_000 ? 'recoverable' : 'unverified';

    // Notes. An owner's notes are compared only with that owner's own active notes.
    const hashesByScope = new Map<string, Set<string>>();
    const activeHashes = (ownerId: string, namespace: string) => {
      const key = `${namespace}\u0000${ownerId}`;
      let set = hashesByScope.get(key);
      if (!set) { set = new Set(memory.list(ownerId, { namespace: namespace as 'private', limit: 5_000 }).map((r) => contentHash(r.content))); hashesByScope.set(key, set); }
      return set;
    };
    for (const raw of Array.isArray(snapshot.memories) ? (snapshot.memories as Array<Record<string, unknown>>).slice(0, 20_000) : []) {
      const ownerId = typeof raw?.ownerId === 'string' ? raw.ownerId : '';
      const namespace = typeof raw?.namespace === 'string' ? raw.namespace : 'private';
      const id = typeof raw?.id === 'string' ? raw.id : '';
      if (!id || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || (namespace === 'private' && !ownerId) || !['private', 'shared'].includes(namespace) || typeof raw.content !== 'string') { bump('memory', 'invalid'); continue; }
      bump('memory', 'compared');
      const version = memoryVersion(raw);
      if (memory.isDeleted(ownerId, namespace, id, String(raw.updatedAt ?? ''))) { bump('memory', 'deleted'); quarantine.drop('memory', ownerId, id); continue; }
      const active = memory.get(ownerId, id);
      if (active && active.updatedAt >= String(raw.updatedAt ?? '')) { bump('memory', 'present'); quarantine.drop('memory', ownerId, id); continue; }
      if (!active && activeHashes(ownerId, namespace).has(contentHash(raw.content))) { bump('memory', 'duplicate'); quarantine.drop('memory', ownerId, id); continue; }
      const payload = { ownerId, namespace, id, content: raw.content, kind: raw.kind, tags: raw.tags, source: raw.source, sourceRef: raw.sourceRef, createdAt: raw.createdAt, updatedAt: raw.updatedAt };
      holdOne('memory', ownerId, id, active ? 'newer' : missingDecision(version, MEMORY_DELETION_MARKS_SINCE), version, payload);
    }
    // Rules (scheduled and event tasks).
    const activeRules = rules ? rules.all() : [];
    for (const raw of Array.isArray(snapshot.rules) ? (snapshot.rules as Array<Record<string, unknown>>).slice(0, 1_000) : []) {
      const id = typeof raw?.id === 'string' ? raw.id : '';
      const ownerId = typeof raw?.ownerId === 'string' ? raw.ownerId.trim() : '';
      if (!/^rule_[A-Za-z0-9_-]{1,40}$/.test(id) || !ownerId) { bump('rule', 'invalid'); continue; }
      bump('rule', 'compared');
      if (recordTombstones.has('rule', id)) { bump('rule', 'deleted'); quarantine.drop('rule', ownerId, id); continue; }
      if (activeRules.some((rule) => rule.id === id)) { bump('rule', 'present'); quarantine.drop('rule', ownerId, id); continue; }
      if (activeRules.some((rule) => rule.ownerId === ownerId && rule.name === raw.name)) { bump('rule', 'duplicate'); quarantine.drop('rule', ownerId, id); continue; }
      const version = ruleVersion(raw);
      holdOne('rule', ownerId, id, missingDecision(version, RECORD_DELETION_MARKS_SINCE), version, { ...raw });
    }
    // Task results.
    for (const raw of Array.isArray(snapshot.taskResults) ? (snapshot.taskResults as Array<Record<string, unknown>>).slice(0, 10_000) : []) {
      const id = typeof raw?.id === 'string' ? raw.id : '';
      const ownerId = typeof raw?.ownerId === 'string' ? raw.ownerId : '';
      if (!/^res_[A-Za-z0-9_-]{1,80}$/.test(id) || !ownerId) { bump('task_result', 'invalid'); continue; }
      bump('task_result', 'compared');
      if (recordTombstones.has('task_result', id)) { bump('task_result', 'deleted'); quarantine.drop('task_result', ownerId, id); continue; }
      if (taskResultExists(id)) { bump('task_result', 'present'); quarantine.drop('task_result', ownerId, id); continue; }
      const version = resultVersion(raw);
      holdOne('task_result', ownerId, id, missingDecision(version, RECORD_DELETION_MARKS_SINCE), version, { ...raw });
    }
    const report: ReconcileReport = { at: now().toISOString(), source: source.kind, snapshot: name, snapshotCreatedAt: typeof snapshot.createdAt === 'string' ? snapshot.createdAt : null, kinds: tally, deletionMarks, heldTotal: quarantine.size() };
    quarantine.saveReport(report);
    // Counts only: never owners, ids or text.
    console.info(JSON.stringify({ event: 'hafize.backup.reconcile', source: report.source, kinds: report.kinds, deletionMarks, heldTotal: report.heldTotal }));
    // The held set (and its report) must reach the primary before the second copy is written to.
    lastFingerprint = '';
    // When not everything could be held, the second copy stays unread-for-writes so none of its
    // records is pushed out; the admin centre shows why.
    if (full) throw new BackupError('BACKUP_QUARANTINE_FULL', 507);
    return report;
  }

  type HeldOutcome = 'recovered' | 'deleted' | 'present' | 'conflict' | 'discarded' | 'not_found' | 'forbidden';
  const mayTouch = (ownerId: string, entryOwner: string) => entryOwner === ownerId || (entryOwner === '' && !ownerId.startsWith('connector:'));
  /** The owner brings one held record back. Deletion marks are checked again first. */
  async function recoverHeld(ownerId: string, kind: QuarantineKind, id: string, entryOwner = ownerId): Promise<{ outcome: HeldOutcome }> {
    if (!mayTouch(ownerId, entryOwner)) return { outcome: 'forbidden' };
    const entry = quarantine.get(kind, entryOwner, id);
    if (!entry) return { outcome: 'not_found' };
    const p = entry.payload;
    if (kind === 'memory') {
      const namespace = String(p.namespace || 'private');
      if (memory.isDeleted(entryOwner, namespace, id, String(p.updatedAt ?? ''))) { quarantine.drop(kind, entryOwner, id); return { outcome: 'deleted' }; }
      const active = memory.get(entryOwner, id);
      if (active && active.updatedAt >= String(p.updatedAt ?? '')) { quarantine.drop(kind, entryOwner, id); return { outcome: 'present' }; }
      if (active) memory.remove(entryOwner, [active.id], { replace: true });
      await memory.put({ ownerId: entryOwner || 'restore', content: p.content, namespace, consentScope: namespace, kind: p.kind, tags: p.tags, source: String(p.source || 'restore'), sourceRef: String(p.sourceRef || ''), id });
    } else if (kind === 'rule') {
      if (recordTombstones.has('rule', id)) { quarantine.drop(kind, entryOwner, id); return { outcome: 'deleted' }; }
      if (ruleExists(id)) { quarantine.drop(kind, entryOwner, id); return { outcome: 'present' }; }
      if (!rules?.adopt(p)) return { outcome: 'conflict' };
    } else {
      if (recordTombstones.has('task_result', id)) { quarantine.drop(kind, entryOwner, id); return { outcome: 'deleted' }; }
      if (taskResultExists(id)) { quarantine.drop(kind, entryOwner, id); return { outcome: 'present' }; }
      if (!taskResults?.adopt(p)) return { outcome: 'conflict' };
    }
    quarantine.drop(kind, entryOwner, id);
    lastFingerprint = '';
    return { outcome: 'recovered' };
  }
  /** The owner lets one held record go: it is removed from the holding area and remembered as
   * deleted (unless a record with that id is active here, which is left as it is). */
  function discardHeld(ownerId: string, kind: QuarantineKind, id: string, entryOwner = ownerId): { outcome: HeldOutcome } {
    if (!mayTouch(ownerId, entryOwner)) return { outcome: 'forbidden' };
    const entry = quarantine.get(kind, entryOwner, id);
    if (!entry) return { outcome: 'not_found' };
    if (kind === 'memory') memory.markDeletedIfAbsent(entryOwner, entry.payload.namespace ?? 'private', id);
    else if (kind === 'rule' ? !ruleExists(id) : !taskResultExists(id)) recordTombstones.mark(kind, id);
    quarantine.drop(kind, entryOwner, id);
    lastFingerprint = '';
    return { outcome: 'discarded' };
  }
  /** An owner's held records, short previews only (their own, plus shared notes for owner sessions). */
  function heldFor(ownerId: string) {
    const scopes = ownerId.startsWith('connector:') ? [ownerId] : [ownerId, ''];
    return scopes.flatMap((scope) => quarantine.list(scope)).map((e) => ({
      kind: e.kind, id: e.id, ownerScope: e.ownerId === '' ? 'shared' : 'own', decision: e.decision, version: new Date(e.version).toISOString(), source: e.source, firstSeen: new Date(e.firstSeen).toISOString(),
      preview: String(e.kind === 'memory' ? e.payload.content : e.kind === 'rule' ? (e.payload.description || e.payload.name) : e.payload.task ?? '').replace(/\s+/g, ' ').slice(0, 160)
    }));
  }
  function reconcileStatus() {
    const last = quarantine.reports(1)[0] ?? null;
    return { held: quarantine.counts(), heldTotal: quarantine.size(), last };
  }

  async function list() { return target ? target.list() : []; }

  /** The owner's "back up now". On an automatic target it takes the same path as the timer: merge
   * the newest copy first, then upload only real, changed data, so a press on a freshly wiped disk
   * can never make an empty snapshot the newest copy. */
  async function syncNow() {
    if (!target || !passphrase) throw new BackupError('BACKUP_TARGET_NOT_CONFIGURED', 503);
    if (!automatic) { const uploaded = await backupNow(); checked('uploaded'); return { outcome: 'uploaded' as BackupCheckOutcome, uploaded, restored: null }; }
    const { uploaded, restored } = await autoSync(0);
    return { outcome: lastCheck?.outcome ?? 'unchanged', uploaded, restored };
  }
  /** Last chance before the process stops. Render sends SIGTERM on every deploy and before its idle
   * sleep, and the free disk is wiped after it, so a note saved since the last timer run would be
   * lost. Uploads only changed, non-empty data, never before the boot merge (an unmerged disk could
   * push a fuller copy out), and gives up after timeoutMs so shutdown is never held up. */
  async function flushBeforeExit(timeoutMs: number): Promise<BackupCheckOutcome | 'skipped' | 'timeout'> {
    if (!target || !passphrase || !automatic || !baselineMerged) return 'skipped';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
    try {
      return await Promise.race([backupIfChanged(0).then(() => lastCheck?.outcome ?? 'unchanged'), timeout]);
    } catch { return 'failed'; } finally { clearTimeout(timer); }
  }
  function health() {
    const lastCheckAt = lastCheck ? new Date(lastCheck.at).toISOString() : null;
    const lastSuccess = Math.max(Number.isFinite(lastUploadAt) ? lastUploadAt : 0, latestRemoteAt ?? 0);
    return {
      lastError, lastUploadAt: Number.isFinite(lastUploadAt) ? new Date(lastUploadAt).toISOString() : null, redactedSecrets: lastRedacted,
      replicas: isReplicated(target) ? target.health() : null,
      lastSuccessAt: lastSuccess > 0 ? new Date(lastSuccess).toISOString() : null,
      lastCheckAt, lastCheckOutcome: lastCheck?.outcome ?? null,
      // The timer runs only while the server is awake (Render Free sleeps); a sleeping server checks again at wake-up.
      nextCheckAt: lastCheck && checkEveryMs ? new Date(lastCheck.at + checkEveryMs).toISOString() : null,
      reconcile: reconcileStatus()
    };
  }

  return Object.freeze({ backupNow, backupIfDue, backupIfChanged, autoSync, restore, list, collect, get last() { return lastResult; }, get lastError() { return lastError; }, get baselineMerged() { return baselineMerged; }, get verification() { return verification; }, get health() { return health(); }, syncNow, flushBeforeExit, verifyLatest, reconcile, recoverHeld, discardHeld, heldFor, reconcileStatus, targetKind: target?.kind ?? null, configured: Boolean(target && passphrase) });
}
export type BackupService = ReturnType<typeof createBackupService>;

/** One coarse word for the public liveness check, so a release run can see whether the encrypted
 * backup works without an owner session. No codes, times, counts or repository names. */
export function publicBackupState(service: Pick<BackupService, 'configured' | 'health'> | null | undefined): 'off' | 'pending' | 'ok' | 'empty' | 'error' {
  if (!service?.configured) return 'off';
  const h = service.health;
  if (h.lastError || h.lastCheckOutcome === 'failed') return 'error';
  if (h.lastCheckOutcome === 'empty' && !h.lastSuccessAt) return 'empty';
  if (h.lastSuccessAt) return 'ok';
  return 'pending';
}

/** One coarse word for whether the encrypted copy was really read on the server: verified (read
 * back, decrypted and identical to what was sent), restored (the newest copy was decrypted and
 * merged at start-up), problem (a copy could not be read or did not match) or none yet. */
export function publicBackupProof(service: Pick<BackupService, 'configured' | 'verification'> | null | undefined): 'none' | 'verified' | 'restored' | 'problem' {
  if (!service?.configured) return 'none';
  const v = service.verification;
  if (v.state === 'mismatch' || v.state === 'unreadable') return 'problem';
  if (v.state === 'verified') return 'verified';
  return v.restoredAtBoot ? 'restored' : 'none';
}
