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
});
