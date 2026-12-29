import { describe, expect, it } from 'vitest';
import { publicHealthView } from './public-health.ts';

describe('public health view', () => {
  const full = {
    status: 'ok',
    nvidiaConfigured: true,
    opencodeGoEnabled: true,
    opencodeZenEnabled: true,
    opencodeGoApiKey: 'private-key',
    githubWriteConfigured: false,
    scheduleApiConfigured: true,
    scheduleWorkerConfigured: true,
    groqChat: { configured: true, models: ['m1', 'm2'] },
    nvidiaCircuit: { state: 'open', failures: 4 },
    executionLimits: { maxToolRounds: 200 },
    freeGroqBudget: { remaining: 10 },
    githubReadMode: 'app',
    readiness: { state: 'degraded', components: { auth: 'ready' }, summary: { total: 1 }, config: { authRequired: true, variables: ['X'] }, runtime: { detail: 'x' } }
  };

  it('keeps only the overall state and the flags the public smoke check reads', () => {
    expect(publicHealthView(full)).toEqual({
      status: 'ok',
      nvidiaConfigured: true,
      githubWriteConfigured: false,
      scheduleApiConfigured: true,
      scheduleWorkerConfigured: true,
      readiness: { state: 'degraded', components: { auth: 'ready' }, summary: { total: 1 } },
      detail: 'owner_only'
    });
  });

  it('never carries model lists, circuit state, limits, budgets or readiness config', () => {
    const text = JSON.stringify(publicHealthView(full));
    for (const leak of ['m1', 'failures', 'maxToolRounds', 'remaining', 'githubReadMode', 'variables', 'runtime', 'opencodeGoEnabled', 'opencodeZenEnabled', 'private-key']) expect(text).not.toContain(leak);
  });

  it('treats missing or odd values as not configured', () => {
    expect(publicHealthView({ status: 'broken', nvidiaConfigured: 'yes' })).toMatchObject({ status: 'unknown', nvidiaConfigured: false, readiness: {} });
  });
});
