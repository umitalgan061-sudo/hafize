import { describe, expect, it } from 'vitest';
import { createRuleEngine, INTERVAL_MAX_MINUTES, INTERVAL_MIN_MINUTES, type Rule } from './rule-engine.ts';

// "Her saat başı değil, her 60 dakikada bir" rules: they count from the last run, run once after
// a long sleep and wait for the backup restore so a wiped disk does not run them twice.
function setup(ready: () => boolean = () => true) {
  let saved: Rule[] = [];
  const runs: Array<{ name: string; reason: string }> = [];
  let id = 0;
  const deps = {
    newId: () => `rule_i${++id}`,
    now: () => new Date('2026-01-01T10:00:00Z'),
    store: { load: () => saved, save: (rule: Rule) => { saved = [...saved.filter((r) => r.id !== rule.id), rule]; }, remove: (rid: string) => { saved = saved.filter((r) => r.id !== rid); } },
    run: async ({ rule, reason }: { rule: Rule; reason: string }) => { runs.push({ name: rule.name, reason }); },
    catchUp: { ready }
  };
  return { runs, engine: () => createRuleEngine(deps as never), saved: () => saved };
}
const hourly = { name: 'saatlik-kontrol', trigger: { kind: 'interval' as const, everyMinutes: 60 }, task: 'Gelen kutusunu kontrol et.', agentId: 'assistant', cooldownMs: 0 };
const at = (iso: string) => new Date(iso);

describe('interval rules', () => {
  it('accepts 15 minutes to one week and rejects anything else', () => {
    const { engine } = setup();
    const instance = engine();
    expect(instance.create('u', { ...hourly, name: 'en-kisa', trigger: { kind: 'interval', everyMinutes: INTERVAL_MIN_MINUTES } }).trigger).toEqual({ kind: 'interval', everyMinutes: 15 });
    expect(instance.create('u', { ...hourly, name: 'en-uzun', trigger: { kind: 'interval', everyMinutes: INTERVAL_MAX_MINUTES } }).trigger).toEqual({ kind: 'interval', everyMinutes: 10_080 });
    for (const everyMinutes of [14, 0, -5, 10_081, 30.5, Number.NaN, 'altmış' as never]) {
      expect(() => instance.create('u', { ...hourly, name: 'hatali', trigger: { kind: 'interval', everyMinutes } as never })).toThrow('INVALID_RULE_INTERVAL');
    }
  });

  it('runs every 60 minutes counted from creation and from the last run', async () => {
    const { engine, runs } = setup();
    const instance = engine();
    instance.create('u', hourly);
    expect(await instance.tick(at('2026-01-01T10:59:00Z'))).toEqual([]);
    expect(await instance.tick(at('2026-01-01T11:00:30Z'))).toEqual([expect.objectContaining({ fired: true })]);
    expect(await instance.tick(at('2026-01-01T11:30:00Z'))).toEqual([]);
    expect(await instance.tick(at('2026-01-01T12:00:30Z'))).toEqual([expect.objectContaining({ fired: true })]);
    expect(runs).toEqual([{ name: 'saatlik-kontrol', reason: 'interval' }, { name: 'saatlik-kontrol', reason: 'interval' }]);
  });

  it('runs once after a long sleep, not once per missed hour, and a restart keeps the count', async () => {
    const s = setup();
    const first = s.engine();
    first.create('u', hourly);
    expect(await first.tick(at('2026-01-01T17:20:00Z'))).toHaveLength(1);
    expect(await first.tick(at('2026-01-01T17:21:00Z'))).toEqual([]);
    const restarted = s.engine();
    expect(await restarted.tick(at('2026-01-01T17:40:00Z'))).toEqual([]);
    expect(await restarted.tick(at('2026-01-01T18:20:00Z'))).toHaveLength(1);
    expect(s.runs).toHaveLength(2);
  });

  it('waits for the backup restore before running and skips disabled rules', async () => {
    let ready = false;
    const s = setup(() => ready);
    const instance = s.engine();
    const rule = instance.create('u', hourly);
    instance.create('u', { ...hourly, name: 'kapali-kural' });
    instance.setEnabled('u', instance.list('u')[1]!.id, false);
    expect(await instance.tick(at('2026-01-01T12:00:00Z'))).toEqual([]);
    ready = true;
    expect(await instance.tick(at('2026-01-01T12:01:00Z'))).toEqual([{ id: rule.id, fired: true }]);
    expect(s.runs.map((run) => run.name)).toEqual(['saatlik-kontrol']);
  });

  it('comes back from the encrypted backup with its trigger and last run', async () => {
    const s = setup();
    const source = s.engine();
    source.create('u', hourly);
    await source.tick(at('2026-01-01T11:00:00Z'));
    const snapshot = source.all()[0]!;
    const fresh = createRuleEngine({ now: () => at('2026-01-01T11:10:00Z'), run: async () => {}, catchUp: {} });
    expect(fresh.adopt(snapshot)).toBe(true);
    expect(fresh.all()[0]!.trigger).toEqual({ kind: 'interval', everyMinutes: 60 });
    expect(await fresh.tick(at('2026-01-01T11:30:00Z'))).toEqual([]);
    expect(await fresh.tick(at('2026-01-01T12:00:00Z'))).toHaveLength(1);
  });
});
