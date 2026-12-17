// One place for the limits that keep Hafize inside free plans (Render 512 MB, Upstash daily commands,
// free NVIDIA/Groq quotas). lib/resource-budgets.test.ts checks every module against these numbers,
// so a change in one place without the others fails the suite.
export const RESOURCE_BUDGET = Object.freeze({
  renderMemoryMb: 512,
  runtimeStatusPollMs: 60_000,
  conversationPollActiveMs: 60_000,
  conversationPollIdleMs: 300_000,
  taskPollMs: 15_000,
  sharedTabs: 3,
  agentSteps: 8,
  webAgentSteps: 20,
  workerIdleMs: 120_000,
  workerSessionMs: 600_000
});

// The status pill only matters while someone can see it. A hidden tab that asked /api/health every
// minute kept the free Render instance from sleeping for as long as the tab stayed open.
export function runtimeRefreshDue(hidden:boolean,checkedAt:string|null,now:number,interval=RESOURCE_BUDGET.runtimeStatusPollMs):boolean{
  if(hidden)return false;
  if(!checkedAt)return true;
  const at=Date.parse(checkedAt);
  return !Number.isFinite(at)||now-at>=interval;
}
