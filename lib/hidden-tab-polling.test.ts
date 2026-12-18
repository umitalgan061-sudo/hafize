import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {taskResultsPollDue,taskResultsPollMs,TASK_RESULTS_POLL,visiblePoll} from '../public/typed/resource-budget.ts';

const MIN=60_000;
describe('task results in a hidden tab', () => {
  it('asks every minute while visible', () => {
    expect(taskResultsPollMs(null)).toBe(TASK_RESULTS_POLL.visibleMs);
  });
  it('backs off while hidden and stops before Render could sleep', () => {
    expect(taskResultsPollMs(0)).toBe(MIN);
    expect(taskResultsPollMs(3*MIN)).toBe(2*MIN);
    expect(taskResultsPollMs(7*MIN)).toBe(4*MIN);
    expect(taskResultsPollMs(TASK_RESULTS_POLL.hiddenGraceMs)).toBeNull();
    expect(taskResultsPollMs(6*60*MIN)).toBeNull();
    // The grace has to end well inside Render's 15 minute idle window.
    expect(TASK_RESULTS_POLL.hiddenGraceMs).toBeLessThanOrEqual(10*MIN);
  });
  it('counts requests in a tab left hidden for a day: a handful, then none', () => {
    const start=0,hiddenSince=0;let last=-MIN,count=0;
    for(let now=start;now<24*60*MIN;now+=15_000)if(taskResultsPollDue(hiddenSince,last,now)){last=now;count++;}
    expect(count).toBeLessThanOrEqual(6);
    let visibleLast=-MIN,visibleCount=0;
    for(let now=0;now<60*MIN;now+=15_000)if(taskResultsPollDue(null,visibleLast,now)){visibleLast=now;visibleCount++;}
    expect(visibleCount).toBe(60);
  });
  it('reads the page visibility the same way for every panel', () => {
    expect(visiblePoll(undefined)).toBe(true);
    expect(visiblePoll({hidden:false,visibilityState:'visible'})).toBe(true);
    expect(visiblePoll({hidden:true})).toBe(false);
    expect(visiblePoll({visibilityState:'hidden'})).toBe(false);
  });
  it('keeps every timed panel request behind the visibility check', () => {
    const src=(f:string)=>readFileSync(new URL(`../public/typed/${f}`,import.meta.url),'utf8');
    expect(src('app-install.ts').match(/setInterval\(\(\) => \{ if \(!document\.hidden && panel/g)?.length).toBe(2);
    expect(src('scheduled-tasks.ts')).toContain('setInterval?.(()=>{if(root.document?.hidden)return;');
    expect(src('member-chat.ts')).toContain('requestPoll=setInterval(()=>{if(document.hidden)return;');
    expect(src('task-notifications.ts')).toContain('if(taskResultsPollDue(hiddenSince,lastPollAt,Date.now()))poll();');
  });
});
