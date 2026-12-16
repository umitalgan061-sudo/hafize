import { describe, expect, it } from 'vitest';
import { createToolRoundBudget, roundBudgetStopNote } from './tool-round-budget.ts';
import { modeRoundBudget, understandRequest } from './request-understanding.ts';

const mutations = new Set(['github_develop', 'github_release']);

describe('tool round budget', () => {
  it('grows when the last round reached a tool the turn had not used', () => {
    const budget = createToolRoundBudget({ initial: 8, ceiling: 40 });
    budget.record([{ name: 'web_search', ok: true }]);
    budget.record([{ name: 'web_page_read', ok: true }]);
    expect(budget.extend(null)).toEqual({ extended: true, limit: 12, reason: 'new_tool' });
    expect(budget.limit()).toBe(12);
    expect(budget.reasons()).toEqual(['new_tool']);
  });

  it('does not grow when the model keeps calling tools it already used', () => {
    const budget = createToolRoundBudget({ initial: 8, ceiling: 40 });
    budget.record([{ name: 'web_search', ok: true }]);
    budget.record([{ name: 'web_search', ok: true }]);
    expect(budget.extend(null)).toMatchObject({ extended: false, reason: 'same_tools', limit: 8 });
  });

  it('stops growing on a repeated call or a round where nothing succeeded', () => {
    const repeated = createToolRoundBudget({ initial: 3, ceiling: 40 });
    repeated.record([{ name: 'memory_search', ok: true }, { name: 'rule_list', ok: false, repeated: true }]);
    expect(repeated.extend(null).reason).toBe('repeated');
    const failed = createToolRoundBudget({ initial: 3, ceiling: 40 });
    failed.record([{ name: 'web_search', ok: false }]);
    expect(failed.extend(null).reason).toBe('no_success');
  });

  it('gives a successful write the rounds it needs to be verified', () => {
    const budget = createToolRoundBudget({ initial: 8, ceiling: 40, mutationTools: mutations });
    budget.record([{ name: 'github_develop', ok: true }]);
    budget.record([{ name: 'github_develop', ok: true }]);
    expect(budget.extend(null)).toMatchObject({ extended: true, reason: 'verification' });
  });

  it('keeps a model call in reserve for the final answer and respects the provider minute limit', () => {
    const quota = createToolRoundBudget({ initial: 8, ceiling: 40 });
    quota.record([{ name: 'web_search', ok: true }]);
    expect(quota.extend(4)).toMatchObject({ extended: false, reason: 'quota_reserve' });
    expect(quota.extend(5)).toMatchObject({ extended: true, limit: 12 });
    const pressure = createToolRoundBudget({ initial: 8, ceiling: 40 });
    pressure.record([{ name: 'web_search', ok: true }]);
    expect(pressure.extend(100, 3)).toMatchObject({ extended: false, reason: 'provider_pressure' });
  });

  it('never passes the server ceiling and extends at most three times', () => {
    const budget = createToolRoundBudget({ initial: 8, ceiling: 18 });
    const grow = (tool: string) => { budget.record([{ name: tool, ok: true }]); return budget.extend(null); };
    expect(grow('a').limit).toBe(12);
    expect(grow('b').limit).toBe(16);
    expect(grow('c').limit).toBe(18);
    expect(grow('d')).toMatchObject({ extended: false, reason: 'at_ceiling' });
    const capped = createToolRoundBudget({ initial: 3, ceiling: 200 });
    for (const tool of ['a', 'b', 'c']) { capped.record([{ name: tool, ok: true }]); capped.extend(null); }
    capped.record([{ name: 'd', ok: true }]);
    expect(capped.extend(null).reason).toBe('extensions_used');
    expect(capped.limit()).toBe(3 + 3 * 2);
  });

  it('tells the final answer why the work stopped and that "devam et" resumes it with the full budget', () => {
    const budget = createToolRoundBudget({ initial: 8, ceiling: 40 });
    budget.record([{ name: 'web_search', ok: true }]);
    budget.extend(null);
    const note = roundBudgetStopNote(budget);
    expect(note).toContain('12 araç turu doldu');
    expect(note).toContain('1 kez uzatıldı');
    expect(note).toContain('Devam et');
    const resumed = understandRequest('devam et', { history: ['Yarın Ankara için hava durumunu söyler misin'] });
    expect(resumed.references).toBe(true);
    expect(modeRoundBudget(resumed, 200)).toBe(200);
  });
});
