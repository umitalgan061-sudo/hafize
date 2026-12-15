// Holding area for records found only in an older second copy of the encrypted backup (Upstash
// once its free quota returns). Nothing here is active: Hafize does not read these notes, rules
// or task results until their owner recovers them one by one, and the owner may also let them go.
// Every entry is encrypted with its owner's key, keyed by kind, owner and id, so running the
// comparison again updates the same row instead of adding another one.
import type { DatabaseSync } from 'node:sqlite';

export type QuarantineKind = 'memory' | 'rule' | 'task_result';
/** recoverable: no deletion mark could exist yet would be missing; unverified: too old to know
 * whether it was deleted; newer: the old copy's version is newer than the active one. */
export type QuarantineDecision = 'recoverable' | 'unverified' | 'newer';
export const QUARANTINE_KINDS: readonly QuarantineKind[] = ['memory', 'rule', 'task_result'];
export const QUARANTINE_DECISIONS: readonly QuarantineDecision[] = ['recoverable', 'unverified', 'newer'];
export const MAX_QUARANTINE = 5_000;
const MAX_PAYLOAD_CHARS = 64_000;
const MAX_REPORTS = 20;

type Cipher = { encrypt(plain: string): string; decrypt(sealed: string): string };
export type QuarantineEntry = {
  readonly kind: QuarantineKind; readonly ownerId: string; readonly id: string; readonly decision: QuarantineDecision;
  readonly version: number; readonly source: string; readonly snapshot: string; readonly firstSeen: number; readonly lastSeen: number;
  readonly payload: Record<string, unknown>;
};
type Row = { kind: QuarantineKind; owner_id: string; id: string; decision: QuarantineDecision; version: number; source: string; snapshot: string; payload_enc: string; first_seen: number; last_seen: number };
export type ReconcileReport = {
  readonly at: string; readonly source: string; readonly snapshot: string; readonly snapshotCreatedAt: string | null;
  /** Per kind: how many records the old copy held and what became of each. */
  readonly kinds: Record<QuarantineKind, Record<string, number>>;
  readonly deletionMarks: { readonly marked: number; readonly keptLocal: number };
  readonly heldTotal: number;
};

const ID = /^[A-Za-z0-9_-]{1,160}$/;

