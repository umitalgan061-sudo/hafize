import {describe,it,expect} from 'vitest';
import {createWatchRepository,createWatchRuntime,RESULTS_CACHE_MS,type WatchAdapter,type WatchVersion} from './proactive-watch-store.ts';
import {WATCH_INTERVAL_MS} from './proactive-watch.ts';
const spec={condition:'Hizmetin yeniden açıldığı resmi kaynaktan doğrulanmalı.',urls:['https://example.com/status']};
const sample={url:spec.urls[0]!,quote:'Service restored. All systems are now operational.',observedAt:'2026-12-14T09:00:00.000Z'};
function fake(){
  let state:WatchVersion={rev:null,body:null};let time=Date.parse(sample.observedAt);let n=0;
  const adapter:WatchAdapter={read:async()=>({...state}),cas:async(expected,rev,body)=>{if(state.rev!==expected)return false;state={rev,body};return true;}};
  const key=Buffer.alloc(32,7),opts={adapter,key,now:()=>time,newId:()=>('00000000-0000-4000-8000-'+String(++n).padStart(12,'0'))};
  return{make:()=>createWatchRepository(opts),time:()=>time,advance:(ms:number)=>{time+=ms;},body:()=>state.body};
}
describe('encrypted durable proactive watch',()=>{
 it('pauses, resumes and edits an active watch without extending it or keeping stale checks',async()=>{
   const f=fake(),a=f.make();const w=await a.create('a',spec);
   const c=(await a.claimDue())!;
   const paused=(await a.update('a',w.id,{paused:true}))!;
   expect(paused).toMatchObject({enabled:false,status:'paused'});
   // The check that was running when the user paused cannot publish a result any more.
   expect(await a.finish(c.id,c.lease,sample)).toBe(false);
   f.advance(WATCH_INTERVAL_MS+1);expect(await a.claimDue()).toBeNull();
   expect(await a.update('a',w.id,{paused:false})).toMatchObject({enabled:true,status:'active'});
   const again=(await a.claimDue())!;await a.finish(again.id,again.lease,null);
   expect((await a.list('a'))[0]?.checks).toBe(1);
   const edited=(await a.update('a',w.id,{condition:'Hizmet yeniden açıldığında resmi sayfa bunu duyurmalı.',urls:['https://example.com/news']}))!;
   expect(edited).toMatchObject({id:w.id,condition:'Hizmet yeniden açıldığında resmi sayfa bunu duyurmalı.',urls:['https://example.com/news'],checks:0,lastCheckedAt:null,expiresAt:w.expiresAt,enabled:true});
   expect(await a.update('b',w.id,{paused:true})).toBeNull();
   await expect(a.update('a',w.id,{paused:'yes'})).rejects.toThrow('INVALID_WATCH');
   await expect(a.update('a',w.id,{condition:'kısa',urls:['https://example.com/news']})).rejects.toThrow('INVALID_WATCH');
   const other=await a.create('a',spec);
   await expect(a.update('a',other.id,{condition:edited.condition,urls:edited.urls})).rejects.toThrow('WATCH_DUPLICATE');
   // A finished watch is not edited back to life.
   await a.update('a',w.id,{paused:true});
   const done=(await a.claimDue())!;expect(done.id).toBe(other.id);await a.finish(done.id,done.lease,sample);
   const matched=(await a.list('a')).find(item=>item.status==='matched')!;
   await expect(a.update('a',matched.id,{paused:false})).rejects.toThrow('WATCH_NOT_ACTIVE');
   // A reopened store reads the paused flag back.
   expect((await f.make().list('a')).find(item=>item.id===w.id)?.status).toBe('paused');
 });
 it('reopens confirmed watches and isolates owners; idempotent creation',async()=>{
   const f=fake(),a=f.make();const w=await a.create('owner-a',spec);
   expect((await a.create('owner-a',spec)).id).toBe(w.id);
   expect(f.body()).not.toContain(spec.condition);
   expect(await f.make().list('owner-b')).toEqual([]);
   expect((await f.make().list('owner-a'))[0]?.id).toBe(w.id);
 });
 it('claims once across processes and silently reschedules an unmatched condition',async()=>{
   const f=fake(),a=f.make(),b=f.make();await a.create('a',spec);
   const claims=await Promise.all([a.claimDue(),b.claimDue()]);
   const valid=claims.filter(Boolean);expect(valid).toHaveLength(1);
   const c=valid[0]!;await a.finish(c.id,c.lease,null);
   expect(await b.claimDue()).toBeNull();expect(await a.results('a')).toEqual([]);
   f.advance(WATCH_INTERVAL_MS+1);expect(await b.claimDue()).not.toBeNull();
 });
 it('cancelled or expired leases cannot publish',async()=>{
   const f=fake(),a=f.make();const w=await a.create('a',spec);const c=(await a.claimDue())!;
   expect(await a.remove('a',w.id)).toBe(true);
   expect(await a.finish(c.id,c.lease,sample)).toBe(false);expect(await a.results('a')).toEqual([]);
 });
 it('matched evidence is durable, read and delete are scoped, the watch stops',async()=>{
   const f=fake(),a=f.make();await a.create('a',spec);
   await createWatchRuntime({store:a,check:async()=>sample,now:f.time}).tick();
   const b=f.make();const results=await b.results('a');expect(results).toHaveLength(1);expect(await b.results('b')).toEqual([]);
   expect((await b.list('a'))[0]?.status).toBe('matched');expect(await b.claimDue()).toBeNull();
   expect(await b.markRead('b',[results[0]!.id])).toBe(0);expect(await b.markRead('a',[results[0]!.id])).toBe(1);
   expect((await f.make().results('a'))[0]?.readAt).toBeTruthy();
   expect(await b.removeResults('a',[results[0]!.id])).toBe(1);expect(await f.make().results('a')).toEqual([]);
 });
});

