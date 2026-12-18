import {describe,it,expect,vi} from 'vitest';
import {readMemoryPressure} from '../browser-worker/memory.mjs';
import {createSessionManager} from '../browser-worker/session.mjs';
const MIB=1024*1024;
describe('worker cgroup memory guard',()=>{
 it('recognizes 503 of 512 MiB before the kernel kills the browser',()=>{
  const read=(p:string)=>String(p.endsWith('memory.current')?503*MIB:512*MIB);
  expect(readMemoryPressure(read)).toEqual({known:true,usedMiB:503,limitMiB:512,pressure:true});
 });
 it('counts the working set, not page cache the kernel can reclaim',()=>{
  const files:Record<string,string>={'/sys/fs/cgroup/memory.current':String(485*MIB),'/sys/fs/cgroup/memory.max':String(512*MIB),'/sys/fs/cgroup/memory.stat':'anon '+300*MIB+'\nactive_file '+40*MIB+'\ninactive_file '+145*MIB+'\n'};
  expect(readMemoryPressure((p:string)=>files[p])).toEqual({known:true,usedMiB:340,limitMiB:512,pressure:false});
  files['/sys/fs/cgroup/memory.stat']='inactive_file '+5*MIB;
  expect(readMemoryPressure((p:string)=>files[p])).toMatchObject({usedMiB:480,pressure:true});
 });
 it('ignores unknown unlimited and nonsensical cgroup values',()=>{
  expect(readMemoryPressure(()=> 'max')).toEqual({known:false,pressure:false});
  expect(readMemoryPressure(()=>{throw Error('not mounted');})).toEqual({known:false,pressure:false});
 });
 it('rejects new work before spawning Chromium under memory pressure',async()=>{
  const browser={openPage:vi.fn(),shutdown:vi.fn()};
  const m=createSessionManager({browser,memoryCheck:()=>({pressure:true})});
  await expect(m.execute('a'.repeat(64),{op:'open',url:'https://kentrehberi.ankara.bel.tr/'})).rejects.toMatchObject({code:'BROWSER_MEMORY_PRESSURE'});
  expect(browser.openPage).not.toHaveBeenCalled();
  expect(browser.shutdown).toHaveBeenCalledOnce();
 });
});
