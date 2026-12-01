import {describe,it,expect} from 'vitest';
import {createUpstashScheduleStore} from './upstash-schedule-store.ts';
import {createScheduleStorageRuntime} from './schedule-storage-runtime.ts';

const env={UPSTASH_REDIS_REST_URL:'https://test.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test-token',HAFIZE_SCHEDULE_CLOUD_NAMESPACE:'test',HAFIZE_SCHEDULE_CLOUD_INITIALIZE_EMPTY:'1'};
const key=Buffer.alloc(32,19);
const now=()=>new Date('2026-12-01T12:00:00Z');
const input=(id:string)=>({ownerId:'owner',traceId:'trace-'+id,agentId:'agent',task:'Private task '+id,runAt:'2026-12-01T11:59:00Z',maxAttempts:2});
function redis(){
 let revision:string|null=null,body:string|null=null;
 let fail=false,lose=false,conflicts=0,writes=0;
 const fetchImpl=(async(_url:unknown,init?:RequestInit)=>{
  if(fail)throw Error('private provider failure');
  const args=JSON.parse(String(init?.body)) as string[];
  let result:unknown;
  if(args[0]==='HMGET')result=[revision,body];
  else if(args[0]==='EVAL'){
   const base=args[4],next=args[5]!,sealed=args[6]!;
   if(revision===next)result=1;
   else if((revision||'')!==base){conflicts++;result=0;}
   else{revision=next;body=sealed;writes++;result=1;if(lose){lose=false;throw Error('response lost');}}
  }else throw Error('unexpected command');
  return new Response(JSON.stringify({result}),{status:200});
 }) as typeof fetch;
 const create=(over:Partial<typeof env>={},recoveryKey=key)=>createUpstashScheduleStore({env:{...env,...over},recoveryKey,storeOptions:{now},fetchImpl});
 return {create,raw:()=>({revision,body,writes,conflicts}),offline:(v:boolean)=>{fail=v;},loseNext:()=>{lose=true;},clear:()=>{revision=null;body=null;},corrupt:()=>{body='invalid';}};
}
describe('encrypted cloud schedule store',()=>{
 it('preserves tasks across instances, atomically merges concurrent changes and claims only once',async()=>{
  const r=redis(),a=r.create(),b=r.create();await a.open();await b.open();
  await Promise.all([a.add(input('one')),b.add(input('two'))]);
  const entries=(await a.snapshot()).entries;
  expect(entries.map(x=>x.task).sort()).toEqual(['Private task one','Private task two']);
  expect(new Set(entries.map(x=>x.scheduleId)).size).toBe(2);
  expect(r.raw().body).not.toContain('Private task');
  expect(r.raw().conflicts).toBeGreaterThan(0);
  const c=r.create({HAFIZE_SCHEDULE_CLOUD_INITIALIZE_EMPTY:'0'});await c.open();
  const claims=await Promise.all([a.claimDue({limit:1}),c.claimDue({limit:1})]) as {scheduleId:string}[][];
  expect(new Set(claims.flat().map(x=>x.scheduleId)).size).toBe(2);
  const idleWrites=r.raw().writes;
  expect(await b.claimDue({limit:1})).toEqual([]);
  expect(r.raw().writes).toBe(idleWrites);
 });
 it('retries an identical revision after losing the response without inserting twice',async()=>{
  const r=redis(),a=r.create();await a.open();r.loseNext();await a.add(input('one'));
  expect((await a.snapshot()).entries).toHaveLength(1);
  expect(r.raw().writes).toBe(2);
 });
 it('fails closed on missing data, a wrong key, corrupt data or a provider outage',async()=>{
  const r=redis(),missing=r.create({HAFIZE_SCHEDULE_CLOUD_INITIALIZE_EMPTY:'0'});
  await expect(missing.open()).rejects.toThrow('SCHEDULE_CLOUD_UNINITIALIZED');
  const a=r.create();await a.open();await a.add(input('one'));
  const wrong=r.create({},Buffer.alloc(32,55));
  await expect(wrong.open()).rejects.toThrow('SCHEDULE_CLOUD_CORRUPT');
  r.offline(true);await expect(a.add(input('two'))).rejects.toThrow('SCHEDULE_CLOUD_UNAVAILABLE');r.offline(false);
  expect((await a.snapshot()).entries).toHaveLength(1);
  r.corrupt();await expect(a.snapshot()).rejects.toThrow('SCHEDULE_CLOUD_CORRUPT');
  r.clear();await expect(a.snapshot()).rejects.toThrow('SCHEDULE_CLOUD_UNINITIALIZED');
 });
 it('rejects unsafe endpoints and explicit file-to-cloud switch without migration',async()=>{
  expect(()=>createUpstashScheduleStore({env:{...env,UPSTASH_REDIS_REST_URL:'https://example.com/'},recoveryKey:key})).toThrow('SCHEDULE_CLOUD_NOT_CONFIGURED');
  await expect(createScheduleStorageRuntime({env:{HAFIZE_SCHEDULE_STORAGE_MODE:'upstash',HAFIZE_SCHEDULE_STORAGE_FILE:'/tmp/old.enc',HAFIZE_SCHEDULE_STORAGE_KEY_BASE64:key.toString('base64')}})).rejects.toThrow('SCHEDULE_STORAGE_MIGRATION_REQUIRED');
 });
});