export function createBackupQuarantine({ db, cipherFor, now = () => Date.now() }: { readonly db: DatabaseSync; readonly cipherFor: (ownerId: string) => Cipher; readonly now?: () => number }) {
  const decode = (row: Row): QuarantineEntry | null => {
    try {
      const payload = JSON.parse(cipherFor(row.owner_id).decrypt(row.payload_enc)) as Record<string, unknown>;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
      return Object.freeze({ kind: row.kind, ownerId: row.owner_id, id: row.id, decision: row.decision, version: Number(row.version), source: row.source, snapshot: row.snapshot, firstSeen: Number(row.first_seen), lastSeen: Number(row.last_seen), payload });
    } catch { return null; }
  };
  const valid = (e: { kind: unknown; ownerId: unknown; id: unknown; decision: unknown; version: unknown }) =>
    QUARANTINE_KINDS.includes(e.kind as QuarantineKind) && typeof e.ownerId === 'string' && e.ownerId.length <= 200 && typeof e.id === 'string' && ID.test(e.id)
    && QUARANTINE_DECISIONS.includes(e.decision as QuarantineDecision) && typeof e.version === 'number' && Number.isSafeInteger(e.version) && e.version >= 0;

  function size(): number { return Number((db.prepare('SELECT COUNT(*) AS n FROM backup_quarantine').get() as { n: number }).n); }
  /** Holds one record. 'same' when an identical version is already held, so a second run adds nothing. */
  function hold(entry: { kind: QuarantineKind; ownerId: string; id: string; decision: QuarantineDecision; version: number; source: string; snapshot: string; payload: Record<string, unknown>; firstSeen?: number }): 'added' | 'updated' | 'same' | 'full' | 'invalid' {
    if (!valid(entry)) return 'invalid';
    const sealedPlain = JSON.stringify(entry.payload);
    if (sealedPlain.length > MAX_PAYLOAD_CHARS) return 'invalid';
    const existing = db.prepare('SELECT version, decision FROM backup_quarantine WHERE kind = ? AND owner_id = ? AND id = ?').get(entry.kind, entry.ownerId, entry.id) as { version: number; decision: string } | undefined;
    const at = now();
    if (existing) {
      if (Number(existing.version) > entry.version) return 'same';
      if (Number(existing.version) === entry.version && existing.decision === entry.decision) { db.prepare('UPDATE backup_quarantine SET last_seen = ? WHERE kind = ? AND owner_id = ? AND id = ?').run(at, entry.kind, entry.ownerId, entry.id); return 'same'; }
      db.prepare('UPDATE backup_quarantine SET decision = ?, version = ?, source = ?, snapshot = ?, payload_enc = ?, last_seen = ? WHERE kind = ? AND owner_id = ? AND id = ?')
        .run(entry.decision, entry.version, entry.source.slice(0, 40), entry.snapshot.slice(0, 120), cipherFor(entry.ownerId).encrypt(sealedPlain), at, entry.kind, entry.ownerId, entry.id);
      return 'updated';
    }
    if (size() >= MAX_QUARANTINE) return 'full';
    db.prepare('INSERT INTO backup_quarantine (kind, owner_id, id, decision, version, source, snapshot, payload_enc, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(entry.kind, entry.ownerId, entry.id, entry.decision, entry.version, entry.source.slice(0, 40), entry.snapshot.slice(0, 120), cipherFor(entry.ownerId).encrypt(sealedPlain), entry.firstSeen ?? at, at);
    return 'added';
  }
  function drop(kind: QuarantineKind, ownerId: string, id: string): boolean {
    return Number(db.prepare('DELETE FROM backup_quarantine WHERE kind = ? AND owner_id = ? AND id = ?').run(kind, ownerId, id).changes) > 0;
  }
  /** Removes held copies of a record wherever it is held (any owner scope), e.g. after a deletion mark. */
  function dropEverywhere(kind: QuarantineKind, id: string): number {
    return Number(db.prepare('DELETE FROM backup_quarantine WHERE kind = ? AND id = ?').run(kind, id).changes);
  }
  function get(kind: QuarantineKind, ownerId: string, id: string): QuarantineEntry | null {
    const row = db.prepare('SELECT * FROM backup_quarantine WHERE kind = ? AND owner_id = ? AND id = ?').get(kind, ownerId, id) as Row | undefined;
    return row ? decode(row) : null;
  }
  /** One owner's held records (their own only), newest version first. */
  function list(ownerId: string, { limit = 200 }: { readonly limit?: number } = {}): QuarantineEntry[] {
    const rows = db.prepare('SELECT * FROM backup_quarantine WHERE owner_id = ? ORDER BY version DESC, id LIMIT ?').all(ownerId, Math.min(Math.max(limit, 1), 1_000)) as unknown as Row[];
    return rows.map(decode).filter((e): e is QuarantineEntry => e !== null);
  }
  /** Counts per kind and decision, for the admin centre. No owners, ids or text. */
  function counts(): Record<QuarantineKind, Record<QuarantineDecision, number>> {
    const out = Object.fromEntries(QUARANTINE_KINDS.map((k) => [k, Object.fromEntries(QUARANTINE_DECISIONS.map((d) => [d, 0]))])) as Record<QuarantineKind, Record<QuarantineDecision, number>>;
    for (const row of db.prepare('SELECT kind, decision, COUNT(*) AS n FROM backup_quarantine GROUP BY kind, decision').all() as Array<{ kind: QuarantineKind; decision: QuarantineDecision; n: number }>) {
      if (out[row.kind] && row.decision in out[row.kind]) out[row.kind][row.decision] = Number(row.n);
    }
    return out;
  }
  /** Every held record, decrypted, for the encrypted backup snapshot (so a disk wipe loses nothing). */
  function exportAll(): QuarantineEntry[] {
    return (db.prepare('SELECT * FROM backup_quarantine ORDER BY kind, owner_id, id').all() as unknown as Row[]).map(decode).filter((e): e is QuarantineEntry => e !== null);
  }
  /** Takes held records back from this server's own backup. `skip` says which are known deleted or already active. */
  function adopt(list: unknown, skip: (entry: QuarantineEntry) => boolean): number {
    if (!Array.isArray(list)) return 0;
    let adopted = 0;
    for (const raw of list.slice(0, MAX_QUARANTINE)) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      if (!valid(e as Parameters<typeof valid>[0]) || !e.payload || typeof e.payload !== 'object' || Array.isArray(e.payload)) continue;
      const entry = { kind: e.kind as QuarantineKind, ownerId: e.ownerId as string, id: e.id as string, decision: e.decision as QuarantineDecision, version: e.version as number, source: String(e.source ?? 'backup'), snapshot: String(e.snapshot ?? ''), payload: e.payload as Record<string, unknown>, firstSeen: Number.isSafeInteger(e.firstSeen) ? Number(e.firstSeen) : now(), lastSeen: now() };
      if (skip(entry)) continue;
      const outcome = hold(entry);
      if (outcome === 'added' || outcome === 'updated') adopted += 1;
    }
    return adopted;
  }
  function saveReport(report: ReconcileReport): void {
    db.prepare('INSERT OR REPLACE INTO backup_reconcile_log (id, at, report) VALUES (?, ?, ?)').run(`${report.source}:${report.snapshot}`, Date.parse(report.at) || now(), JSON.stringify(report));
    db.prepare('DELETE FROM backup_reconcile_log WHERE id NOT IN (SELECT id FROM backup_reconcile_log ORDER BY at DESC LIMIT ?)').run(MAX_REPORTS);
  }
  function reports(limit = 5): ReconcileReport[] {
    return (db.prepare('SELECT report FROM backup_reconcile_log ORDER BY at DESC LIMIT ?').all(Math.min(Math.max(limit, 1), MAX_REPORTS)) as Array<{ report: string }>).flatMap((row) => { try { return [JSON.parse(row.report) as ReconcileReport]; } catch { return []; } });
  }
  function adoptReports(list: unknown): void {
    if (!Array.isArray(list)) return;
    for (const raw of list.slice(0, MAX_REPORTS)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as ReconcileReport;
      if (typeof r.at !== 'string' || typeof r.source !== 'string' || typeof r.snapshot !== 'string' || !r.kinds || typeof r.kinds !== 'object') continue;
      if (db.prepare('SELECT 1 FROM backup_reconcile_log WHERE id = ?').get(`${r.source}:${r.snapshot}`)) continue;
      saveReport(r);
    }
  }
  return Object.freeze({ hold, drop, dropEverywhere, get, list, counts, exportAll, adopt, size, saveReport, reports, adoptReports });
}
export type BackupQuarantine = ReturnType<typeof createBackupQuarantine>;
