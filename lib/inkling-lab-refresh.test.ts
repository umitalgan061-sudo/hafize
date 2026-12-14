import {describe,it,expect,vi} from 'vitest';
import {createModelLab} from './model-lab.ts';
import {createInklingLabRefresh} from './inkling-lab-refresh.ts';
import {INKLING_MODELS} from './model-lab-provider-profile.ts';
describe('bounded Inkling refresh',()=>{
 it('limits failed attempts and alternates candidates without user input',async()=>{
  let now=1_000_000;const ids:string[]=[];
  const lab=createModelLab({allowed:INKLING_MODELS,now:()=>now,request:async(_path,body)=>{ids.push(String(body?.model));return new Response('',{status:404});}});
  const refresh=createInklingLabRefresh(lab,()=>now,vi.fn());
  await Promise.all([refresh.tick(),refresh.tick()]);
  await refresh.tick();await refresh.tick();
  expect(ids).toEqual([...INKLING_MODELS]);
  now+=6*60*60_000+1;await refresh.tick();expect(ids).toHaveLength(3);
  await refresh.stop();await refresh.tick();expect(ids).toHaveLength(3);
 });
 it('does not consume extra quota during a provider pause',async()=>{
  const request=vi.fn(async()=>new Response('',{status:429}));
  const lab=createModelLab({allowed:INKLING_MODELS,request});
  const refresh=createInklingLabRefresh(lab,Date.now,vi.fn());
  await refresh.tick();await refresh.tick();expect(request).toHaveBeenCalledTimes(1);await refresh.stop();
 });
});
