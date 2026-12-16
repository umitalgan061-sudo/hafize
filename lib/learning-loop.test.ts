import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { classifyTurn, createLearningLoop, MAX_CANDIDATES_PER_OWNER } from './learning-loop.ts';

const cipherFor = (ownerId: string) => ({
  encrypt: (plain: string) => Buffer.from(`${ownerId}|${plain}`).toString('base64'),
  decrypt: (sealed: string) => { const text = Buffer.from(sealed, 'base64').toString('utf8'); if (!text.startsWith(`${ownerId}|`)) throw new Error('WRONG_KEY'); return text.slice(ownerId.length + 1); }
});
const span = (db: ReturnType<typeof openHafizeDb>, trace: string, status: string, attrs: Record<string, unknown>, at = 1_000) =>
  db.prepare('INSERT INTO spans (span_id, trace_id, name, kind, start_ms, end_ms, status, attributes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(`s-${trace}`, trace, 'agent.turn', 'internal', at, at + 5, status, JSON.stringify(attrs));

describe('controlled learning loop', () => {
  it('classifies a turn from its recorded signals only', () => {
    expect(classifyTurn('ok', { 'intent.name': 'weather', 'intent.agreement': 'agree', 'intent.round_limit': 8, 'intent.rounds_used': 2 })).toEqual([]);
    expect(classifyTurn('error', { 'tools.failed': true, 'intent.missing_tools': 'email', 'intent.uncertain': true, 'intent.agreement': 'other_tools', 'intent.round_limit': 8, 'intent.rounds_used': 8 }, true).sort())
      .toEqual(['intent_disagreement', 'intent_uncertain', 'missing_tool', 'round_budget_exhausted', 'tool_failure', 'unresolved_answer', 'user_rejected']);
  });

  it('counts error classes, with thumbs-down only from the caller\'s own feedback', () => {
    const db = openHafizeDb(':memory:');
    const loop = createLearningLoop({ db, cipherFor, now: () => 2_000 });
    span(db, 't1', 'ok', { 'intent.name': 'weather', 'intent.agreement': 'agree' });
    span(db, 't2', 'ok', { 'intent.name': 'email', 'intent.uncertain': true, 'intent.agreement': 'other_tools' });
    span(db, 't3', 'error', { 'intent.name': 'email', 'tools.failed': true, 'answer.unresolved': true });
    db.prepare("INSERT INTO feedback (owner_id, trace_id, message_id, rating, created_at) VALUES ('u1','t1','m1','down',1500), ('u2','t2','m2','down',1500)").run();
    const mine = loop.report('u1');
    expect(mine).toMatchObject({ turns: 3, turnsWithIssue: 3, counts: { user_rejected: 1, intent_uncertain: 1, intent_disagreement: 1, tool_failure: 1, unresolved_answer: 1, missing_tool: 0 } });
    expect(mine.byIntent.email).toEqual({ intent_uncertain: 1, intent_disagreement: 1, tool_failure: 1, unresolved_answer: 1 });
    expect(mine.routes.intent_uncertain).toBe('routing');
    expect(loop.report('u3').counts.user_rejected).toBe(0);
  });

  it('stores an example only with consent, encrypted per owner, and exports only what the owner approved', () => {
    const db = openHafizeDb(':memory:');
    const loop = createLearningLoop({ db, cipherFor, now: () => 5_000 });
    const base = { text: 'yarin izmirde yagmur var mi', expectedIntents: ['weather'] };
    expect(() => loop.propose('u1', base)).toThrow('CONSENT_REQUIRED');
    expect(() => loop.propose('u1', { ...base, consent: true, expectedIntents: ['hack'] })).toThrow('INVALID_INTENTS');
    expect(() => loop.propose('u1', { ...base, consent: true, extra: 1 })).toThrow('UNEXPECTED_FIELD');
    expect(() => loop.propose('u1', { ...base, consent: true, text: 'x'.repeat(501) })).toThrow('INVALID_TEXT');
    const first = loop.propose('u1', { ...base, consent: true, errorClass: 'intent_uncertain', note: 'hava sorusu' });
    expect(first.duplicate).toBe(false);
    expect(loop.propose('u1', { ...base, text: '  yarin izmirde   yagmur var mi ', consent: true })).toEqual({ id: first.id, duplicate: true });
    const stored = db.prepare('SELECT payload_enc FROM learning_candidates').get() as { payload_enc: string };
    expect(stored.payload_enc).not.toContain('izmir');
    expect(loop.list('u2')).toEqual([]);
    expect(() => loop.decide('u2', first.id, 'approved')).toThrow('CANDIDATE_NOT_FOUND');
    expect(loop.exportApproved('u1').cases).toEqual([]);
    expect(loop.decide('u1', first.id, 'approved')).toEqual({ id: first.id, status: 'approved' });
    expect(loop.exportApproved('u1').cases).toEqual([{ id: 'learned-1', category: 'intent_uncertain', text: 'yarin izmirde yagmur var mi', expect: { intents: ['weather'] } }]);
    expect(loop.report('u1').candidates).toEqual({ proposed: 0, approved: 1, dismissed: 0 });
    expect(loop.remove('u2', first.id)).toEqual({ removed: false });
    expect(loop.remove('u1', first.id)).toEqual({ removed: true });
    expect(loop.list('u1')).toEqual([]);
  });

  it('caps how many examples one owner can keep', () => {
    const db = openHafizeDb(':memory:');
    const loop = createLearningLoop({ db, cipherFor });
    for (let index = 0; index < MAX_CANDIDATES_PER_OWNER; index++) loop.propose('u1', { text: `örnek ${index}`, expectedIntents: ['chat'], consent: true });
    expect(() => loop.propose('u1', { text: 'bir tane daha', expectedIntents: ['chat'], consent: true })).toThrow('CANDIDATES_FULL');
  });
});
