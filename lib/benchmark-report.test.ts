import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { failureKind, latestBenchmark, realUserStats, turnCostAttributes } from './benchmark-report.ts';
import { openHafizeDb } from './hafize-db.ts';

describe('Benchmark 2.0 report', () => {
  it('names a failure by kind without hiding it', () => {
    expect(failureKind('AssertionError: expected 3 to be 4')).toBe('assertion');
    expect(failureKind('Error: Test timed out in 5000ms')).toBe('timeout');
    expect(failureKind('TypeError: x is undefined')).toBe('exception');
    expect(failureKind('')).toBe('no_result');
  });

  it('reads the newest stored result and keeps unmeasured tiers unmeasured', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bench-'));
    try {
      expect(latestBenchmark(join(dir, 'missing'))).toEqual({ available: false });
      writeFileSync(join(dir, '2026-12-15-aaaaaaa.json'), JSON.stringify({ version: 1, commit: 'aaaaaaa', areas: [] }));
      writeFileSync(join(dir, 'notes.json'), '{}');
      writeFileSync(join(dir, '2026-12-16-bbbbbbb.json'), JSON.stringify({
        version: 2, commit: 'bbbbbbb', at: '2026-12-16T15:00:00Z', tiers: { realModel: { ran: false, reason: 'Kota korunuyor' } },
        comparedWith: { file: '2026-12-15-aaaaaaa.json', regressions: ['Araştırma: simülasyon başarısız 0 → 1'] },
        areas: [{ id: 'research', name: 'Araştırma', deterministic: { passed: 9, failed: 1, ms: 420, modelCalls: 0, errors: { assertion: 1 } }, simulation: { status: 'ölçülmedi' }, realModel: [{ suite: 'research', status: 'ölçülmedi' }], acceptance: { items: ['a', 'b'] } },
          { id: 'math', name: 'Matematik', deterministic: { passed: 3, failed: 0 }, simulation: { passed: 1, failed: 0, ms: 900, modelCalls: 0, errors: {} }, realModel: [{ suite: 'quiz-tr', passed: 7, total: 10, ms: 30000, modelCases: 10 }], acceptance: { status: 'tanımlanmadı' } }]
      }));
      const view = latestBenchmark(dir);
      expect(view).toMatchObject({ available: true, file: '2026-12-16-bbbbbbb.json', version: 2, history: 2, regressions: ['Araştırma: simülasyon başarısız 0 → 1'], realModelTier: { ran: false } });
      if (!view.available) throw new Error('unreachable');
      expect(view.areas[0]).toEqual({ id: 'research', name: 'Araştırma', deterministic: { status: 'measured', passed: 9, failed: 1, ms: 420, modelCalls: 0, errors: { assertion: 1 } }, simulation: { status: 'not_measured' }, realModel: { status: 'not_measured' }, acceptance: 2 });
      expect(view.areas[1]!.deterministic).toMatchObject({ status: 'measured', ms: null, modelCalls: null });
      expect(view.areas[1]!.realModel).toEqual({ status: 'measured', passed: 7, failed: 3, ms: 30000, modelCalls: 10, errors: {} });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('summarizes real use per intent from telemetry alone', () => {
    const db = openHafizeDb(':memory:');
    const insert = db.prepare('INSERT INTO spans (span_id, trace_id, name, kind, start_ms, end_ms, status, attributes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    insert.run('a', 't', 'agent', 'internal', 1000, 1300, 'ok', JSON.stringify({ 'intent.name': 'weather', 'answer.first_text_ms': 250, 'model.calls': 2 }));
    insert.run('b', 't', 'agent', 'internal', 1000, 3000, 'error', JSON.stringify({ 'intent.name': 'weather', 'tools.failed': true, 'intent.round_limit': 3, 'intent.rounds_used': 3 }));
    insert.run('c', 't', 'agent', 'internal', 1000, 1100, 'ok', JSON.stringify({ 'intent.name': 'chat', 'intent.uncertain': true, 'answer.unresolved': true }));
    insert.run('d', 't', 'other', 'internal', 1000, 1100, 'ok', '{}');
    insert.run('e', 't', 'agent', 'internal', 10, 20, 'ok', JSON.stringify({ 'intent.name': 'chat' }));
    expect(realUserStats(db, { windowMs: 1000, now: 1500 })).toEqual({ windowMs: 1000, turns: 3, intents: [
      { intent: 'chat', turns: 1, resolved: 0, toolFailures: 0, uncertain: 1, budgetFull: 0, p50Ms: 100, p95Ms: 100, firstTextMeasured: 0, firstTextP50Ms: null, firstTextP95Ms: null, modelCallsMeasured: 0, modelCallsTotal: 0, modelCallsP50: null },
      { intent: 'weather', turns: 2, resolved: 1, toolFailures: 1, uncertain: 0, budgetFull: 1, p50Ms: 2000, p95Ms: 2000, firstTextMeasured: 1, firstTextP50Ms: 250, firstTextP95Ms: 250, modelCallsMeasured: 1, modelCallsTotal: 2, modelCallsP50: 2 }
    ] });
  });

  it('records first answer time and model calls only when they were measured', () => {
    expect(turnCostAttributes(1400, 1000, { calls: 3 })).toEqual({ 'answer.first_text_ms': 400, 'model.calls': 3 });
    expect(turnCostAttributes(null, 1000, null)).toEqual({});
    expect(turnCostAttributes(900, 1000, { calls: -1 })).toEqual({});
  });
});
