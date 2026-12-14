import { describe, it, expect } from 'vitest';
import { createBackgroundProbeGate, PROBE_ACTIVE_WINDOW_MS, PROBE_WARMUP_MS } from './background-probe-gate.ts';

describe('background probe gate', () => {
  const setup = (always = false) => {
    let time = 1_000_000; let starts = 0; const pending: { run: () => void; ms: number }[] = [];
    const gate = createBackgroundProbeGate({ start: () => { starts++; }, now: () => time, always, schedule: (run, ms) => { pending.push({ run, ms }); } });
    return { gate, pending, starts: () => starts, advance: (ms: number) => { time += ms; } };
  };
  it('does not probe on a wake that nobody uses', () => {
    const s = setup();
    expect(s.starts()).toBe(0);
    expect(s.gate.recentlyActive()).toBe(false);
    expect(s.pending).toEqual([]);
  });
  it('starts the probes once, a minute after the first signed-in request', () => {
    const s = setup();
    s.gate.noteActivity(); s.gate.noteActivity();
    expect(s.pending).toHaveLength(1);
    expect(s.pending[0]!.ms).toBe(PROBE_WARMUP_MS);
    expect(s.starts()).toBe(0);
    s.pending[0]!.run();
    expect(s.starts()).toBe(1);
    s.gate.noteActivity();
    expect(s.pending).toHaveLength(1);
    expect(s.starts()).toBe(1);
  });
  it('keeps the periodic cycle only while someone used Hafize recently', () => {
    const s = setup();
    s.gate.noteActivity();
    s.advance(PROBE_ACTIVE_WINDOW_MS - 1);
    expect(s.gate.recentlyActive()).toBe(true);
    s.advance(1);
    expect(s.gate.recentlyActive()).toBe(false);
  });
  it('can restore the old always-on behaviour', () => {
    const s = setup(true);
    expect(s.starts()).toBe(1);
    expect(s.gate.recentlyActive()).toBe(true);
  });
  it('survives a throwing start', () => {
    const gate = createBackgroundProbeGate({ start: () => { throw Error('boom'); }, always: true });
    expect(gate.status().started).toBe(true);
  });
});
