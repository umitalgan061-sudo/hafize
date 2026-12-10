import {describe,it,expect} from 'vitest';
import {summarizeScheduleRuntime} from './schedule-runtime-card.ts';
import {readFileSync} from 'node:fs';
describe('restored schedule runtime and message animation',()=>{
 it('distinguishes missing from unknown and does not promise uptime',()=>{
  expect(summarizeScheduleRuntime(null).state).toBe('unknown');
  expect(summarizeScheduleRuntime({scheduleWorkerConfigured:false}).state).toBe('offline');
  expect(summarizeScheduleRuntime({scheduleWorkerConfigured:true}).state).toBe('partial');
  const full=summarizeScheduleRuntime({scheduleWorkerConfigured:true,scheduleStorageDurable:true,scheduleLeaseConfigured:true,scheduleApiConfigured:true});
  expect(full.state).toBe('configured');expect(full.summary).toContain('ayrıca doğrulanmalıdır');
 });
 it('animates only new messages, not the last message on every redraw',()=>{
  const css=readFileSync(new URL('../polish.css',import.meta.url),'utf8');
  expect(css).toContain('.message.is-new { animation: polishRise');expect(css).not.toContain('.message:last-child { animation: polishRise');
 });
});

it('shows the system maintenance separately ahead of personal tasks and uses the admin evidence endpoint',()=>{
 const source=readFileSync(new URL('./scheduled-tasks.ts',import.meta.url),'utf8');
 expect(source).toContain("shell.append(head,intro,nightly,listSection,runtimeDetails,create,statusNode)");
 expect(source).toContain("read('/api/admin/nightly-maintenance')");expect(source).toContain("member?.admin!==true");
 expect(source).toContain('Bağımsız otomatik kod onarımı henüz etkin değil.');
});
it('keeps empty new conversations ahead of pinned history and refreshes reused drafts',()=>{
 const shell=readFileSync(new URL('./app-shell.ts',import.meta.url),'utf8');
 const history=readFileSync(new URL('./chat-history-management.ts',import.meta.url),'utf8');
 expect(shell).toContain('Number(b.messages.length===0)-Number(a.messages.length===0)');
 expect(shell).toContain('empty.updatedAt = new Date().toISOString()');
 expect(history).toContain("Number(b.dataset.emptyConversation==='true')-Number(a.dataset.emptyConversation==='true')");
});
