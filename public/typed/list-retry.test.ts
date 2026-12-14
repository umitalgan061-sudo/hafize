import {describe,it,expect} from 'vitest';
import {createListRetry} from './list-retry.ts';
function clock(){const timers:{fn:()=>void;ms:number}[]=[];return {timers,schedule:(fn:()=>void,ms:number)=>{timers.push({fn,ms});return timers.length as unknown as ReturnType<typeof setTimeout>;},cancel:()=>{}};}
const flush=()=>new Promise(r=>setTimeout(r,0));
describe('list load retry',()=>{
 it('backs off 5/15/30/60 s, marks retries and stops after a success',async()=>{
  const c=clock(),calls:boolean[]=[];let okAfter=4;
  const r=createListRetry(async(retry)=>{calls.push(retry);return calls.length>=okAfter;},{schedule:c.schedule,cancel:c.cancel,hidden:()=>false});
  await r.run();
  for(let i=0;i<3;i++){c.timers.at(-1)!.fn();await flush();}
  expect(c.timers.map(t=>t.ms)).toEqual([5000,15000,30000]);
  expect(calls).toEqual([false,true,true,true]);expect(r.failures()).toBe(0);
  okAfter=99;await r.run();expect(c.timers.at(-1)!.ms).toBe(5000);
 });
 it('waits while hidden and retries once when the tab becomes visible',async()=>{
  const c=clock();let hidden=true,n=0;
  const r=createListRetry(async()=>{n++;return n>1;},{schedule:c.schedule,cancel:c.cancel,hidden:()=>hidden});
  await r.run();expect(c.timers).toHaveLength(0);
  r.visible();expect(n).toBe(1);
  hidden=false;r.visible();await flush();expect(n).toBe(2);
  r.visible();await flush();expect(n).toBe(2);
 });
 it('treats a thrown load as a failure, never overlaps loads and reruns a request made during a load',async()=>{
  const c=clock();let n=0,release:()=>void=()=>{};
  const r=createListRetry(()=>{n++;return new Promise<boolean>((_,reject)=>{release=()=>reject(Error('x'));});},{schedule:c.schedule,cancel:c.cancel,hidden:()=>false});
  const first=r.run();void r.run();expect(n).toBe(1);release();await flush();expect(n).toBe(2);release();await first;await flush();expect(c.timers).toHaveLength(1);
 });
});
