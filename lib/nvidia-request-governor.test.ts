import {it,expect,vi} from 'vitest';
import {createNvidiaRequestGovernor} from './nvidia-request-governor.ts';
const url='https://integrate.api.nvidia.com/v1/chat/completions';
it('pauses only background requests after a real quota response and resumes',async()=>{let clock=1000;const fetchImpl=vi.fn(async()=>new Response(null,{status:429,headers:{'retry-after':'120'}}));const g=createNvidiaRequestGovernor({fetchImpl,now:()=>clock});await g.transport('foreground')(url);expect(g.status()).toMatchObject({attempts:1,throttles:1,backgroundPausedMs:120000});expect((await g.transport('background')(url)).status).toBe(429);expect(fetchImpl).toHaveBeenCalledTimes(1);clock+=120001;await g.transport('background')(url);expect(fetchImpl).toHaveBeenCalledTimes(2);});
it('does not interfere with local hosts or retain content',async()=>{const fetchImpl=vi.fn(async()=>new Response(null,{status:200}));const g=createNvidiaRequestGovernor({fetchImpl});await g.transport('foreground')('http://127.0.0.1:8000',{body:'private',method:'POST'});expect(g.status().attempts).toBe(0);expect(JSON.stringify(g.status())).not.toContain('private');});
it('gives in-flight foreground headers priority over lab traffic',async()=>{let release!:()=>void;const fetchImpl=vi.fn(async()=>{await new Promise<void>(resolve=>{release=resolve;});return new Response(null,{status:200});});const g=createNvidiaRequestGovernor({fetchImpl});const pending=g.transport('foreground')(url);expect((await g.transport('background')(url)).status).toBe(429);expect(fetchImpl).toHaveBeenCalledTimes(1);release();await pending;expect(g.status().foreground).toBe(0);});

