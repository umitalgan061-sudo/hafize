import { AsyncLocalStorage } from 'node:async_hooks';

/** Default ceiling on upstream NVIDIA attempts for one agent run, experts and router retries included. */
export const AGENT_NVIDIA_CALL_BUDGET = 600;

type RunBudget = { limit: number; calls: number };

/** A local admission decision, not a provider outage or retryable model error. */
export class AgentCallBudgetExceededError extends Error {
  constructor() {
    super('AGENT_NVIDIA_CALL_BUDGET_EXHAUSTED');
    this.name = 'AgentCallBudgetExceededError';
  }
}
export const isAgentCallBudgetExceeded = (error: unknown): error is AgentCallBudgetExceededError =>
  error instanceof AgentCallBudgetExceededError;

export type AgentCallBudget = {
  /** Runs `fn` with a fresh per-run counter; nested runs share the outer counter. */
  run<T>(fn: () => T, limit?: number): T;
  /** Atomically admits one attempt, or throws before the transport is called. Outside a run it does nothing. */
  charge(): void;
  /** True once the current run has used its whole budget. Always false outside a run. */
  exhausted(): boolean;
  /** Counter for the current run, or null outside a run. */
  current(): { limit: number; calls: number } | null;
};

export function createAgentCallBudget(defaultLimit = AGENT_NVIDIA_CALL_BUDGET): AgentCallBudget {
  const storage = new AsyncLocalStorage<RunBudget>();
  const safeLimit = (value: number | undefined) =>
    Number.isInteger(value) && (value as number) > 0 ? (value as number) : defaultLimit;
  return {
    run(fn, limit) {
      if (storage.getStore()) return fn();
      return storage.run({ limit: safeLimit(limit), calls: 0 }, fn);
    },
    charge() {
      const store = storage.getStore();
      if (!store) return;
      if (store.calls >= store.limit) throw new AgentCallBudgetExceededError();
      store.calls += 1;
    },
    exhausted() {
      const store = storage.getStore();
      return Boolean(store && store.calls >= store.limit);
    },
    current() {
      const store = storage.getStore();
      return store ? { limit: store.limit, calls: store.calls } : null;
    }
  };
}
