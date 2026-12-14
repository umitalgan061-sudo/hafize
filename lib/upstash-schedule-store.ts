import {readUpstashReply} from './upstash-rest-guard.ts';
// Opt-in, encrypted, revisioned schedule snapshots using the existing Upstash REST service.
// A missing snapshot is never silently interpreted as empty once initialized.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { createTaskScheduleStore } from './task-schedule-store.ts';

const MAX_BYTES=4*1024*1024;
const REV=/^[a-f0-9]{32}$/;
const NAMESPACE=/^[a-zA-Z0-9_-]{1,80}$/;
const CAS="local old=redis.call('HGET',KEYS[1],'revision'); if old==ARGV[2] then return 1 end; if (not old and ARGV[1]~='') or (old and old~=ARGV[1]) then return 0 end; redis.call('HSET',KEYS[1],'revision',ARGV[2],'body',ARGV[3]); return 1";
type Snapshot={entries:Record<string,unknown>[]};
type Version={revision:string|null;snapshot:Snapshot};
type StoreOptions={maxEntries?:number;now?:()=>Date};
type Method='add'|'claimDue'|'complete'|'fail'|'defer'|'cancel';
// The canonical schedule store is a migrated JS module whose inferred default
// parameter type is null. Keep its runtime validation, and describe its actual
// snapshot/operation interface at this typed boundary.
type RestoredStore=Record<Method,(...args:unknown[])=>unknown>&{snapshot:()=>Snapshot;read:(id:string)=>unknown};
const restoreStore=createTaskScheduleStore as unknown as (options:StoreOptions&{initialSnapshot:unknown})=>RestoredStore;
const error=(code:string):never=>{throw Error(code);};
// A store that could not reach Upstash at startup reconnects lazily on first use, at most once
// per REOPEN_INTERVAL_MS, so a quota outage never crashes the server and never hammers Upstash.
const REOPEN_INTERVAL_MS=60_000;
// The worker ticks every few minutes. Reading the whole encrypted schedule from Upstash only to
// find nothing due wastes free quota, so the store remembers when the next entry is due from the
// last snapshot it saw. Changes made through this store update that memory at once; anything
// written elsewhere is picked up within NEXT_DUE_TRUST_MS.
export const NEXT_DUE_TRUST_MS=15*60_000;
export function createUpstashScheduleStore({env, recoveryKey, storeOptions={}, fetchImpl=globalThis.fetch, now=Date.now}:{
 env:Record<string,string|undefined>;recoveryKey?:Buffer;storeOptions?:StoreOptions;fetchImpl?:typeof fetch;now?:()=>number
}){
 const namespace=env.HAFIZE_SCHEDULE_CLOUD_NAMESPACE?.trim()||'';
 const token=env.UPSTASH_REDIS_REST_TOKEN?.trim()||'';
 let endpoint:URL;
 try{
  endpoint=new URL(env.UPSTASH_REDIS_REST_URL||'');
  if(endpoint.protocol!=='https:'||!/^[a-z0-9-]+\.upstash\.io$/i.test(endpoint.hostname)||endpoint.port||endpoint.pathname!=='/'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw Error();
 }catch{return error('SCHEDULE_CLOUD_NOT_CONFIGURED');}
 if(!NAMESPACE.test(namespace)||!token||token.length>4096||!recoveryKey||recoveryKey.length<32)return error('SCHEDULE_CLOUD_NOT_CONFIGURED');
 const key=Buffer.from(hkdfSync('sha256',recoveryKey,Buffer.alloc(0),'hafize-schedule-cloud-v1:'+namespace,32));
 const redisKey='hafize:schedules:v1:{'+namespace+'}';
 const aad=(rev:string)=>Buffer.from(JSON.stringify([redisKey,rev]));
 let opened=false;
 let lastOpenAttempt=-Infinity;
 let opening:Promise<void>|null=null;
 let queue:Promise<unknown>=Promise.resolve();
 let nextDue:{readonly at:number|null;readonly seenAt:number}|null=null;
 const remember=(snapshot:unknown)=>{try{const entries=(snapshot as Snapshot).entries as unknown as readonly {status?:unknown;runAt?:unknown}[];let at:number|null=null;for(const entry of entries){if(entry?.status!=='scheduled')continue;const t=Date.parse(String(entry.runAt));if(!Number.isFinite(t)){nextDue=null;return;}if(at===null||t<at)at=t;}nextDue={at,seenAt:now()};}catch{nextDue=null;}};
 async function cmd(args:(string|number)[]):Promise<unknown>{
  try{
   const response=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
   const {data}=await readUpstashReply(response);
   if(!response.ok)throw Error();
   if(!data||typeof data!=='object'||data.error||!Object.hasOwn(data,'result'))throw Error();
   return data.result;
  }catch{return error('SCHEDULE_CLOUD_UNAVAILABLE');}
 }
 function validate(snapshot:unknown):Snapshot{
  try{
   if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot)||!Array.isArray((snapshot as Snapshot).entries))throw Error();
   return restoreStore({...storeOptions,initialSnapshot:snapshot}).snapshot();
  }catch{return error('SCHEDULE_CLOUD_CORRUPT');}
 }
 function seal(snapshot:Snapshot,rev:string){
  const plain=Buffer.from(JSON.stringify({schemaVersion:1,snapshot}));
  if(plain.length>MAX_BYTES)return error('SCHEDULE_CLOUD_CAPACITY');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(aad(rev));
  const bytes=Buffer.concat([cipher.update(plain),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),bytes.toString('base64url')].join('.');
 }
 function unseal(body:unknown,rev:string):Snapshot{
  try{
   if(typeof body!=='string'||body.length>Math.ceil(MAX_BYTES*4/3)+100)throw Error();
   const [v,i,t,b,...extra]=body.split('.');
   if(v!=='v1'||!i||!t||!b||extra.length)throw Error();
   const iv=Buffer.from(i,'base64url'),tag=Buffer.from(t,'base64url');
   if(iv.length!==12||tag.length!==16)throw Error();
   const decipher=createDecipheriv('aes-256-gcm',key,iv);
   decipher.setAAD(aad(rev));decipher.setAuthTag(tag);
   const plain=Buffer.concat([decipher.update(Buffer.from(b,'base64url')),decipher.final()]);
   if(plain.length>MAX_BYTES)throw Error();
   const envelope=JSON.parse(plain.toString('utf8'));
   if(envelope?.schemaVersion!==1||Object.keys(envelope).some(k=>k!=='schemaVersion'&&k!=='snapshot'))throw Error();
   return validate(envelope.snapshot);
  }catch{return error('SCHEDULE_CLOUD_CORRUPT');}
 }
 async function load():Promise<Version>{
  const raw=await cmd(['HMGET',redisKey,'revision','body']);
  if(!Array.isArray(raw)||raw.length!==2)return error('SCHEDULE_CLOUD_CORRUPT');
  if(raw[0]===null&&raw[1]===null)return {revision:null,snapshot:{entries:[]}};
  if(typeof raw[0]!=='string'||!REV.test(raw[0]))return error('SCHEDULE_CLOUD_CORRUPT');
  return {revision:raw[0],snapshot:unseal(raw[1],raw[0])};
 }
 async function write(base:string|null,snapshot:Snapshot){
  const rev=randomBytes(16).toString('hex');
  const args=['EVAL',CAS,1,redisKey,base||'',rev,seal(snapshot,rev)];
  let result:unknown;
  // Retry the exact same revision, not the mutation, after an uncertain transport failure.
  // If another writer has advanced the revision, do not claim the first write failed.
  try{result=await cmd(args);}
  catch{
   try{result=await cmd(args);}catch{return error('SCHEDULE_CLOUD_WRITE_UNCERTAIN');}
   if(result!==1)return error('SCHEDULE_CLOUD_WRITE_UNCERTAIN');
  }
  if(result!==0&&result!==1)return error('SCHEDULE_CLOUD_WRITE_UNCERTAIN');
  return result===1;
 }
 function open(){
  if(opened)return Promise.resolve();
  lastOpenAttempt=now();
  opening??=openOnce().finally(()=>{opening=null;});
  return opening;
 }
 async function openOnce(){
  const value=await load();
  if(value.revision===null){
   if(env.HAFIZE_SCHEDULE_CLOUD_INITIALIZE_EMPTY!=='1')return error('SCHEDULE_CLOUD_UNINITIALIZED');
   if(!await write(null,{entries:[]})){
    const current=await load();
    if(current.revision===null)return error('SCHEDULE_CLOUD_UNINITIALIZED');
   }
  }
  opened=true;
 }
 async function current(){
  if(!opened){
   const elapsed=now()-lastOpenAttempt;
   if(!opening&&elapsed>=0&&elapsed<REOPEN_INTERVAL_MS)return error('SCHEDULE_CLOUD_NOT_OPEN');
   await open();
  }
  const value=await load();
  if(value.revision===null)return error('SCHEDULE_CLOUD_UNINITIALIZED');
  return value;
 }
 function mutate(method:Method,...args:unknown[]){
  const task=queue.then(async()=>{
   for(let i=0;i<5;i++){
    const base=await current();
    const candidate=restoreStore({...storeOptions,initialSnapshot:base.snapshot});
    const fn=candidate[method] as (...values:unknown[])=>unknown;
    const result=fn(...args);
    if(method==='claimDue'&&Array.isArray(result)&&result.length===0){remember(base.snapshot);return result;}
    const next=candidate.snapshot();
    if(await write(base.revision,next)){remember(next);return result;}
   }
   return error('SCHEDULE_CLOUD_CONFLICT');
  });
  queue=task.catch(()=>undefined);
  return task;
 }
 async function snapshot(){return (await current()).snapshot;}
 async function read(id:string){const value=await current();return restoreStore({...storeOptions,initialSnapshot:value.snapshot}).read(id);}
 return Object.freeze({open,isOpen:()=>opened,snapshot,read,add:(input:unknown)=>mutate('add',input),claimDue:(input:unknown)=>{const hint=nextDue,t=now();if(hint&&t-hint.seenAt>=0&&t-hint.seenAt<NEXT_DUE_TRUST_MS&&(hint.at===null||hint.at>t))return Promise.resolve([]);return mutate('claimDue',input);},complete:(id:string)=>mutate('complete',id),fail:(id:string,input:unknown)=>mutate('fail',id,input),defer:(id:string,input:unknown)=>mutate('defer',id,input),cancel:(id:string)=>mutate('cancel',id)});
}