it('records a failed source observation separately and permits a fresh explicitly requested watch after expiry',async()=>{const f=fake(),a=f.make();const first=await a.create('a',spec);await createWatchRuntime({store:a,check:async()=>{throw Error('WATCH_SOURCE_UNAVAILABLE');},now:f.time}).tick();expect((await a.list('a'))[0]).toMatchObject({lastError:'WATCH_SOURCE_UNAVAILABLE',checks:1});expect(await a.results('a')).toEqual([]);f.advance(8*86400000);expect((await a.list('a'))[0]?.status).toBe('expired');const second=await a.create('a',spec);expect(second.id).not.toBe(first.id);expect(second.enabled).toBe(true);});
it('retries pending result settlement without rechecking the source',async()=>{const f=fake(),a=f.make();await a.create('a',spec);let checks=0,fail=true;const runtime=createWatchRuntime({store:{...a,finish:async(...args)=>{if(fail)throw Error('temporary');return a.finish(...args);}},check:async()=>{checks++;return sample;},now:f.time});await expect(runtime.tick()).rejects.toThrow('temporary');fail=false;f.advance(60000);await runtime.tick();expect(checks).toBe(1);expect(await a.results('a')).toHaveLength(1);await runtime.stop();await runtime.tick(true);expect(checks).toBe(1);});

it('aborts active checks on shutdown and does not publish a late positive verdict',async()=>{const f=fake(),a=f.make();await a.create('a',spec);let begin!:()=>void;const started=new Promise<void>(r=>begin=r);const runtime=createWatchRuntime({store:a,now:f.time,check:async(_spec,signal)=>{begin();await new Promise<void>(r=>signal?.addEventListener('abort',()=>r(),{once:true}));return sample;}});const pending=runtime.tick();await started;await runtime.stop();await pending;expect(await a.results('a')).toEqual([]);expect((await a.list('a'))[0]?.lastError).toBe('WATCH_INTERRUPTED');});

it('only claims new unread results for explicitly enrolled owner devices, once across workers',async()=>{
 const f=fake(),a=f.make(),b=f.make(),endpoint='https://fcm.googleapis.com/fcm/send/abcdefghijklmnop1234';
 await a.enrollPush('a',endpoint);await expect(a.enrollPush('b',endpoint)).rejects.toThrow('PUSH_ENDPOINT_OWNED');
 expect(await b.pushStatus('b',endpoint)).toBe(false);await a.create('a',spec);const claim=(await a.claimDue())!;await a.finish(claim.id,claim.lease,sample);
 const claims=await Promise.all([a.claimPush(),b.claimPush()]);expect(claims.filter(Boolean)).toHaveLength(1);
 expect(await b.claimPush()).toBeNull();await b.revokePush('a',endpoint);expect(await f.make().pushStatus('a',endpoint)).toBe(false);
 expect(f.body()).not.toContain(endpoint);
});
it('does not push historical results to a new subscription or send expired devices',async()=>{
 const f=fake(),a=f.make(),endpoint='https://fcm.googleapis.com/fcm/send/abcdefghijklmnop1234';
 await a.create('a',spec);const c=(await a.claimDue())!;await a.finish(c.id,c.lease,sample);
 f.advance(1000);await a.enrollPush('a',endpoint);expect(await a.claimPush()).toBeNull();
 f.advance(31*86400000);expect(await a.pushStatus('a',endpoint)).toBe(false);
});

it('serves repeated result polls from its own confirmed state for five minutes',async()=>{
  let reads=0;let time=Date.parse(sample.observedAt);
  const inner:WatchAdapter={read:async()=>{reads++;return{rev:null,body:null};},cas:async()=>true};
  const a=createWatchRepository({adapter:inner,key:Buffer.alloc(32,7),now:()=>time});
  expect(await a.results('a')).toEqual([]);expect(await a.results('a')).toEqual([]);expect(reads).toBe(1);
  time+=RESULTS_CACHE_MS-1;await a.results('a');expect(reads).toBe(1);
  time+=1;await a.results('a');expect(reads).toBe(2);
  // Mutations still read a fresh revision and leave the new state cached for the next poll.
  await a.create('a',spec);const before=reads;await a.results('a');expect(reads).toBe(before);
});
