import {describe,it,expect} from 'vitest';
import {taskDisplay,taskDisplayLabel,normalizeTaskProgress} from './agent-task-progress.ts';
describe('detached task display',()=>{
 it('keeps explicit verified progress and ignores older stage updates',()=>{
 const a=taskDisplay({progress:{stage:'reviewing',at:1000,path:'core.py',model:'nvidia/model',attempt:2},totalFiles:2,completedFiles:1,startedAt:900},1000);
 const b=taskDisplay({progress:{stage:'reading',at:800},totalFiles:2,completedFiles:1},1100,a);
 expect(b.progress?.stage).toBe('reviewing');expect(b.completed).toBe(1);expect(b.startedAt).toBe(900);
 expect(taskDisplayLabel(b,true,true,1100)).toBe('Kod denetleniyor');
 });
 it('does not present a disconnected or queued task as live generation',()=>{
 const a=taskDisplay({progress:{stage:'generating',at:1000}},1000);
 expect(taskDisplayLabel(a,true,true,47000)).toContain('güncellenemedi');
 expect(taskDisplayLabel(a,true,false,1100)).toContain('güncellenemedi');
 const b=taskDisplay({queued:true},1100,a);expect(b.progress).toBeUndefined();expect(taskDisplayLabel(b,true,true,1100)).toContain('kuyrukta');
 expect(normalizeTaskProgress({stage:'invented',at:1000})).toBeUndefined();
 expect(normalizeTaskProgress({stage:'reading',at:1000,path:'../secret',model:'<script>'})).toEqual({stage:'reading',at:1000});
 });
});
