import {describe,expect,it} from 'vitest';
import {RESOURCE_BUDGET,runtimeRefreshDue} from '../public/typed/resource-budget.ts';
import {TASK_POLL_INTERVAL} from '../public/typed/agent-task-progress.ts';
import {conversationPollMs} from '../public/typed/conversation-sync.ts';
import {MAX_SHARED_TABS} from '../public/typed/local-browser-client.ts';
import * as driver from '../public/typed/browser-agent-driver.ts';
import * as step from './browser-agent-step.ts';
import {MAX_TABS as WORKER_TABS} from '../browser-worker/shared-tab.mjs';
import {IDLE_MS,SESSION_MS} from '../browser-worker/policy.mjs';

describe('resource budgets', () => {
  it('keeps polling at or above the agreed intervals', () => {
    expect(TASK_POLL_INTERVAL).toBe(RESOURCE_BUDGET.taskPollMs);
    expect(conversationPollMs(0)).toBe(RESOURCE_BUDGET.conversationPollActiveMs);
    expect(conversationPollMs(10*60_000)).toBe(RESOURCE_BUDGET.conversationPollIdleMs);
    expect(RESOURCE_BUDGET.runtimeStatusPollMs).toBeGreaterThanOrEqual(60_000);
  });
  it('keeps the tab and step limits the same in the page, the server and the browser worker', () => {
    expect([MAX_SHARED_TABS,step.MAX_TABS,WORKER_TABS]).toEqual(Array(3).fill(RESOURCE_BUDGET.sharedTabs));
    expect([driver.MAX_AGENT_STEPS,step.MAX_AGENT_STEPS]).toEqual([RESOURCE_BUDGET.agentSteps,RESOURCE_BUDGET.agentSteps]);
    expect([driver.MAX_WEB_AGENT_STEPS,step.MAX_WEB_AGENT_STEPS]).toEqual([RESOURCE_BUDGET.webAgentSteps,RESOURCE_BUDGET.webAgentSteps]);
  });
  it('closes idle browser sessions on the agreed schedule', () => {
    expect(IDLE_MS).toBe(RESOURCE_BUDGET.workerIdleMs);
    expect(SESSION_MS).toBe(RESOURCE_BUDGET.workerSessionMs);
  });
  it('asks for the runtime status only while the page is visible', () => {
    const now=Date.parse('2026-12-17T15:00:00Z');
    expect(runtimeRefreshDue(true,null,now)).toBe(false);
    expect(runtimeRefreshDue(false,null,now)).toBe(true);
    expect(runtimeRefreshDue(false,'2026-12-17T14:59:30Z',now)).toBe(false);
    expect(runtimeRefreshDue(false,'2026-12-17T14:58:59Z',now)).toBe(true);
    expect(runtimeRefreshDue(false,'not a date',now)).toBe(true);
  });
});
