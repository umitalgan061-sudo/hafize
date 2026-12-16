// Long-term memory backend: put / query / delete / export / purge per owner and namespace.
// Content and vectors are encrypted at rest with the owner's data key (shared and public
// namespaces use their own keys). Retrieval is hybrid: dense (embedding cosine) + sparse (BM25 over
// keyed token hashes) fused with reciprocal-rank fusion, plus metadata filters and a recency boost.
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from './hafize-db.ts';
import type { EnvelopeCrypto, OwnerCipher } from './envelope-crypto.ts';
import { containsPlaintextCredential } from './plaintext-credential-policy.ts';

export const MEMORY_KINDS = Object.freeze(['semantic', 'episodic', 'procedural'] as const);
export const MEMORY_NAMESPACES = Object.freeze(['private', 'shared', 'public'] as const);
export type MemoryKind = typeof MEMORY_KINDS[number];
export type MemoryNamespace = typeof MEMORY_NAMESPACES[number];

export const MEMORY_BACKEND_LIMITS = Object.freeze({ maxContent: 4_000, maxTags: 12, maxTag: 40, maxPerOwner: 5_000, topK: 50 });

export interface MemoryRecord {
  readonly id: string;
  readonly namespace: MemoryNamespace;
  readonly kind: MemoryKind;
  readonly content: string;
  readonly tags: readonly string[];
  readonly source: string;
  readonly sourceRef: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt: string | null;
}
export interface ScoredMemory extends MemoryRecord {
  readonly score: number;
  readonly signals: { readonly dense: number | null; readonly sparse: number | null };
}
export interface MemoryFilter {
  readonly tags?: readonly string[];
  readonly since?: number;
  readonly until?: number;
  readonly source?: string;
}
type Embedder = (texts: readonly string[], options: { kind: 'query' | 'passage'; signal?: AbortSignal | undefined; requiredModel?:string }) => Promise<{ vectors: number[][]; model: string } | null>;

export class MemoryBackendError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.name = 'MemoryBackendError'; this.code = code; this.status = status; }
}

const STOPWORDS = new Set('ve veya ile de da ki bu şu o bir için gibi çok daha en mi mı mu mü ne ama fakat ise ya the a an of to in on and or is are was be it this that'.split(' ').map((word) => foldTurkish(word)));

function foldTurkish(value: string): string {
  return value.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Search tokens: folded, stop words removed, cut to a 6-letter stem so Turkish suffixes still match. */
export function tokenize(text: string): string[] {
  const tokens = foldTurkish(String(text)).split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !STOPWORDS.has(token));
  return [...new Set(tokens.map((token) => (/^\d+$/.test(token) ? token : token.slice(0, 6))))].slice(0, 400);
}

// Common Turkish inflection endings, on folded text (ı→i, ş→s, ğ→g, ü→u, ö→o, ç→c), longest first.
const TR_SUFFIXES = ['lerinden','larindan','lerinde','larinda','lerini','larini','imizin','umuzun','inizin','unuzun','leri','lari','imiz','umuz','iniz','unuz','ndan','nden','daki','deki','taki','teki','dan','den','tan','ten','nin','nun','nda','nde','yla','yle','ler','lar','sin','sun','ini','unu','yi','yu','ye','ya','si','su','in','un','im','um','da','de','ta','te','na','ne','ni','nu','ki','la','le','i','u','e','a','m','n']
  .sort((a, b) => b.length - a.length);
const SOFTENED: Readonly<Record<string, string>> = { b: 'p', d: 't', g: 'k' };

/** A rough root for a folded Turkish word: up to three endings removed, root kept at 3+ letters, final b/d/g hardened (kitab → kitap). */
export function turkishStem(folded: string): string {
  let word = folded;
  for (let round = 0; round < 3; round += 1) {
    const suffix = TR_SUFFIXES.find((ending) => word.endsWith(ending) && word.length - ending.length >= 3);
    if (!suffix) break;
    word = word.slice(0, -suffix.length);
  }
  const last = word.at(-1) ?? '';
  return SOFTENED[last] ? word.slice(0, -1) + SOFTENED[last] : word;
}

/** Index and query tokens for memory search: the usual tokens plus a rough Turkish root of each word,
 * so "arabamın" and "arabanın" meet. Old index rows keep matching through the usual tokens. */
