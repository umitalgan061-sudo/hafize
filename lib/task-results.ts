// Results of background work (scheduled tasks and rule runs). The worker only marks a task as
// done, so without this the answer an agent produced in the background was simply lost. Task text
// and answers are personal, so they are encrypted at rest with the owner's key.
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createRecordTombstones } from './record-tombstones.ts';
import { validResultCheck, type ResultCheck } from './result-check.ts';

const MAX_CONTENT = 20_000;
const KEEP_PER_OWNER = 100;

export interface TaskResult {
  readonly id: string;
  readonly task: string;
  readonly ok: boolean;
  readonly content: string;
  readonly error: string;
  readonly createdAt: string;
  readonly readAt: string | null;
  readonly check?: ResultCheck;
}
type Cipher = { encrypt(plain: string): string; decrypt(sealed: string): string };
type Row = { id: string; owner_id: string; ok: number; body_enc: string; error: string; created_at: number; read_at: number | null };

export function createTaskResults({ db, cipherFor, now = () => Date.now() }: { readonly db: DatabaseSync; readonly cipherFor: (ownerId: string) => Cipher; readonly now?: () => number }) {
  const toResult = (row: Row): TaskResult | null => {
    try {
      const body = JSON.parse(cipherFor(row.owner_id).decrypt(row.body_enc)) as { task?: string; content?: string; check?: unknown };
      const check = row.ok === 1 ? validResultCheck(body.check) : null;
      return Object.freeze({ id: row.id, task: String(body.task ?? ''), ok: row.ok === 1, content: String(body.content ?? ''), error: row.error, createdAt: new Date(row.created_at).toISOString(), readAt: row.read_at == null ? null : new Date(row.read_at).toISOString(), ...(check ? { check } : {}) });
    } catch { return null; }
  };

  function executionId(ownerId:string,executionKey:string){return 'res_exec_'+createHash('sha256').update(JSON.stringify([ownerId,executionKey])).digest('hex');}
  function readExecution(ownerId:string,executionKey:string):TaskResult|null{const row=db.prepare('SELECT * FROM task_results WHERE owner_id=? AND id=?').get(ownerId,executionId(ownerId,executionKey)) as Row|undefined;if(!row)return null;const decoded=toResult(row);if(!decoded)throw Error('TASK_RESULT_UNCONFIRMED');return decoded;}
  function record({ ownerId, task, ok, content = '', error = '',executionKey,check }: { readonly ownerId: string; readonly task: string; readonly ok: boolean; readonly content?: string; readonly error?: string;readonly executionKey?:string; readonly check?: unknown }): string | null {
    if (!ownerId) return null;
    const id = executionKey?executionId(ownerId,executionKey):`res_${randomUUID()}`;
    if(executionKey&&readExecution(ownerId,executionKey))return id;
    const safeCheck = ok ? validResultCheck(check) : null;
    const body = JSON.stringify({ task: String(task).slice(0, 4_000), content: String(content).slice(0, MAX_CONTENT), ...(safeCheck ? { check: safeCheck } : {}) });
    db.prepare('INSERT OR IGNORE INTO task_results (id, owner_id, ok, body_enc, error, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?, NULL)')
      .run(id, ownerId, ok ? 1 : 0, cipherFor(ownerId).encrypt(body), String(error).slice(0, 120), now());
    db.prepare('DELETE FROM task_results WHERE owner_id = ? AND id NOT IN (SELECT id FROM task_results WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)').run(ownerId, ownerId, KEEP_PER_OWNER);
    if(executionKey&&!readExecution(ownerId,executionKey))throw Error('TASK_RESULT_UNCONFIRMED');
    return id;
  }
  function list(ownerId: string, { limit = 50 }: { readonly limit?: number } = {}): TaskResult[] {
    const rows = db.prepare('SELECT * FROM task_results WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(ownerId, Math.min(Math.max(limit, 1), KEEP_PER_OWNER)) as unknown as Row[];
    return rows.map(toResult).filter((item): item is TaskResult => item !== null);
  }
  function markRead(ownerId: string, id?: string): number {
    const at = now();
    const result = id
      ? db.prepare('UPDATE task_results SET read_at = ? WHERE owner_id = ? AND id = ? AND read_at IS NULL').run(at, ownerId, id)
      : db.prepare('UPDATE task_results SET read_at = ? WHERE owner_id = ? AND read_at IS NULL').run(at, ownerId);
    return Number(result.changes);
  }
  // An owner's deletion leaves a mark so an older backup cannot bring the result back.
  const tombstones = createRecordTombstones(db, now);
  function remove(ownerId: string, id: string): boolean {
    const removed = Number(db.prepare('DELETE FROM task_results WHERE owner_id = ? AND id = ?').run(ownerId, id).changes) > 0;
    if (removed) tombstones.mark('task_result', id);
    return removed;
  }
  function clear(ownerId:string):number{
    const ids=(db.prepare('SELECT id FROM task_results WHERE owner_id=?').all(ownerId) as Array<{id:string}>).map(row=>row.id);
    const removed=Number(db.prepare('DELETE FROM task_results WHERE owner_id=?').run(ownerId).changes);
    for(const id of ids)tombstones.mark('task_result',id);
    return removed;
  }
  /** Decrypted results of every owner, newest first, for the encrypted backup snapshot. */
  function exportAll(limit = 2_000) {
    const rows = db.prepare('SELECT * FROM task_results ORDER BY created_at DESC, rowid DESC LIMIT ?').all(Math.min(Math.max(limit, 1), 10_000)) as unknown as Row[];
    return rows.flatMap((row) => { const result = toResult(row); return result ? [{ ownerId: row.owner_id, ...result }] : []; });
  }
  /** Re-inserts one result from this server's own authenticated backup; never overwrites. */
  function adopt(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const item = raw as Record<string, unknown>;
    const ownerId = typeof item.ownerId === 'string' ? item.ownerId : '';
    const id = typeof item.id === 'string' ? item.id : '';
    const created = typeof item.createdAt === 'string' ? Date.parse(item.createdAt) : NaN;
    const read = typeof item.readAt === 'string' ? Date.parse(item.readAt) : null;
    if (!ownerId || ownerId.length > 200 || !/^res_[A-Za-z0-9_-]{1,80}$/.test(id) || !Number.isFinite(created) || (read !== null && !Number.isFinite(read))) return false;
    if (db.prepare('SELECT 1 FROM task_results WHERE id = ?').get(id) || tombstones.has('task_result', id)) return false;
    const check = item.ok === true ? validResultCheck(item.check) : null;
    const body = JSON.stringify({ task: String(item.task ?? '').slice(0, 4_000), content: String(item.content ?? '').slice(0, MAX_CONTENT), ...(check ? { check } : {}) });
    db.prepare('INSERT OR IGNORE INTO task_results (id, owner_id, ok, body_enc, error, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, ownerId, item.ok === true ? 1 : 0, cipherFor(ownerId).encrypt(body), String(item.error ?? '').slice(0, 120), created, read);
    return true;
  }
  return Object.freeze({ record,readExecution,list, markRead, remove, clear, exportAll, adopt });
}
export type TaskResults = ReturnType<typeof createTaskResults>;
