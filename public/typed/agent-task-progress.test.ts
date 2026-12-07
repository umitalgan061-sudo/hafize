import {describe,it,expect} from 'vitest';
import {taskDisplay,taskDisplayLabel,normalizeTaskProgress,taskPollDue,taskStatusStale} from './agent-task-progress.ts';
describe('detached task display',()=>{
 it('keeps explicit verified progress and ignores older stage updates',()=>{
 const a=taskDisplay({progress:{stage:'reviewing',at:1000,path:'core.py',model:'nvidia/model',attempt:2},totalFiles:2,completedFiles:1,startedAt:900},1000);
 const b=taskDisplay({progress:{stage:'reading',at:800},totalFiles:2,completedFiles:1},1100,a);
 expect(b.progress?.stage).toBe('reviewing');expect(b.completed).toBe(1);expect(b.startedAt).toBe(900);
 expect(taskDisplayLabel(b,true,true,1100)).toBe('Kod denetleniyor');
 });
 it('does not present a disconnected or queued task as live generation',()=>{
 const a=taskDisplay({progress:{stage:'generating',at:1000}},1000);
 expect(taskDisplayLabel(a,true,true,77000)).toContain('güncellenemedi');
 expect(taskDisplayLabel(a,true,false,1100)).toContain('güncellenemedi');
 const b=taskDisplay({queued:true},1100,a);expect(b.progress).toBeUndefined();expect(taskDisplayLabel(b,true,true,1100)).toContain('kuyrukta');
 expect(normalizeTaskProgress({stage:'invented',at:1000})).toBeUndefined();
 expect(normalizeTaskProgress({stage:'reading',at:1000,path:'../secret',model:'<script>'})).toEqual({stage:'reading',at:1000});
 });
});

it('refreshes well before the stale deadline, tolerates a missed poll and never guesses progress',()=>{
 const a=taskDisplay({},1000);
 expect(taskPollDue(a,1000,15999)).toBe(false);
 expect(taskPollDue(a,1000,16000)).toBe(true);
 expect(taskStatusStale(a,true,47000)).toBe(false);
 expect(taskDisplayLabel(a,true,true,47000)).toContain('işlem kanıtı bekleniyor');
 expect(taskStatusStale(a,true,77000)).toBe(true);
 expect(taskPollDue(a,16000,17000,true)).toBe(false);
 expect(taskPollDue(a,16000,19000,true)).toBe(true);
});
