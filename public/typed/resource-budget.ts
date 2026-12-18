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

// Task results in a hidden tab. Render's free instance sleeps after about 15 minutes with no requests,
// so a tab that asked every minute for as long as it stayed open kept it awake all day. A hidden tab
// still asks for a while (a task the owner just started may finish), less and less often, then stops
// until the tab is shown again. A device with background push still gets its notices from the push.
export const TASK_RESULTS_POLL = Object.freeze({ visibleMs: 60_000, hiddenGraceMs: 10 * 60_000 });
/** How long to wait between task-result checks; null means no checks until the tab is visible. */
export function taskResultsPollMs(hiddenForMs:number|null):number|null{
  if(hiddenForMs===null||!Number.isFinite(hiddenForMs)||hiddenForMs<0)return TASK_RESULTS_POLL.visibleMs;
  if(hiddenForMs>=TASK_RESULTS_POLL.hiddenGraceMs)return null;
  if(hiddenForMs<2*60_000)return 60_000;
  if(hiddenForMs<5*60_000)return 120_000;
  return 240_000;
}
export function taskResultsPollDue(hiddenSince:number|null,lastPollAt:number,now:number):boolean{
  const wait=taskResultsPollMs(hiddenSince===null?null:now-hiddenSince);
  return wait!==null&&now-lastPollAt>=wait;
}
// Panels that refresh on a timer (installed app status, scheduled tasks, member requests) only ask
// while the page can be seen.
export function visiblePoll(doc:{hidden?:boolean;visibilityState?:string}|undefined):boolean{
  return !doc||(doc.hidden!==true&&doc.visibilityState!=='hidden');
}
