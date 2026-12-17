import { describe, expect, it } from 'vitest';
import { createEmergencyStop } from './emergency-stop.ts';

describe('emergency stop', () => {
  it('stops every registered part, pauses until released, and resumes paused parts once', async () => {
    const calls: string[] = [];
    const stop = createEmergencyStop({ now: () => Date.parse('2026-12-15T15:00:00Z') });
    stop.register('agentTurns', () => { calls.push('turns'); return 2; });
    stop.register('schedules', async () => { calls.push('pause'); return 1; }, () => calls.push('resume'));
    expect(stop.state()).toEqual({ active: false, engagedAt: null, stopped: {}, failed: [] });
    expect(await stop.engage()).toEqual({ active: true, engagedAt: '2026-12-15T15:00:00.000Z', stopped: { agentTurns: 2, schedules: 1 }, failed: [] });
    expect(stop.active).toBe(true);
    expect(stop.release()).toMatchObject({ active: false, stopped: {} });
    // A second release resumes nothing twice.
    stop.release();
    expect(calls).toEqual(['turns', 'pause', 'resume']);
  });

  it('reports a part that failed to stop instead of counting it as stopped', async () => {
    const stop = createEmergencyStop();
    stop.register('browser', () => { throw new Error('gone'); });
    stop.register('runs', () => -3);
    const state = await stop.engage();
    expect(state.failed).toEqual(['browser']);
    expect(state.stopped).toEqual({ runs: 0 });
    expect(state.active).toBe(true);
  });

  it('a second press keeps the first time and stops anything started since', async () => {
    let t = 1000;
    let running = 1;
    const stop = createEmergencyStop({ now: () => t });
    stop.register('agentTurns', () => { const n = running; running = 0; return n; });
    const first = await stop.engage();
    t = 5000; running = 1;
    const second = await stop.engage();
    expect(second.engagedAt).toBe(first.engagedAt);
    expect(second.stopped).toEqual({ agentTurns: 1 });
  });
  it('concurrent stop requests share one sweep and cannot overwrite each other', async () => {
    const stop = createEmergencyStop();
    let finish!: (count: number) => void;
    let calls = 0;
    stop.register('browser', () => { calls++; return new Promise<number>(resolve => { finish = resolve; }); });
    const first = stop.engage();
    const second = stop.engage();
    await Promise.resolve();
    expect(calls).toBe(1);
    finish(3);
    expect(await first).toEqual(await second);
    expect(stop.state().stopped).toEqual({ browser: 3 });
  });

  it('resume during an async stop waits until every part is paused', async () => {
    const stop = createEmergencyStop();
    const calls: string[] = [];
    let finish!: (count: number) => void;
    stop.register('browser', () => new Promise<number>(resolve => { finish = resolve; }));
    stop.register('schedules', () => { calls.push('pause'); return 1; }, () => calls.push('resume'));
    const pending = stop.engage();
    await Promise.resolve();
    const resumed = stop.releaseAfterEngage();
    expect(stop.release().active).toBe(true);
    expect(calls).toEqual([]);
    finish(1);
    expect((await pending).active).toBe(true);
    expect((await resumed).active).toBe(false);
    expect(calls).toEqual(['pause', 'resume']);
    expect(stop.state().stopped).toEqual({});
  });
});