it('tracks an active SSE until consumed or cancelled, without buffering or marking local deferral as a provider throttle',async()=>{const {isLocallyDeferredNvidiaResponse}=await import('./nvidia-request-governor.ts');let source!:ReadableStreamDefaultController<Uint8Array>;const fetchImpl=vi.fn(async()=>new Response(new ReadableStream({start(c){source=c;}}),{headers:{'content-type':'text/event-stream'}}));const g=createNvidiaRequestGovernor({fetchImpl});const stream=await g.transport('foreground')(url);expect(g.status()).toMatchObject({foreground:1,foregroundStreams:1});const deferred=await g.transport('background')(url);expect(isLocallyDeferredNvidiaResponse(deferred)).toBe(true);expect(g.status()).toMatchObject({attempts:1,deferred:1,throttles:0});source.enqueue(new TextEncoder().encode('data: hi\n\n'));source.close();expect(await stream.text()).toBe('data: hi\n\n');expect(g.status().foreground).toBe(0);const second=await g.transport('foreground')(url);await second.body?.cancel();expect(g.status().foreground).toBe(0);});
it('releases streaming admission on request abort',async()=>{const c=new AbortController();const g=createNvidiaRequestGovernor({fetchImpl:async()=>new Response(new ReadableStream({}),{headers:{'content-type':'text/event-stream'}})});const response=await g.transport('foreground')(url,{signal:c.signal});c.abort();expect(g.status().foreground).toBe(0);await response.body?.cancel();});
it('paces foreground requests to the per-key minute limit and defers when the wait would be long',async()=>{
  const {isLocallyDeferredNvidiaResponse}=await import('./nvidia-request-governor.ts');
  let clock=1_000_000;const waits:number[]=[];
  const fetchImpl=vi.fn(async()=>new Response(null,{status:200}));
  const g=createNvidiaRequestGovernor({fetchImpl,now:()=>clock,rpm:5,wait:async(ms)=>{waits.push(ms);clock+=ms;}});
  for(let i=0;i<5;i++){await g.transport('foreground')(url);clock+=11_000;}
  // the sixth request in the same minute waits for the oldest slot (about 5 s), then goes out
  expect((await g.transport('foreground')(url)).status).toBe(200);
  expect(waits).toEqual([5000]);
  expect(fetchImpl).toHaveBeenCalledTimes(6);
  // the window is full again and the next slot is ~11 s away, longer than a person should wait
  const deferred=await g.transport('foreground')(url);
  expect(deferred.status).toBe(429);
  expect(isLocallyDeferredNvidiaResponse(deferred)).toBe(true);
  expect(fetchImpl).toHaveBeenCalledTimes(6);
  expect(g.status()).toMatchObject({rpmLimit:5,lastMinute:5,paced:1,throttles:0});
});
it('keeps background work to half of the minute budget',async()=>{
  const fetchImpl=vi.fn(async()=>new Response(null,{status:200}));
  const g=createNvidiaRequestGovernor({fetchImpl,now:()=>5_000,rpm:6});
  for(let i=0;i<3;i++)expect((await g.transport('background')(url)).status).toBe(200);
  expect((await g.transport('background')(url)).status).toBe(429);
  expect((await g.transport('foreground')(url)).status).toBe(200);
});
it('reads the minute limit from the environment within safe bounds',async()=>{
  const {nvidiaRpmFromEnv,DEFAULT_NVIDIA_RPM}=await import('./nvidia-request-governor.ts');
  expect(nvidiaRpmFromEnv('20')).toBe(20);
  expect(nvidiaRpmFromEnv('2')).toBe(DEFAULT_NVIDIA_RPM);
  expect(nvidiaRpmFromEnv(undefined)).toBe(DEFAULT_NVIDIA_RPM);
});
it('gives background work a daily allowance per UTC day and never stops a person at it',async()=>{
 const {isLocallyDeferredNvidiaResponse}=await import('./nvidia-request-governor.ts');
 let clock=Date.UTC(2026,11,14,23,0,0);const fetchImpl=vi.fn(async()=>new Response(null,{status:200}));
 const g=createNvidiaRequestGovernor({fetchImpl,now:()=>clock,backgroundDaily:2});
 for(let i=0;i<2;i++){await g.transport('background')(url);clock+=61000;}
 const capped=await g.transport('background')(url);
 expect(isLocallyDeferredNvidiaResponse(capped)).toBe(true);
 expect(Number(capped.headers.get('retry-after'))).toBeGreaterThanOrEqual(60);
 expect(fetchImpl).toHaveBeenCalledTimes(2);
 await g.transport('foreground')(url);
 expect(fetchImpl).toHaveBeenCalledTimes(3);
 expect(g.status().daily).toEqual({date:'2026-12-14',foreground:1,background:2,throttles:0,backgroundLimit:2,backgroundCapped:1});
 clock=Date.UTC(2026,11,15,0,0,30);
 await g.transport('background')(url);
 expect(fetchImpl).toHaveBeenCalledTimes(4);
 expect(g.status().daily).toMatchObject({date:'2026-12-15',background:1,backgroundCapped:0});
});
it('reads the daily background allowance from the environment within safe bounds',async()=>{
 const {nvidiaBackgroundDailyFromEnv,DEFAULT_NVIDIA_BACKGROUND_DAILY}=await import('./nvidia-request-governor.ts');
 expect(nvidiaBackgroundDailyFromEnv(undefined)).toBe(DEFAULT_NVIDIA_BACKGROUND_DAILY);
 expect(nvidiaBackgroundDailyFromEnv('500')).toBe(500);
 expect(nvidiaBackgroundDailyFromEnv('50')).toBe(DEFAULT_NVIDIA_BACKGROUND_DAILY);
 expect(nvidiaBackgroundDailyFromEnv('1e9')).toBe(DEFAULT_NVIDIA_BACKGROUND_DAILY);
});

it('shares one total pacing deadline across concurrent agents competing for the next slot',async()=>{
 let now=0;
 const fetchImpl=vi.fn(async()=>new Response(null,{status:200}));
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 const governor=createNvidiaRequestGovernor({rpm:5,now:()=>now,fetchImpl,wait:async()=>gate});
 const call=governor.transport('foreground');
 for(const time of [0,5000,10000,15000,20000]){now=time;await call(url);}
 now=54000;
 const first=call(url), second=call(url);
 now=60000;
 release();
 expect((await first).status).toBe(200);
 const limited=await second;
 expect(limited.status).toBe(429);
 expect(limited.headers.get('retry-after')).toBe('5');
 expect(governor.status()).toMatchObject({attempts:6,deferred:1,throttles:0});
 expect(fetchImpl).toHaveBeenCalledTimes(6);
});
