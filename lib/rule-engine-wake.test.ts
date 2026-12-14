import { describe, expect, it } from 'vitest';
import { createRuleEngine, type Rule } from './rule-engine.ts';

// A server that sleeps (Render Free) wakes hours after a cron minute: the newest missed run
// inside the window runs once, older ones are reported, nothing runs twice.
function setup({ ready = () => true, windowMs, maxPerTick, created = '2026-01-01T00:00:00' }: { ready?: () => boolean; windowMs?: number; maxPerTick?: number; created?: string } = {}) {
  let saved: Rule[] = [];
  const runs: string[] = [];
  let id = 0;
  const deps = {
    newId: () => `rule_w${++id}`,
    now: () => new Date(created),
    store: { load: () => saved, save: (rule: Rule) => { saved = [...saved.filter((r) => r.id !== rule.id), rule]; }, remove: (rid: string) => { saved = saved.filter((r) => r.id !== rid); } },
    run: async ({ rule }: { rule: Rule }) => { runs.push(rule.name); },
    catchUp: { ready, ...(windowMs ? { windowMs } : {}), ...(maxPerTick ? { maxPerTick } : {}) }
  };
  return { deps, runs, engine: () => createRuleEngine(deps as never) };
}
const daily = (name: string, expression = '0 9 * * *') => ({ name, trigger: { kind: 'cron' as const, expression }, task: 'Özet çıkar.', agentId: 'assistant', cooldownMs: 0 });

describe('rule engine wake catch-up', () => {
  it('runs the 09:00 rule once when the server wakes at 11:30, and not again on the next sweep or restart', async () => {
    const s = setup();
    const first = s.engine();
    first.create('u', daily('sabah-ozeti'));
    const out = await first.tick(new Date('2026-01-02T11:30:00'));
    expect(out).toEqual([expect.objectContaining({ fired: true, catchUp: true })]);
    expect(first.all()[0]!.lastFiredAt).toBe(new Date('2026-01-02T09:00:00').toISOString());
    expect(await first.tick(new Date('2026-01-02T11:31:00'))).toEqual([]);
    const restarted = s.engine();
    expect(await restarted.tick(new Date('2026-01-02T12:10:00'))).toEqual([]);
    expect(s.runs).toEqual(['sabah-ozeti']);
    expect(first.wakeStatus()).toMatchObject({ caughtUp: 1, missed: 0, pending: false });
  });
  it('reports a run older than the window instead of replaying it', async () => {
    const s = setup({ windowMs: 2 * 60 * 60_000 });
    const engine = s.engine();
    engine.create('u', daily('sabah-ozeti'));
    const out = await engine.tick(new Date('2026-01-02T13:00:00'));
    expect(out).toEqual([{ id: 'rule_w1', fired: false, reason: 'missed_outside_window', missedAt: new Date('2026-01-02T09:00:00').toISOString() }]);
    expect(s.runs).toEqual([]);
    expect(await engine.tick(new Date('2026-01-02T13:01:00'))).toEqual([]);
  });
  it('waits for the backup restore before catching up, so a wiped disk never repeats a run', async () => {
    let restored = false;
    const s = setup({ ready: () => restored });
    const engine = s.engine();
    engine.create('u', daily('sabah-ozeti'));
    expect(await engine.tick(new Date('2026-01-02T10:00:00'))).toEqual([]);
    expect(engine.wakeStatus().waitingForRestore).toBe(true);
    restored = true;
    expect(await engine.tick(new Date('2026-01-02T10:01:00'))).toEqual([expect.objectContaining({ fired: true, catchUp: true })]);
  });
  it('spreads many missed rules over sweeps with a per-sweep budget', async () => {
    const s = setup({ maxPerTick: 2 });
    const engine = s.engine();
    for (const n of ['bir-kural', 'iki-kural', 'uc-kural', 'dort-kural', 'bes-kural']) engine.create('u', daily(n));
    expect((await engine.tick(new Date('2026-01-02T10:00:00'))).filter((r) => r.fired)).toHaveLength(2);
    expect(engine.wakeStatus().pending).toBe(true);
    expect((await engine.tick(new Date('2026-01-02T10:01:00'))).filter((r) => r.fired)).toHaveLength(2);
    expect((await engine.tick(new Date('2026-01-02T10:02:00'))).filter((r) => r.fired)).toHaveLength(1);
    expect(engine.wakeStatus().pending).toBe(false);
    expect(s.runs.sort()).toEqual(['bes-kural', 'bir-kural', 'dort-kural', 'iki-kural', 'uc-kural']);
  });
  it('a long stall inside a running process catches up too; disabled and not-yet-created rules never run', async () => {
    const s = setup({ created: '2026-01-02T09:30:00' });
    const engine = s.engine();
    engine.create('u', daily('sonra-olusan'));
    const off = engine.create('u', daily('kapali-kural', '0 * * * *'));
    engine.setEnabled('u', off.id, false);
    await engine.tick(new Date('2026-01-02T09:31:00'));
    expect(await engine.tick(new Date('2026-01-02T11:40:00'))).toEqual([]);
    expect(s.runs).toEqual([]);
  });
  it('without the catchUp option the engine behaves as before (no replay after a restart)', async () => {
    const runs: string[] = [];
    const engine = createRuleEngine({ newId: () => 'rule_plain', now: () => new Date('2026-01-01T00:00:00'), run: async ({ rule }) => { runs.push(rule.name); } });
    engine.create('u', daily('sabah-ozeti'));
    expect(await engine.tick(new Date('2026-01-02T11:30:00'))).toEqual([]);
    expect(runs).toEqual([]);
  });
});
