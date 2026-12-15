// Deletion marks for rules and task results, so an older encrypted backup cannot bring back
// a record the owner deleted. Ids and times only; memory notes keep their own marks in the
// same table (kind 'memory', see memory-backend.ts).
import type { DatabaseSync } from 'node:sqlite';

export type RecordKind = 'rule' | 'task_result';
const KINDS: readonly RecordKind[] = ['rule', 'task_result'];
const KEEP_MS = 400 * 24 * 60 * 60_000;
const MAX_PER_KIND = 20_000;

export function createRecordTombstones(db: DatabaseSync, now: () => number = () => Date.now()) {
  function mark(kind: RecordKind, id: string, at: number = now()): void {
    db.prepare('INSERT INTO backup_tombstones (kind, owner_id, id, deleted_at) VALUES (?, ?, ?, ?) ON CONFLICT(kind, owner_id, id) DO UPDATE SET deleted_at = MAX(deleted_at, excluded.deleted_at)').run(kind, '', id, at);
  }
  function has(kind: RecordKind, id: string): boolean {
    return Boolean(db.prepare("SELECT 1 FROM backup_tombstones WHERE kind = ? AND owner_id = '' AND id = ?").get(kind, id));
  }
  function exportAll(): Array<{ readonly kind: RecordKind; readonly id: string; readonly deletedAt: number }> {
    for (const kind of KINDS) {
      db.prepare('DELETE FROM backup_tombstones WHERE kind = ? AND deleted_at < ?').run(kind, now() - KEEP_MS);
      db.prepare('DELETE FROM backup_tombstones WHERE rowid IN (SELECT rowid FROM backup_tombstones WHERE kind = ? ORDER BY deleted_at DESC LIMIT -1 OFFSET ?)').run(kind, MAX_PER_KIND);
    }
    return (db.prepare("SELECT kind, id, deleted_at FROM backup_tombstones WHERE kind IN ('rule','task_result') ORDER BY kind, id").all() as Array<{ kind: RecordKind; id: string; deleted_at: number }>)
      .map((row) => ({ kind: row.kind, id: row.id, deletedAt: Number(row.deleted_at) }));
  }
  /** Takes deletion marks from a backup; returns how many were valid. Never deletes anything itself. */
  function adopt(list: unknown): number {
    if (!Array.isArray(list)) return 0;
    let adopted = 0;
    for (const item of list.slice(0, MAX_PER_KIND * KINDS.length)) {
      if (!item || typeof item !== 'object') continue;
      const { kind, id, deletedAt } = item as Record<string, unknown>;
      if (!KINDS.includes(kind as RecordKind) || typeof id !== 'string' || !/^(rule|res)_[A-Za-z0-9_-]{1,80}$/.test(id)) continue;
      if (typeof deletedAt !== 'number' || !Number.isSafeInteger(deletedAt) || deletedAt <= 0 || deletedAt > now() + 24 * 60 * 60_000) continue;
      mark(kind as RecordKind, id, deletedAt);
      adopted += 1;
    }
    return adopted;
  }
  return Object.freeze({ mark, has, exportAll, adopt });
}
export type RecordTombstones = ReturnType<typeof createRecordTombstones>;