export function searchTokens(text: string): string[] {
  const words = foldTurkish(String(text)).split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !STOPWORDS.has(token) && !/^\d+$/.test(token));
  const roots = words.map((word) => 'r:' + turkishStem(word).slice(0, 6)).filter((root) => root.length >= 5);
  return [...new Set([...tokenize(text), ...roots])].slice(0, 600);
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0; let na = 0; let nb = 0;
  for (let index = 0; index < a.length; index += 1) { const x = a[index]!; const y = b[index]!; dot += x * y; na += x * x; nb += y * y; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function cleanContent(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim() : '';
  if (!text) throw new MemoryBackendError('INVALID_MEMORY_CONTENT');
  if (text.length > MEMORY_BACKEND_LIMITS.maxContent) throw new MemoryBackendError('MEMORY_CONTENT_TOO_LONG');
  if (containsPlaintextCredential(text)) throw new MemoryBackendError('MEMORY_SECRET_BLOCKED', 403);
  return text;
}
function cleanTags(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new MemoryBackendError('INVALID_MEMORY_TAGS');
  return [...new Set(value.map((tag) => String(tag).replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr').slice(0, MEMORY_BACKEND_LIMITS.maxTag)).filter(Boolean))].slice(0, MEMORY_BACKEND_LIMITS.maxTags);
}
export function newMemoryId(): string {
  return 'm' + Date.now().toString(36) + randomBytes(3).toString('hex');
}

const KEY_OWNER: Readonly<Record<MemoryNamespace, (ownerId: string) => string>> = Object.freeze({
  private: (ownerId: string) => ownerId,
  shared: () => '__shared__',
  public: () => '__public__'
});

/**
 * A conversation is consolidated once it has been quiet this long. Render Free sleeps
 * after 15 minutes without traffic, so this must leave room for a background pass
 * (every CONSOLIDATE_TICK_MS) before the instance goes to sleep.
 */
export const CONSOLIDATE_IDLE_MS = 6 * 60 * 1000;
export const CONSOLIDATE_TICK_MS = 3 * 60 * 1000;

export function createMemoryBackend({ db, crypto, embed = null, now = () => Date.now() }: { readonly db: DatabaseSync; readonly crypto: EnvelopeCrypto; readonly embed?: Embedder | null; readonly now?: () => number }) {
  const vectorCache=new Map<string,{model:string;vectors:Map<string,Float32Array>}>();
  const MAX_SCOPE_COORDINATES=500_000,MAX_CACHED_SCOPES=3;

  const cipherFor = (ownerId: string, namespace: MemoryNamespace): OwnerCipher => crypto.forOwner(KEY_OWNER[namespace](ownerId));
  const ownerScope = (ownerId: string, namespace: MemoryNamespace) => (namespace === 'private' ? ownerId : KEY_OWNER[namespace](ownerId));

  function assertNamespace(value: unknown): MemoryNamespace {
    const namespace = (value === undefined ? 'private' : value) as MemoryNamespace;
    if (!MEMORY_NAMESPACES.includes(namespace)) throw new MemoryBackendError('INVALID_MEMORY_NAMESPACE');
    return namespace;
  }
  function assertKind(value: unknown): MemoryKind {
    const kind = (value === undefined ? 'semantic' : value) as MemoryKind;
    if (!MEMORY_KINDS.includes(kind)) throw new MemoryBackendError('INVALID_MEMORY_KIND');
    return kind;
  }

  function decode(row: Record<string, unknown>): MemoryRecord {
    const namespace = row.namespace as MemoryNamespace;
    const cipher = crypto.forOwner(namespace === 'private' ? String(row.owner_id) : KEY_OWNER[namespace](''));
    return Object.freeze({
      id: String(row.id),
      namespace,
      kind: row.kind as MemoryKind,
      content: cipher.decrypt(String(row.content_enc)),
      tags: Object.freeze(JSON.parse(String(row.tags || '[]')) as string[]),
      source: String(row.source),
      sourceRef: String(row.source_ref || ''),
      createdAt: new Date(Number(row.created_at)).toISOString(),
      updatedAt: new Date(Number(row.updated_at)).toISOString(),
      expiresAt: row.expires_at === null || row.expires_at === undefined ? null : new Date(Number(row.expires_at)).toISOString()
    });
  }

  function indexTokens(rid: number, cipher: OwnerCipher, content: string, tags: readonly string[]): void {
    db.prepare('DELETE FROM memory_fts WHERE rowid = ?').run(rid);
    const tokens = searchTokens(`${content} ${tags.join(' ')}`).map((token) => cipher.tokenHash(token));
    if (tokens.length) db.prepare('INSERT INTO memory_fts (rowid, tokens) VALUES (?, ?)').run(rid, tokens.join(' '));
  }

  async function storeEmbedding(id: string, scope: string, cipher: OwnerCipher, content: string,signal?:AbortSignal): Promise<void> {
    if (!embed) return;
    try {
      const before=db.prepare('SELECT rid, content_enc, embedding_enc, embedding_model FROM memories WHERE id = ? AND owner_id = ?').get(id,scope) as {rid:number;content_enc:string;embedding_enc:string|null;embedding_model:string}|undefined;
      if(!before||cipher.decrypt(before.content_enc)!==content)return;
      const result = await embed([content], { kind: 'passage',signal });
      signal?.throwIfAborted();
      if (!result?.vectors[0] || !result.vectors[0].length || !result.vectors[0].every(Number.isFinite)) return;
      const saved=db.prepare('UPDATE memories SET embedding_enc = ?, embedding_model = ? WHERE id = ? AND owner_id = ? AND rid = ? AND content_enc = ? AND embedding_enc IS ? AND embedding_model IS ?').run(cipher.encryptVector(result.vectors[0]), result.model, id,scope,before.rid,before.content_enc,before.embedding_enc,before.embedding_model);
      if(Number(saved.changes)>0)vectorCache.delete(scope);
    } catch { /* retrieval falls back to BM25 for this record */ }
  }

  async function put(input: {
    readonly ownerId: string; readonly content: unknown; readonly namespace?: unknown; readonly kind?: unknown; readonly tags?: unknown;
    readonly source?: string; readonly sourceRef?: string; readonly ttlMs?: number | undefined; readonly consentScope?: string | undefined; readonly id?: string | undefined; readonly deferEmbedding?: boolean;
  }): Promise<MemoryRecord & { readonly created: boolean }> {
    const ownerId = String(input.ownerId || '');
    if (!ownerId) throw new MemoryBackendError('INVALID_OWNER');
    const namespace = assertNamespace(input.namespace);
    // Writing outside the private namespace widens who can read the note, so it needs explicit consent.
    if (namespace !== 'private' && input.consentScope !== namespace) throw new MemoryBackendError('MEMORY_NAMESPACE_CONSENT_REQUIRED', 403);
    const kind = assertKind(input.kind);
    const content = cleanContent(input.content);
    const tags = cleanTags(input.tags);
    const source = String(input.source || 'user').slice(0, 40);
    const sourceRef = String(input.sourceRef || '').slice(0, 120);
    const ttl = Number(input.ttlMs);
    const expiresAt = Number.isFinite(ttl) && ttl > 0 ? now() + ttl : null;
    const scope = ownerScope(ownerId, namespace);
    const cipher = cipherFor(ownerId, namespace);
    const existing = listRows(scope, { namespace, kind }).find((row) => row.content.toLocaleLowerCase('tr') === content.toLocaleLowerCase('tr'));
    if (existing) return { ...existing, created: false };
    const count = Number((db.prepare('SELECT COUNT(*) AS n FROM memories WHERE owner_id = ?').get(scope) as { n: number }).n);
    if (count >= MEMORY_BACKEND_LIMITS.maxPerOwner) throw new MemoryBackendError('MEMORY_FULL', 409);
    const id = input.id && /^[A-Za-z0-9_-]{1,40}$/.test(input.id) ? input.id : newMemoryId();
    const timestamp = now();
    transaction(db, () => {
      // Writing the note again (an undo, or the user saving it anew) ends its deletion.
      db.prepare("DELETE FROM backup_tombstones WHERE kind = 'memory' AND owner_id = ? AND id = ?").run(scope, id);
      if (sourceRef) {
        for (const old of db.prepare('SELECT rid FROM memories WHERE owner_id = ? AND source = ? AND source_ref = ?').all(scope, source, sourceRef) as Array<{ rid: number }>) {
          db.prepare('DELETE FROM memory_fts WHERE rowid = ?').run(old.rid);
          db.prepare('DELETE FROM memories WHERE rid = ?').run(old.rid);
        }
        vectorCache.delete(scope);
      }
      const result = db.prepare('INSERT INTO memories (id, owner_id, namespace, kind, content_enc, tags, source, source_ref, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, scope, namespace, kind, cipher.encrypt(content), JSON.stringify(tags), source, sourceRef, timestamp, timestamp, expiresAt);
      indexTokens(Number(result.lastInsertRowid), cipher, content, tags);
    });
    const saved=get(ownerId,id)!;
    if(!input.deferEmbedding)await storeEmbedding(id, scope, cipher, content);
    return { ...saved, created: true };
  }

  function get(ownerId: string, id: string): MemoryRecord | null {
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND (owner_id = ? OR namespace IN ('shared', 'public')) AND (expires_at IS NULL OR expires_at > ?)").get(id, ownerId, now()) as Record<string, unknown> | undefined;
    return row ? decode(row) : null;
  }

  function listRows(scope: string, { namespace, kind, limit = 1_000 }: { readonly namespace?: MemoryNamespace; readonly kind?: MemoryKind; readonly limit?: number } = {}): MemoryRecord[] {
    const clauses = ['owner_id = ?', '(expires_at IS NULL OR expires_at > ?)'];
    const params: Array<string | number> = [scope, now()];
    if (namespace) { clauses.push('namespace = ?'); params.push(namespace); }
    if (kind) { clauses.push('kind = ?'); params.push(kind); }
    params.push(Math.min(Math.max(limit, 1), 5_000));
    return (db.prepare(`SELECT * FROM memories WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`).all(...params) as Array<Record<string, unknown>>).map(decode);
  }

  function list(ownerId: string, options: { readonly namespace?: unknown; readonly kind?: unknown; readonly limit?: number } = {}): MemoryRecord[] {
    const kind = options.kind === undefined || options.kind === '' ? undefined : assertKind(options.kind);
    const namespaces = options.namespace === undefined || options.namespace === '' ? MEMORY_NAMESPACES : [assertNamespace(options.namespace)];
    return namespaces.flatMap((namespace) => listRows(ownerScope(ownerId, namespace), { namespace, ...(kind ? { kind } : {}), limit: options.limit ?? 500 }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, options.limit ?? 500);
  }

  async function update(ownerId: string, id: string, changes: { readonly content?: unknown; readonly tags?: unknown }): Promise<MemoryRecord> {
    const row = db.prepare('SELECT * FROM memories WHERE id = ? AND owner_id = ? AND (expires_at IS NULL OR expires_at > ?)').get(id, ownerId, now()) as Record<string, unknown> | undefined;
    if (!row) throw new MemoryBackendError('MEMORY_NOT_FOUND', 404);
    const current = decode(row);
    const content = changes.content === undefined ? current.content : cleanContent(changes.content);
    const tags = changes.tags === undefined ? [...current.tags] : cleanTags(changes.tags);
    const cipher = cipherFor(ownerId, current.namespace);
    transaction(db, () => {
      if(content===current.content)db.prepare('UPDATE memories SET tags = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(JSON.stringify(tags),now(),id,ownerId);
      else db.prepare("UPDATE memories SET content_enc = ?, tags = ?, updated_at = ?, embedding_enc = NULL, embedding_model = '' WHERE id = ? AND owner_id = ?").run(cipher.encrypt(content),JSON.stringify(tags),now(),id,ownerId);
      indexTokens(Number(row.rid), cipher, content, tags);
    });
    const saved=get(ownerId,id)!;
    if (content !== current.content) {vectorCache.delete(ownerId);await storeEmbedding(id, ownerId, cipher, content);}
    return saved;
  }

  function tombstone(scope: string, id: string, at: number): void {
    db.prepare("INSERT INTO backup_tombstones (kind, owner_id, id, deleted_at) VALUES ('memory', ?, ?, ?) ON CONFLICT(kind, owner_id, id) DO UPDATE SET deleted_at = MAX(deleted_at, excluded.deleted_at)").run(scope, id, at);
  }
  /** Tombstones older than this are dropped: every backup older than that has long rotated out. */
  const TOMBSTONE_KEEP_MS = 400 * 24 * 60 * 60_000;
  const MAX_TOMBSTONES = 50_000;
  function pruneTombstones(): void {
    db.prepare("DELETE FROM backup_tombstones WHERE kind = 'memory' AND deleted_at < ?").run(now() - TOMBSTONE_KEEP_MS);
    db.prepare("DELETE FROM backup_tombstones WHERE rowid IN (SELECT rowid FROM backup_tombstones WHERE kind = 'memory' ORDER BY deleted_at DESC LIMIT -1 OFFSET ?)").run(MAX_TOMBSTONES);
  }
  /** Deletions for the encrypted backup: owner scope, id and time only. */
  function tombstones(): Array<{ readonly ownerScope: string; readonly id: string; readonly deletedAt: number }> {
    pruneTombstones();
    return (db.prepare("SELECT owner_id, id, deleted_at FROM backup_tombstones WHERE kind = 'memory' ORDER BY owner_id, id").all() as Array<{ owner_id: string; id: string; deleted_at: number }>).map((row) => ({ ownerScope: row.owner_id, id: row.id, deletedAt: Number(row.deleted_at) }));
  }
  /** True when this note was deleted at or after the given version time. */
  function isDeleted(ownerId: string, namespace: unknown, id: string, updatedAt: string): boolean {
    const scope = ownerScope(ownerId, MEMORY_NAMESPACES.includes(namespace as MemoryNamespace) ? namespace as MemoryNamespace : 'private');
    const row = db.prepare("SELECT deleted_at FROM backup_tombstones WHERE kind = 'memory' AND owner_id = ? AND id = ?").get(scope, id) as { deleted_at: number } | undefined;
    if (!row) return false;
    const version = Date.parse(updatedAt);
    return !Number.isFinite(version) || Number(row.deleted_at) >= version;
  }
  /** Records deletions from an older copy without touching anything active here: a mark is kept
   * only where this server has no note with that id, otherwise the local note wins and is counted. */
  function markTombstonesIfAbsent(list: unknown): { marked: number; keptLocal: number } {
    let marked = 0, keptLocal = 0;
    if (!Array.isArray(list)) return { marked, keptLocal };
    transaction(db, () => {
      for (const item of list.slice(0, MAX_TOMBSTONES)) {
        if (!item || typeof item !== 'object') continue;
        const { ownerScope: scope, id, deletedAt } = item as Record<string, unknown>;
        if (typeof scope !== 'string' || scope.length > 200 || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || typeof deletedAt !== 'number' || !Number.isSafeInteger(deletedAt) || deletedAt <= 0 || deletedAt > now() + 24 * 60 * 60_000) continue;
        if (db.prepare('SELECT 1 FROM memories WHERE owner_id = ? AND id = ?').get(scope, id)) { keptLocal += 1; continue; }
        tombstone(scope, id, deletedAt); marked += 1;
      }
    });
    return { marked, keptLocal };
  }
  /** The owner chose to let a held (never restored) note go: remember it as deleted, unless a note
   * with that id is active here, which stays as it is. */
  function markDeletedIfAbsent(ownerId: string, namespace: unknown, id: string): boolean {
    const scope = ownerScope(ownerId, MEMORY_NAMESPACES.includes(namespace as MemoryNamespace) ? namespace as MemoryNamespace : 'private');
    return markTombstonesIfAbsent([{ ownerScope: scope, id, deletedAt: now() }]).marked === 1;
  }
  /** Takes deletions from a backup: records them and removes local copies that are not newer. */
  function adoptTombstones(list: unknown): number {
    if (!Array.isArray(list)) return 0;
    let applied = 0;
    transaction(db, () => {
      for (const item of list.slice(0, MAX_TOMBSTONES)) {
        if (!item || typeof item !== 'object') continue;
        const { ownerScope: scope, id, deletedAt } = item as Record<string, unknown>;
        if (typeof scope !== 'string' || scope.length > 200 || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || typeof deletedAt !== 'number' || !Number.isSafeInteger(deletedAt) || deletedAt <= 0 || deletedAt > now() + 24 * 60 * 60_000) continue;
        tombstone(scope, id, deletedAt);
        const row = db.prepare('SELECT rid, updated_at FROM memories WHERE owner_id = ? AND id = ?').get(scope, id) as { rid: number; updated_at: number } | undefined;
        if (row && Number(row.updated_at) <= deletedAt) {
          db.prepare('DELETE FROM memory_fts WHERE rowid = ?').run(row.rid);
          db.prepare('DELETE FROM memories WHERE rid = ?').run(row.rid);
          vectorCache.delete(scope);
          applied += 1;
        }
      }
    });
    return applied;
  }

  /** Deletes notes. A deletion leaves a tombstone (id and time only) so a backup taken before it
   * cannot bring the note back; `replace` is for a restore that writes a newer copy at once. */
  function remove(ownerId: string, ids: readonly string[], { replace = false }: { readonly replace?: boolean } = {}): number {
    let removed = 0;
    transaction(db, () => {
      for (const id of ids.slice(0, 500)) {
        const row = db.prepare('SELECT rid FROM memories WHERE id = ? AND owner_id = ?').get(id, ownerId) as { rid: number } | undefined;
        if (!row) continue;
        db.prepare('DELETE FROM memory_fts WHERE rowid = ?').run(row.rid);
        db.prepare('DELETE FROM memories WHERE rid = ?').run(row.rid);
        if (!replace) tombstone(ownerId, id, now());
        removed += 1;
      }
    });
    vectorCache.delete(ownerId);
    return removed;
  }

  function removeBySourceRef(ownerId: string, source: string, sourceRef: string): number {
    const row = db.prepare('SELECT id FROM memories WHERE owner_id = ? AND source = ? AND source_ref = ?').get(ownerId, source, sourceRef) as { id: string } | undefined;
    return row ? remove(ownerId, [row.id]) : 0;
  }

  /** Delete memories and episodes only. The owner key is also used by unrelated documents and task results; never destroy it here. */
  function purge(ownerId: string): number {
    let removed = 0;
    transaction(db, () => {
      for (const row of db.prepare('SELECT id FROM memories WHERE owner_id = ?').all(ownerId) as Array<{ id: string }>) tombstone(ownerId, row.id, now());
      db.prepare('DELETE FROM memory_fts WHERE rowid IN (SELECT rid FROM memories WHERE owner_id = ?)').run(ownerId);
      removed = Number(db.prepare('DELETE FROM memories WHERE owner_id = ?').run(ownerId).changes);
      db.prepare('DELETE FROM episodes WHERE owner_id = ?').run(ownerId);
    });
    vectorCache.delete(ownerId);
    return removed;
  }

  function exportJsonl(ownerId: string): string {
    return listRows(ownerId, { limit: 5_000 }).map((record) => JSON.stringify(record)).join('\n') + '\n';
  }

  async function importJsonl(ownerId: string, text: string, { source = 'import' }: { readonly source?: string } = {}): Promise<{ imported: number; skipped: number }> {
    let imported = 0; let skipped = 0;
    for (const line of String(text).split(/\r?\n/).slice(0, 5_000)) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line) as Record<string, unknown>;
        // Validate before touching an existing note; import never widens visibility.
        if(!item||typeof item!=='object'||Array.isArray(item)||(item.namespace!==undefined&&item.namespace!=='private')){skipped++;continue;}
        const content=cleanContent(item.content),tags=cleanTags(item.tags),kind=assertKind(item.kind);
        const expiry=item.expiresAt===null||item.expiresAt===undefined?null:Date.parse(String(item.expiresAt));
        if(expiry!==null&&(!Number.isFinite(expiry)||expiry<=now())){skipped++;continue;}
        const existing = typeof item.id === 'string' ? get(ownerId, item.id) : null;
        if(existing){
          const importedAt=typeof item.updatedAt==='string'?Date.parse(item.updatedAt):NaN;
          if(existing.namespace!=='private'||!Number.isFinite(importedAt)||Date.parse(existing.updatedAt)>=importedAt){skipped++;continue;}
          // Keep local provenance, kind and expiry rather than deleting/recreating the row.
          await update(ownerId,existing.id,{content,tags});imported++;continue;
        }
        const result = await put({ ownerId, content, kind, tags, source: typeof item.source === 'string' ? item.source : source, sourceRef: typeof item.sourceRef === 'string' ? item.sourceRef : '', id: typeof item.id === 'string' ? item.id : undefined, ...(expiry!==null?{ttlMs:expiry-now()}:{}) });
        if (result.created) imported += 1; else skipped += 1;
      } catch { skipped += 1; }
    }
    return { imported, skipped };
  }

  function* vectorsFor(scope:string,namespace:MemoryNamespace,model:string):Generator<[string,Float32Array]> {
    const cached=vectorCache.get(scope);
    if(cached?.model===model){vectorCache.delete(scope);vectorCache.set(scope,cached);yield* cached.vectors;return;}
    const cipher=crypto.forOwner(namespace==='private'?scope:KEY_OWNER[namespace](''));
    let staged:Map<string,Float32Array>|null=new Map(),coordinates=0;
    const rows=db.prepare('SELECT id, embedding_enc FROM memories WHERE owner_id = ? AND embedding_model = ? AND embedding_enc IS NOT NULL').iterate(scope,model);
    for(const row of rows){
      let vector:Float32Array;
      try{vector=cipher.decryptVector(String(row.embedding_enc));}catch{continue;}
      if(staged){coordinates+=vector.length;if(coordinates<=MAX_SCOPE_COORDINATES)staged.set(String(row.id),vector);else staged=null;}
      yield [String(row.id),vector];
    }
    if(staged){vectorCache.delete(scope);vectorCache.set(scope,{model,vectors:staged});while(vectorCache.size>MAX_CACHED_SCOPES){const first=vectorCache.keys().next().value;if(first===undefined)break;vectorCache.delete(first);}}
  }

  async function query({ ownerId, query: text, namespaces, kinds, topK = 8, filter = {},signal,embeddingTimeoutMs }: {
    readonly ownerId: string; readonly query: string; readonly namespaces?: readonly unknown[]; readonly kinds?: readonly unknown[]; readonly topK?: number; readonly filter?: MemoryFilter; readonly signal?:AbortSignal|undefined; readonly embeddingTimeoutMs?:number;
  }): Promise<ScoredMemory[]> {
    const queryText = String(text || '').trim().slice(0, 2_000);
    const scopes = (namespaces?.length ? namespaces.map(assertNamespace) : [...MEMORY_NAMESPACES]);
    const allowedKinds = kinds?.length ? new Set(kinds.map(assertKind)) : null;
    const limit = Math.min(Math.max(Math.trunc(topK), 1), MEMORY_BACKEND_LIMITS.topK);
    signal?.throwIfAborted();
    const hasDeadline=Number.isFinite(embeddingTimeoutMs)&&Number(embeddingTimeoutMs)>0;
    const deadline=hasDeadline?AbortSignal.timeout(Math.max(1,Math.min(30000,Math.floor(Number(embeddingTimeoutMs))))):undefined;
    const embeddingSignal=deadline&&signal?AbortSignal.any([deadline,signal]):deadline??signal;
    const queryEmbedding = queryText && embed ? await embed([queryText], { kind: 'query',signal:embeddingSignal }).catch(() => null) : null;
    signal?.throwIfAborted();
    const queryVector = queryEmbedding?.vectors[0] ?? null;
    const candidates = new Map<string, { record: MemoryRecord; dense: number | null; sparse: number | null; denseRank: number; sparseRank: number }>();
    const filterTags = filter.tags?.length ? cleanTags(filter.tags) : [];
    const accept = (record: MemoryRecord) => (!allowedKinds || allowedKinds.has(record.kind))
      && (!filterTags.length || filterTags.every((tag) => record.tags.includes(tag)))
      && (!filter.source || record.source === filter.source)
      && (!filter.since || Date.parse(record.createdAt) >= filter.since)
      && (!filter.until || Date.parse(record.createdAt) <= filter.until);

    for (const namespace of scopes) {
      signal?.throwIfAborted();
      const scope = ownerScope(ownerId, namespace);
      const cipher = cipherFor(ownerId, namespace);
      const records = new Map(listRows(scope, { namespace, limit: 5_000 }).filter(accept).map((record) => [record.id, record]));
      if (!records.size) continue;
      if (queryText) {
        const hashed = searchTokens(queryText).map((token) => `"${cipher.tokenHash(token)}"`);
        if (hashed.length) {
          const rows = db.prepare(`SELECT m.id AS id, bm25(memory_fts) AS rank FROM memory_fts JOIN memories m ON m.rid = memory_fts.rowid WHERE memory_fts MATCH ? AND m.owner_id = ? ORDER BY rank LIMIT 200`).all(hashed.join(' OR '), scope) as Array<{ id: string; rank: number }>;
          rows.forEach((row, index) => {
            const record = records.get(row.id);
            if (!record) return;
            const entry = candidates.get(row.id) ?? { record, dense: null, sparse: null, denseRank: Infinity, sparseRank: Infinity };
            entry.sparse = -Number(row.rank);
            entry.sparseRank = index;
            candidates.set(row.id, entry);
          });
        }
      }
      if (queryVector) {
        const scores:{id:string;similarity:number}[]=[];
        for(const [id,vector] of vectorsFor(scope,namespace,queryEmbedding!.model)){signal?.throwIfAborted();if(records.has(id)&&vector.length===queryVector.length){const similarity=cosine(queryVector,vector);if(Number.isFinite(similarity)&&similarity>=0.15)scores.push({id,similarity});}}
        const scored=scores.sort((a,b)=>b.similarity-a.similarity).slice(0,200);
        scored.forEach((item, index) => {
          if (item.similarity < 0.15) return;
          const entry = candidates.get(item.id) ?? { record: records.get(item.id)!, dense: null, sparse: null, denseRank: Infinity, sparseRank: Infinity };
          entry.dense = item.similarity;
          entry.denseRank = index;
          candidates.set(item.id, entry);
        });
      }
      if (!queryText) for (const record of records.values()) candidates.set(record.id, { record, dense: null, sparse: null, denseRank: Infinity, sparseRank: Infinity });
    }
    const nowMs = now();
    return [...candidates.values()].map((entry) => {
      const rrf = (Number.isFinite(entry.denseRank) ? 1 / (60 + entry.denseRank) : 0) + (Number.isFinite(entry.sparseRank) ? 1 / (60 + entry.sparseRank) : 0);
      const ageDays = Math.max(0, (nowMs - Date.parse(entry.record.updatedAt)) / 86_400_000);
      const recency = 0.002 * Math.exp(-ageDays / 30);
      return { ...entry.record, score: Math.round((rrf + recency) * 1e6) / 1e6, signals: { dense: entry.dense === null ? null : Math.round(entry.dense * 1000) / 1000, sparse: entry.sparse === null ? null : Math.round(entry.sparse * 1000) / 1000 } };
    }).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Computes vectors for records stored while the embedding service was unavailable. */
  async function backfillEmbeddings(limit = 50,signal?:AbortSignal): Promise<number> {
    if (!embed) return 0;
    const rows = db.prepare('SELECT rid, id, owner_id, namespace, content_enc FROM memories WHERE embedding_enc IS NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY rid LIMIT ?').all(now(),Math.max(1,Math.min(100,Math.floor(Number(limit)||50)))) as Array<Record<string, unknown>>;
    let done = 0;
    for (const row of rows) {
      if(signal?.aborted)break;
      const namespace = row.namespace as MemoryNamespace;
      const cipher = crypto.forOwner(namespace === 'private' ? String(row.owner_id) : KEY_OWNER[namespace](''));
      const before=db.prepare('SELECT embedding_enc FROM memories WHERE rid = ? AND owner_id = ? AND id = ?').get(Number(row.rid),String(row.owner_id),String(row.id)) as {embedding_enc:string|null}|undefined;
      if(!before||before.embedding_enc)continue;
      let content:string;try{content=cipher.decrypt(String(row.content_enc));}catch{continue;}
      await storeEmbedding(String(row.id),String(row.owner_id),cipher,content,signal);
      const after=db.prepare('SELECT embedding_enc FROM memories WHERE rid = ? AND owner_id = ? AND id = ?').get(Number(row.rid),String(row.owner_id),String(row.id)) as {embedding_enc:string|null}|undefined;
      if(after?.embedding_enc)done+=1;else break;
    }
    return done;
  }

  // Explicit per-owner migration. Stored note text is unchanged; existing vectors
  // are replaced only after an exact-model result and compare-and-swap succeeds.
  // No shared/public records are selected and no automatic cross-provider transfer.
  function migrationCoverage(ownerId:string,targetModel:string){
    const row=db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN embedding_enc IS NOT NULL AND embedding_model=? THEN 1 ELSE 0 END),0) AS ready FROM memories WHERE owner_id=? AND namespace='private' AND (expires_at IS NULL OR expires_at>?)").get(targetModel,ownerId,now()) as {total:number;ready:number};
    return {total:Number(row.total),ready:Number(row.ready),remaining:Number(row.total)-Number(row.ready)};
  }
  async function migrateEmbeddings(ownerId:string,targetModel:string,limit=2,signal?:AbortSignal){
    if(!ownerId||!targetModel||targetModel.length>260||!embed)throw new MemoryBackendError('EMBED_MIGRATION_NOT_CONFIGURED',503);
    const rows=db.prepare("SELECT rid,id,content_enc,embedding_enc,embedding_model FROM memories WHERE owner_id=? AND namespace='private' AND (expires_at IS NULL OR expires_at>?) AND (embedding_enc IS NULL OR embedding_model<>?) ORDER BY rid LIMIT ?").all(ownerId,now(),targetModel,Math.max(1,Math.min(2,Math.floor(Number(limit)||2)))) as Array<{rid:number;id:string;content_enc:string;embedding_enc:string|null;embedding_model:string}>;
    let attempted=0,migrated=0,skipped=0;let state:'complete'|'partial'|'unavailable'|'cancelled'='partial';
    const cipher=cipherFor(ownerId,'private');
    for(const row of rows){
      if(signal?.aborted){state='cancelled';break;}
      let content:string;try{content=cipher.decrypt(row.content_enc);}catch{skipped++;continue;}
      if(containsPlaintextCredential(content)){skipped++;continue;}
      // A previous record may have changed before this batch reached it.
      const current=db.prepare("SELECT rid FROM memories WHERE rid=? AND id=? AND owner_id=? AND namespace='private' AND content_enc=? AND embedding_enc IS ? AND embedding_model IS ? AND (expires_at IS NULL OR expires_at>?)").get(row.rid,row.id,ownerId,row.content_enc,row.embedding_enc,row.embedding_model,now());
      if(!current){skipped++;continue;}
      attempted++;
      try{
        const result=await embed([content],{kind:'passage',requiredModel:targetModel,signal});
        signal?.throwIfAborted();
        const vector=result?.vectors[0];
        if(result?.model!==targetModel||!Array.isArray(vector)||!vector.length||vector.length>16384||!vector.every(Number.isFinite)||!vector.some(n=>n!==0)){state='unavailable';break;}
        const changed=db.prepare("UPDATE memories SET embedding_enc=?,embedding_model=? WHERE rid=? AND id=? AND owner_id=? AND namespace='private' AND content_enc=? AND embedding_enc IS ? AND embedding_model IS ? AND (expires_at IS NULL OR expires_at>?)").run(cipher.encryptVector(vector),targetModel,row.rid,row.id,ownerId,row.content_enc,row.embedding_enc,row.embedding_model,now());
        if(Number(changed.changes)>0){migrated++;vectorCache.delete(ownerId);}else skipped++;
      }catch{state=signal?.aborted?'cancelled':'unavailable';break;}
    }
    const coverage=migrationCoverage(ownerId,targetModel);
    if(state==='partial'&&coverage.remaining===0)state='complete';
    return {attempted,migrated,skipped,state,...coverage};
  }

  function pruneExpired(): number {
    const rows = db.prepare('SELECT rid, id, owner_id FROM memories WHERE expires_at IS NOT NULL AND expires_at <= ?').all(now()) as Array<{ rid: number; id: string; owner_id: string }>;
    transaction(db, () => {
      for (const row of rows) {
        db.prepare('DELETE FROM memory_fts WHERE rowid = ?').run(row.rid);
        db.prepare('DELETE FROM memories WHERE rid = ?').run(row.rid);
        tombstone(row.owner_id, row.id, now());
        vectorCache.delete(row.owner_id);
      }
    });
    return rows.length;
  }

  // --- raw conversation turns for the consolidation pipeline ---
  function recordTurn({ ownerId, conversationId, role, content }: { readonly ownerId: string; readonly conversationId: string; readonly role: 'user' | 'assistant'; readonly content: string }): void {
    const text = String(content || '').trim();
    if (!ownerId || !/^[A-Za-z0-9_-]{1,120}$/.test(conversationId) || !text) return;
    db.prepare('INSERT INTO episodes (owner_id, conversation_id, role, content_enc, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(ownerId, conversationId, role, crypto.forOwner(ownerId).encrypt(text.slice(0, 12_000)), now());
  }

  function pendingConversations({ idleMs = CONSOLIDATE_IDLE_MS, limit = 5 }: { readonly idleMs?: number; readonly limit?: number } = {}) {
    const rows = db.prepare('SELECT owner_id, conversation_id, MAX(created_at) AS last, COUNT(*) AS n FROM episodes WHERE consolidated_at IS NULL GROUP BY owner_id, conversation_id HAVING last <= ? ORDER BY last LIMIT ?')
      .all(now() - idleMs, limit) as Array<{ owner_id: string; conversation_id: string; last: number; n: number }>;
    return rows.map((row) => ({ ownerId: row.owner_id, conversationId: row.conversation_id, lastActivity: Number(row.last), turns: Number(row.n) }));
  }

  function conversationTurns(ownerId: string, conversationId: string) {
    const cipher = crypto.forOwner(ownerId);
    return (db.prepare('SELECT id, role, content_enc, created_at FROM episodes WHERE owner_id = ? AND conversation_id = ? AND consolidated_at IS NULL ORDER BY id').all(ownerId, conversationId) as Array<Record<string, unknown>>)
      .map((row) => ({ id: Number(row.id), role: String(row.role) as 'user' | 'assistant', content: cipher.decrypt(String(row.content_enc)), createdAt: Number(row.created_at) }));
  }

  function markConsolidated(ids: readonly number[]): void {
    transaction(db, () => { for (const id of ids) db.prepare('UPDATE episodes SET consolidated_at = ? WHERE id = ?').run(now(), id); });
  }

  function coverage(ownerId:string){const row=db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN embedding_enc IS NOT NULL AND embedding_model <> \'\' THEN 1 ELSE 0 END),0) AS indexed FROM memories WHERE owner_id = ? AND namespace = \'private\' AND (expires_at IS NULL OR expires_at > ?)').get(ownerId,now()) as {total:number;indexed:number};return {total:Number(row.total),indexed:Number(row.indexed),pending:Number(row.total)-Number(row.indexed)};}
  /**
   * Counts for the nightly check. Reads every active note once and returns only
   * numbers: notes whose normalised text repeats within the same owner and
   * namespace, notes that cannot be decrypted, and notes unchanged for 180 days.
   * Nothing is changed or deleted, and no text leaves this function.
   */
  function healthStats(limit = 20_000): { notes: number; duplicates: number; unreadable: number; unchanged180d: number } {
    const cap = Number.isSafeInteger(limit) ? Math.max(0, Math.min(limit, 20_000)) : 20_000;
    const at = now();
    const rows = db.prepare('SELECT owner_id, namespace, content_enc, updated_at FROM memories WHERE (expires_at IS NULL OR expires_at > ?) ORDER BY rid LIMIT ?').iterate(at, cap + 1);
    const seen = new Set<string>();
    const old = at - 180 * 86_400_000;
    let notes = 0, duplicates = 0, unreadable = 0, unchanged180d = 0;
    for (const row of rows) {
      if (notes === cap) {
        // Report a real total but never present a partial scan as a clean bill of health.
        const count = db.prepare('SELECT COUNT(*) AS n FROM memories WHERE expires_at IS NULL OR expires_at > ?').get(at);
        return { notes: Number(count?.n ?? -1), duplicates: -1, unreadable: -1, unchanged180d: -1 };
      }
      notes++;
      if (Number(row.updated_at) < old) unchanged180d++;
      const namespace = row.namespace as MemoryNamespace;
      try {
        const text = crypto.forOwner(namespace === 'private' ? String(row.owner_id) : KEY_OWNER[namespace]('')).decrypt(String(row.content_enc));
        const key = String(row.owner_id) + '\u0000' + namespace + '\u0000' + text.normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        // Keep a fixed-size digest per note instead of retaining the plaintext of every note.
        const digest = createHash('sha256').update(key).digest('base64');
        if (seen.has(digest)) duplicates++; else seen.add(digest);
      } catch { unreadable++; }
    }
    return { notes, duplicates, unreadable, unchanged180d };
  }
  return Object.freeze({ coverage, migrationCoverage, migrateEmbeddings, healthStats, put, get, list, update, remove, removeBySourceRef, purge, tombstones, isDeleted, adoptTombstones, markTombstonesIfAbsent, markDeletedIfAbsent, exportJsonl, importJsonl, query, backfillEmbeddings, pruneExpired, recordTurn, pendingConversations, conversationTurns, markConsolidated });
}
export type MemoryBackend = ReturnType<typeof createMemoryBackend>;
