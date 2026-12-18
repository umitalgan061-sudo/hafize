// One local SQLite database (node:sqlite, no extra dependency) for everything Hafize keeps on the
// server: encrypted long-term memory, raw conversation turns awaiting consolidation, telemetry,
// the action journal, orchestrator checkpoints, delegation audit and generated images.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export type HafizeDb = DatabaseSync;

export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

// Each entry upgrades the schema by one version (PRAGMA user_version); never edit a shipped entry.
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE owner_keys (
    owner_id TEXT PRIMARY KEY,
    wrapped_key TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE memories (
    rid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL,
    namespace TEXT NOT NULL,
    kind TEXT NOT NULL,
    content_enc TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL,
    source_ref TEXT NOT NULL DEFAULT '',
    embedding_enc TEXT,
    embedding_model TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    expires_at INTEGER
  );
  CREATE INDEX memories_owner ON memories(owner_id, namespace, kind);
  CREATE UNIQUE INDEX memories_source_ref ON memories(owner_id, source, source_ref) WHERE source_ref <> '';
  CREATE VIRTUAL TABLE memory_fts USING fts5(tokens);
  CREATE TABLE episodes (
    id INTEGER PRIMARY KEY,
    owner_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content_enc TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    consolidated_at INTEGER
  );
  CREATE INDEX episodes_pending ON episodes(owner_id, conversation_id, consolidated_at);
  CREATE TABLE spans (
    span_id TEXT PRIMARY KEY,
    trace_id TEXT NOT NULL,
    parent_span_id TEXT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    status TEXT NOT NULL,
    attributes TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX spans_time ON spans(start_ms);
  CREATE INDEX spans_trace ON spans(trace_id);
  CREATE TABLE usage (
    id INTEGER PRIMARY KEY,
    trace_id TEXT NOT NULL,
    model TEXT NOT NULL,
    purpose TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL,
    completion_tokens INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX usage_time ON usage(created_at);
  CREATE TABLE feedback (
    id INTEGER PRIMARY KEY,
    owner_id TEXT NOT NULL,
    trace_id TEXT NOT NULL DEFAULT '',
    message_id TEXT NOT NULL,
    rating TEXT NOT NULL,
    prompt_variant TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    UNIQUE(owner_id, message_id)
  );
  CREATE TABLE actions (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    trace_id TEXT NOT NULL,
    tool TEXT NOT NULL,
    summary TEXT NOT NULL,
    compensation TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    undone_at INTEGER
  );
  CREATE INDEX actions_owner ON actions(owner_id, created_at);
  CREATE TABLE orchestrator_runs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    trace_id TEXT NOT NULL,
    goal TEXT NOT NULL,
    status TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE orchestrator_events (
    id INTEGER PRIMARY KEY,
    run_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX orchestrator_events_run ON orchestrator_events(run_id, id);
  CREATE TABLE delegations (
    id INTEGER PRIMARY KEY,
    parent_trace_id TEXT NOT NULL,
    child_agent_id TEXT NOT NULL,
    task_hash TEXT NOT NULL,
    result_hash TEXT NOT NULL,
    latency_ms INTEGER NOT NULL,
    tokens INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE agent_quota (
    agent_id TEXT NOT NULL,
    day TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    tokens INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(agent_id, day)
  );
  CREATE TABLE images (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt TEXT NOT NULL,
    seed INTEGER NOT NULL,
    mime TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
  // Uploaded text/code documents: the composer only references them, never inlines their content,
  // so the chat stays readable while the model still receives the file.
  ` CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    content_enc TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
    CREATE INDEX documents_owner ON documents (owner_id, created_at DESC);
  `,
  // Proactive rules used to live only in memory and vanished on every restart. Background task
  // answers were not kept at all. Both hold personal text, so the body is encrypted per owner.
  ` CREATE TABLE rules (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    data_enc TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX rules_owner ON rules (owner_id);
  CREATE TABLE task_results (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    ok INTEGER NOT NULL,
    body_enc TEXT NOT NULL,
    error TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX task_results_owner ON task_results (owner_id, created_at DESC);
  `,
  // A deleted record must stay deleted when an older encrypted backup is merged back (after a
  // Render restart or when a second copy becomes readable again). Only kind, ids and times.
  ` CREATE TABLE backup_tombstones (
    kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    id TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (kind, owner_id, id)
  );
  `,
  // Records from an older second copy (Upstash after its quota returns) are never written into
  // active memory by themselves. They wait here, encrypted with their owner's key, until the
  // owner recovers or lets each one go. The log keeps counts only, never text.
  ` CREATE TABLE backup_quarantine (
    kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    id TEXT NOT NULL,
    decision TEXT NOT NULL,
    version INTEGER NOT NULL,
    source TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    payload_enc TEXT NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    PRIMARY KEY (kind, owner_id, id)
  );
  CREATE TABLE backup_reconcile_log (
    id TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    report TEXT NOT NULL
  );
  `,
  // Examples a person gave with consent, kept encrypted under their key, for owner-reviewed export
  // into the regression set. Nothing here changes Hafize's behaviour by itself.
  `CREATE TABLE learning_candidates (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    status TEXT NOT NULL,
    error_class TEXT NOT NULL,
    payload_enc TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX learning_candidates_owner ON learning_candidates(owner_id, created_at);
  `,
  `CREATE TABLE emergency_stop_latch (
    id INTEGER PRIMARY KEY CHECK(id=1),
    engaged_at INTEGER
  );`,
  `CREATE TABLE generated_artifacts (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size>0), sha256 TEXT NOT NULL, content_enc TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX generated_artifacts_owner ON generated_artifacts(owner_id);`,
  `ALTER TABLE generated_artifacts ADD COLUMN format TEXT NOT NULL DEFAULT 'xlsx' CHECK(format IN ('xlsx','docx'));`,
  // Widens the format check for PowerPoint and plain downloadable files. SQLite cannot change a CHECK in place,
  // so every row is copied unchanged into the new table inside this migration's transaction.
  `CREATE TABLE generated_artifacts_next (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size>0), sha256 TEXT NOT NULL, content_enc TEXT NOT NULL, created_at INTEGER NOT NULL,
    format TEXT NOT NULL DEFAULT 'xlsx' CHECK(format IN ('xlsx','docx','pptx','csv','md','ics'))
  );
  INSERT INTO generated_artifacts_next(id,owner_id,name,size,sha256,content_enc,created_at,format)
    SELECT id,owner_id,name,size,sha256,content_enc,created_at,format FROM generated_artifacts;
  DROP TABLE generated_artifacts;
  ALTER TABLE generated_artifacts_next RENAME TO generated_artifacts;
  CREATE INDEX generated_artifacts_owner ON generated_artifacts(owner_id);`,
  // Adds PDF the same way: every row is copied unchanged inside this migration's transaction.
  `CREATE TABLE generated_artifacts_next (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size>0), sha256 TEXT NOT NULL, content_enc TEXT NOT NULL, created_at INTEGER NOT NULL,
    format TEXT NOT NULL DEFAULT 'xlsx' CHECK(format IN ('xlsx','docx','pptx','csv','md','ics','pdf'))
  );
  INSERT INTO generated_artifacts_next(id,owner_id,name,size,sha256,content_enc,created_at,format)
    SELECT id,owner_id,name,size,sha256,content_enc,created_at,format FROM generated_artifacts;
  DROP TABLE generated_artifacts;
  ALTER TABLE generated_artifacts_next RENAME TO generated_artifacts;
  CREATE INDEX generated_artifacts_owner ON generated_artifacts(owner_id);`,
  // Adds GeoJSON and KML the same way: every row is copied unchanged inside this migration's transaction.
  `CREATE TABLE generated_artifacts_next (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size>0), sha256 TEXT NOT NULL, content_enc TEXT NOT NULL, created_at INTEGER NOT NULL,
    format TEXT NOT NULL DEFAULT 'xlsx' CHECK(format IN ('xlsx','docx','pptx','csv','md','ics','pdf','geojson','kml'))
  );
  INSERT INTO generated_artifacts_next(id,owner_id,name,size,sha256,content_enc,created_at,format)
    SELECT id,owner_id,name,size,sha256,content_enc,created_at,format FROM generated_artifacts;
  DROP TABLE generated_artifacts;
  ALTER TABLE generated_artifacts_next RENAME TO generated_artifacts;
  CREATE INDEX generated_artifacts_owner ON generated_artifacts(owner_id);`
];

/** Applies each pending migration in its own transaction. A failing step is rolled back whole and
 * the error is rethrown, so the database stays at the last version that fully applied. */
export function migrate(db: DatabaseSync, migrations: readonly string[] = MIGRATIONS): number {
  const current = Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  for (let version = current; version < migrations.length; version += 1) {
    db.exec('BEGIN');
    try {
      db.exec(migrations[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return migrations.length;
}

export function openHafizeDb(path: string = join(DEFAULT_DATA_DIR, 'hafize.db')): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;');
  migrate(db);
  return db;
}

/** Runs fn inside one transaction; nested calls join the outer one. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
