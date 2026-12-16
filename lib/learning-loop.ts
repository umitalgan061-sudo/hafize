/**
 * Controlled learning: turns signals Hafize already records about its own turns into error classes,
 * and turns the examples a person explicitly gives into regression-scenario candidates.
 *
 * It changes nothing by itself. Hafize never edits its rules, routing, prompts, permissions or
 * security settings from here: a candidate leaves only as an exported file that a developer adds to
 * the evaluation sets in a pull request, where CI and review decide. A person's words enter a
 * candidate only when that person submits them with explicit consent, are stored encrypted under
 * their own key, and can be dismissed or deleted at any time.
 */
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { INTENTS, type Intent } from './intent-classifier.ts';

export const LEARNING_ERROR_CLASSES = ['user_rejected', 'unresolved_answer', 'tool_failure', 'missing_tool', 'intent_uncertain', 'intent_disagreement', 'round_budget_exhausted'] as const;
export type LearningErrorClass = typeof LEARNING_ERROR_CLASSES[number];

/** What kind of change could address a class. A suggestion for a developer, never an action. */
export const IMPROVEMENT_ROUTE: Readonly<Record<LearningErrorClass, 'regression_scenario' | 'routing' | 'model' | 'tooling' | 'budget'>> = Object.freeze({
  user_rejected: 'regression_scenario',
  unresolved_answer: 'model',
  tool_failure: 'tooling',
  missing_tool: 'tooling',
  intent_uncertain: 'routing',
  intent_disagreement: 'routing',
  round_budget_exhausted: 'budget'
});

export const MAX_CANDIDATES_PER_OWNER = 200;
export const MAX_CANDIDATE_TEXT = 500;

type Attrs = Record<string, unknown>;

/** Error classes one agent turn shows, from its span status and attributes alone. */
export function classifyTurn(status: string, attrs: Attrs, rejected = false): LearningErrorClass[] {
  const classes = new Set<LearningErrorClass>();
  if (rejected) classes.add('user_rejected');
  if (attrs['answer.unresolved'] === true || status === 'error') classes.add('unresolved_answer');
  if (attrs['tools.failed'] === true) classes.add('tool_failure');
  if (typeof attrs['intent.missing_tools'] === 'string' && attrs['intent.missing_tools']) classes.add('missing_tool');
  if (attrs['intent.uncertain'] === true) classes.add('intent_uncertain');
  if (attrs['intent.agreement'] === 'other_tools') classes.add('intent_disagreement');
  const limit = Number(attrs['intent.round_limit']); const used = Number(attrs['intent.rounds_used']);
  if (Number.isFinite(limit) && limit > 0 && Number.isFinite(used) && used >= limit) classes.add('round_budget_exhausted');
  return [...classes];
}

export interface LearningCipher { encrypt(plain: string): string; decrypt(sealed: string): string }

export class LearningError extends Error {
  readonly code: string; readonly status: number;
  constructor(code: string, status = 400) { super(code); this.name = 'LearningError'; this.code = code; this.status = status; }
}

