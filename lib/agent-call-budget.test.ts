import { describe, expect, it } from 'vitest';
import { createAgentCallBudget, AGENT_NVIDIA_CALL_BUDGET } from './agent-call-budget.ts';

describe('agent call budget', () => {
  it('does nothing outside a run', () => {
    const budget = createAgentCallBudget(2);
    budget.charge(); budget.charge(); budget.charge();
    expect(budget.exhausted()).toBe(false);
    expect(budget.current()).toBeNull();
  });

  it('counts calls across awaits and reports exhaustion at the limit', async () => {
    const budget = createAgentCallBudget(3);
    const seen = await budget.run(async () => {
      budget.charge();
      await new Promise((resolve) => setTimeout(resolve, 1));
      budget.charge();
      const before = budget.exhausted();
      await Promise.all([Promise.resolve().then(() => budget.charge())]);
      return { before, after: budget.exhausted(), current: budget.current() };
    });
    expect(seen).toEqual({ before: false, after: true, current: { limit: 3, calls: 3 } });
  });

  it('keeps concurrent runs separate', async () => {
    const budget = createAgentCallBudget(2);
    const a = budget.run(async () => { budget.charge(); budget.charge(); await Promise.resolve(); return budget.exhausted(); });
    const b = budget.run(async () => { budget.charge(); await Promise.resolve(); return budget.exhausted(); });
    expect(await Promise.all([a, b])).toEqual([true, false]);
  });

  it('shares the outer counter with nested runs and falls back to the default for bad limits', () => {
    const budget = createAgentCallBudget();
    budget.run(() => {
      budget.charge();
      budget.run(() => budget.charge(), 1);
      expect(budget.current()).toEqual({ limit: AGENT_NVIDIA_CALL_BUDGET, calls: 2 });
    }, 0);
  });
});
