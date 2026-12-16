import { describe, expect, it } from 'vitest';
import { createAgentCallBudget, AGENT_NVIDIA_CALL_BUDGET, AgentCallBudgetExceededError, isAgentCallBudgetExceeded } from './agent-call-budget.ts';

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

describe('hard per-run admission',()=>{
  it('refuses the first attempt beyond the shared limit without incrementing the counter',()=>{
    const budget=createAgentCallBudget(2);
    budget.run(()=>{
      budget.charge();budget.run(()=>budget.charge(),100);
      expect(()=>budget.charge()).toThrow(AgentCallBudgetExceededError);
      expect(budget.current()).toEqual({limit:2,calls:2});
      expect(budget.exhausted()).toBe(true);
    });
    expect(budget.current()).toBeNull();
  });
  it('admits only the available attempts when experts compete concurrently',async()=>{
    const budget=createAgentCallBudget(3);
    let sent=0;
    await budget.run(async()=>{
      const results=await Promise.allSettled(Array.from({length:12},()=>budget.run(async()=>{
        await Promise.resolve();budget.charge();sent++;
      })));
      expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(3);
      expect(results.filter(r=>r.status==='rejected'&&isAgentCallBudgetExceeded(r.reason))).toHaveLength(9);
      expect(budget.current()).toEqual({limit:3,calls:3});
    });
    expect(sent).toBe(3);
    await budget.run(async()=>{budget.charge();expect(budget.current()?.calls).toBe(1);});
  });
});