export function createLearningLoop({ db, cipherFor, now = () => Date.now() }: { readonly db: DatabaseSync; readonly cipherFor: (ownerId: string) => LearningCipher; readonly now?: () => number }) {
  /**
   * Error classes over a window. Turns are counted system-wide by class only (no text, no owner);
   * a thumbs-down is counted only for the caller's own feedback.
   */
  function report(ownerId: string, { windowMs = 7 * 24 * 60 * 60 * 1000 }: { readonly windowMs?: number } = {}) {
    const since = now() - windowMs;
    const counts = Object.fromEntries(LEARNING_ERROR_CLASSES.map(name => [name, 0])) as Record<LearningErrorClass, number>;
    const byIntent = new Map<string, Partial<Record<LearningErrorClass, number>>>();
    const rejectedTraces = new Set((db.prepare("SELECT trace_id FROM feedback WHERE owner_id = ? AND rating = 'down' AND created_at >= ? AND trace_id != ''").all(ownerId, since) as Array<{ trace_id: string }>).map(row => row.trace_id));
    const spans = db.prepare("SELECT trace_id, status, attributes FROM spans WHERE start_ms >= ? AND attributes LIKE '%\"intent.name\"%'").all(since) as Array<{ trace_id: string; status: string; attributes: string }>;
    let turns = 0; let withIssue = 0; const seenRejected = new Set<string>();
    for (const span of spans) {
      let attrs: Attrs = {};
      try { attrs = JSON.parse(span.attributes) as Attrs; } catch { continue; }
      turns++;
      const rejected = rejectedTraces.has(span.trace_id);
      if (rejected) seenRejected.add(span.trace_id);
      const classes = classifyTurn(span.status, attrs, rejected);
      if (classes.length) withIssue++;
      const intent = typeof attrs['intent.name'] === 'string' ? attrs['intent.name'] : 'unknown';
      const row = byIntent.get(intent) ?? {};
      for (const name of classes) { counts[name]++; row[name] = (row[name] ?? 0) + 1; }
      byIntent.set(intent, row);
    }
    // A thumbs-down whose turn is older than the span window still counts as a rejection.
    counts.user_rejected += [...rejectedTraces].filter(trace => !seenRejected.has(trace)).length;
    return {
      windowMs, turns, turnsWithIssue: withIssue, counts,
      routes: Object.fromEntries(LEARNING_ERROR_CLASSES.map(name => [name, IMPROVEMENT_ROUTE[name]])),
      byIntent: Object.fromEntries([...byIntent].sort(([a], [b]) => a.localeCompare(b))),
      candidates: candidateCounts(ownerId)
    };
  }

  function candidateCounts(ownerId: string) {
    const rows = db.prepare('SELECT status, COUNT(*) AS n FROM learning_candidates WHERE owner_id = ? GROUP BY status').all(ownerId) as Array<{ status: string; n: number }>;
    return Object.fromEntries(['proposed', 'approved', 'dismissed'].map(status => [status, Number(rows.find(row => row.status === status)?.n ?? 0)]));
  }

  /** Stores one example a person chose to give, with consent, as a proposed regression scenario. */
  function propose(ownerId: string, input: Record<string, unknown>) {
    const keys = ['text', 'expectedIntents', 'errorClass', 'traceId', 'note', 'consent'];
    if (Object.keys(input).some(key => !keys.includes(key))) throw new LearningError('UNEXPECTED_FIELD');
    if (input.consent !== true) throw new LearningError('CONSENT_REQUIRED');
    const text = typeof input.text === 'string' ? input.text.replace(/\s+/g, ' ').trim() : '';
    if (!text || text.length > MAX_CANDIDATE_TEXT) throw new LearningError('INVALID_TEXT');
    const expected = Array.isArray(input.expectedIntents) ? [...new Set(input.expectedIntents.map(String))] : [];
    if (!expected.length || expected.length > 3 || expected.some(name => !(INTENTS as readonly string[]).includes(name))) throw new LearningError('INVALID_INTENTS');
    const errorClass = input.errorClass === undefined ? 'user_rejected' : String(input.errorClass);
    if (!(LEARNING_ERROR_CLASSES as readonly string[]).includes(errorClass)) throw new LearningError('INVALID_ERROR_CLASS');
    const note = typeof input.note === 'string' ? input.note.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    const traceId = typeof input.traceId === 'string' ? input.traceId.slice(0, 80) : '';
    const cipher = cipherFor(ownerId);
    const existing = db.prepare('SELECT id, payload_enc FROM learning_candidates WHERE owner_id = ?').all(ownerId) as Array<{ id: string; payload_enc: string }>;
    for (const row of existing) {
      try { if ((JSON.parse(cipher.decrypt(row.payload_enc)) as { text: string }).text === text) return { id: row.id, duplicate: true }; } catch {}
    }
    if (existing.length >= MAX_CANDIDATES_PER_OWNER) throw new LearningError('CANDIDATES_FULL', 409);
    const id = randomUUID();
    db.prepare('INSERT INTO learning_candidates (id, owner_id, status, error_class, payload_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, ownerId, 'proposed', errorClass, cipher.encrypt(JSON.stringify({ text, expectedIntents: expected as Intent[], note, traceId })), now(), now());
    return { id, duplicate: false };
  }

  function list(ownerId: string) {
    const cipher = cipherFor(ownerId);
    return (db.prepare('SELECT id, status, error_class, payload_enc, created_at, updated_at FROM learning_candidates WHERE owner_id = ? ORDER BY created_at DESC').all(ownerId) as Array<Record<string, string | number>>).flatMap(row => {
      try {
        const payload = JSON.parse(cipher.decrypt(String(row.payload_enc))) as { text: string; expectedIntents: string[]; note: string };
        return [{ id: String(row.id), status: String(row.status), errorClass: String(row.error_class), route: IMPROVEMENT_ROUTE[row.error_class as LearningErrorClass] ?? 'regression_scenario', text: payload.text, expectedIntents: payload.expectedIntents, note: payload.note, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) }];
      } catch { return []; }
    });
  }

  /** The owner's review decision. Approval only marks a candidate for export; nothing is applied. */
  function decide(ownerId: string, id: string, decision: unknown) {
    if (decision !== 'approved' && decision !== 'dismissed' && decision !== 'proposed') throw new LearningError('INVALID_DECISION');
    const changed = db.prepare('UPDATE learning_candidates SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?').run(decision, now(), id, ownerId).changes;
    if (!changed) throw new LearningError('CANDIDATE_NOT_FOUND', 404);
    return { id, status: decision };
  }

  function remove(ownerId: string, id: string) {
    return { removed: db.prepare('DELETE FROM learning_candidates WHERE id = ? AND owner_id = ?').run(id, ownerId).changes > 0 };
  }

  /**
   * Approved candidates in the evaluation-set format (evals/intent), for a developer to add to the
   * regression set in a pull request. The export is the only way a candidate leaves this store.
   */
  function exportApproved(ownerId: string) {
    const cases = list(ownerId).filter(item => item.status === 'approved').map((item, index) => ({ id: `learned-${index + 1}`, category: item.errorClass, text: item.text, expect: { intents: item.expectedIntents } }));
    return { description: 'Kullanıcının izinle verdiği ve sahibin onayladığı örnekler. Regresyon kümesine yalnızca PR ve CI üzerinden eklenir.', version: 1, exportedAt: new Date(now()).toISOString(), cases };
  }

  return Object.freeze({ report, propose, list, decide, remove, exportApproved });
}
export type LearningLoop = ReturnType<typeof createLearningLoop>;
