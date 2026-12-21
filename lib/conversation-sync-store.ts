import {readUpstashReply} from './upstash-rest-guard.ts';
import {createCipheriv,createDecipheriv,createHmac,hkdfSync,randomBytes} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';

const ID=/^[A-Za-z0-9_-]{1,120}$/;
const REV=/^[a-f0-9]{32}$/;
const MAX_BYTES=6*1024*1024;
const MAX_RECORDS=20000;
type Json=Record<string,unknown>;
export type ConversationSyncRow={id:string;revision:string;deleted:boolean;conversation:Json|null};
export type ConversationSyncIndex={id:string;revision:string;deleted:boolean};
const fail=(code:string,status=503):never=>{throw Object.assign(new Error(code),{code,status});};
const object=(v:unknown):v is Json=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
export function validateSyncConversation(value:unknown,id:string):Json {
 if(!object(value)||value.id!==id||!ID.test(id)||typeof value.title!=='string'||value.title.length>120||!Array.isArray(value.messages)||value.messages.length>100000) return fail('CONVERSATION_INVALID',400);
 const seen=new Set<string>();
 for(const m of value.messages){
  if(!object(m)||typeof m.id!=='string'||!ID.test(m.id)||seen.has(m.id)||!['user','assistant'].includes(String(m.role))||typeof m.content!=='string'||m.content.length>5000000) return fail('CONVERSATION_INVALID',400);
  seen.add(m.id);
 }
 if(Buffer.byteLength(JSON.stringify(value))>MAX_BYTES)return fail('CONVERSATION_TOO_LARGE',413);
 return value;
}
// Revision index and encrypted body are changed together; a permanent tombstone
// rejects stale/offline writers. No expiry or destructive replace of entire history.
const CAS="local old=redis.call('HGET',KEYS[1],ARGV[1]); if old and string.sub(old,1,2)=='d:' then return {'deleted',old} end; if (not old and ARGV[2]~='') or (old and old~=ARGV[2]) then return {'conflict',old or ''} end; if not old and redis.call('HLEN',KEYS[1])>=tonumber(ARGV[5]) then return {'limit',''} end; redis.call('HSET',KEYS[1],ARGV[1],ARGV[3]); if string.sub(ARGV[3],1,2)=='d:' then redis.call('HDEL',KEYS[2],ARGV[1]) else redis.call('HSET',KEYS[2],ARGV[1],ARGV[4]) end; return {'ok',ARGV[3]}";
const READ="local v=redis.call('HGET',KEYS[1],ARGV[1]); if not v then return {} end; return {v,redis.call('HGET',KEYS[2],ARGV[1]) or ''}";
// Every open tab asks for the index once a minute (every five when idle), and each ask was an
// HGETALL on the free Upstash plan. All writes pass through this server, so a confirmed read stays
// valid until a write here changes it; the age cap only bounds staleness if a second instance ever
// writes (audit finding 19).
export const CONVERSATION_INDEX_CACHE_MS=5*60_000;
export function createConversationSyncStore({env,recoveryKey,fetchImpl=globalThis.fetch,now=Date.now,indexCacheMs=CONVERSATION_INDEX_CACHE_MS}:{env:Record<string,string|undefined>;recoveryKey?:Buffer;fetchImpl?:typeof fetch;now?:()=>number;indexCacheMs?:number}){
 const indexCache=new Map<string,{at:number;entries:Map<string,ConversationSyncIndex>}>();
 const token=env.UPSTASH_REDIS_REST_TOKEN?.trim()||'';
 let endpoint:URL|null=null;
 try{const u=new URL(env.UPSTASH_REDIS_REST_URL||'');if(u.protocol==='https:'&&/^[a-z0-9-]+\.upstash\.io$/i.test(u.hostname)&&!u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash)endpoint=u;}catch{}
 const key=recoveryKey&&recoveryKey.length>=32?Buffer.from(hkdfSync('sha256',recoveryKey,Buffer.alloc(0),'hafize-conversation-sync-v1',32)):null;
 const configured=Boolean(endpoint&&token&&token.length<=4096&&key);
 function scope(owner:string){if(!configured||!key||!owner)return fail('CONVERSATION_SYNC_NOT_CONFIGURED');return createHmac('sha256',key).update(JSON.stringify(['owner',owner])).digest('hex');}
 const keys=(owner:string)=>{const s=scope(owner);return ['hafize:chat:v1:{'+s+'}:index','hafize:chat:v1:{'+s+'}:body'];};
 function checkId(id:string){if(!ID.test(id))return fail('CONVERSATION_INVALID_ID',400);}
 async function cmd(args:(string|number)[]):Promise<unknown>{
  if(!configured||!endpoint)return fail('CONVERSATION_SYNC_NOT_CONFIGURED');
  let response:Response;
  try{response=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(12000)});}
  catch{return fail('CONVERSATION_SYNC_UNAVAILABLE');}
  const {data,pressure}=await readUpstashReply(response);
  if(pressure==='quota')return fail('CONVERSATION_SYNC_QUOTA');
  if(pressure==='rate_limit'||response.status===429)return fail('CONVERSATION_SYNC_RATE_LIMIT');
  if(pressure==='auth')return fail('CONVERSATION_SYNC_AUTH');
  if(!response.ok)return fail('CONVERSATION_SYNC_UNAVAILABLE');
  if(!object(data)||data.error||!Object.hasOwn(data,'result'))return fail('CONVERSATION_SYNC_UNAVAILABLE');
  return data.result;
 }
 function parseIndex(id:string,value:unknown):ConversationSyncIndex{
  if(!ID.test(id)||typeof value!=='string'||! /^(?:a|d):[a-f0-9]{32}$/.test(value))return fail('CONVERSATION_SYNC_CORRUPT');
  return {id,revision:value.slice(2),deleted:value.startsWith('d:')};
 }
 function seal(owner:string,id:string,rev:string,value:Json){
  if(!key)return fail('CONVERSATION_SYNC_NOT_CONFIGURED');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(JSON.stringify([scope(owner),id,rev])));
  const bytes=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(value)))),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),bytes.toString('base64url')].join('.');
 }
 function open(owner:string,id:string,rev:string,raw:unknown):Json{
  try{if(!key||typeof raw!=='string'||raw.length>9*1024*1024)throw Error();
   const [v,iv,tag,data,...rest]=raw.split('.');if(v!=='v1'||!iv||!tag||!data||rest.length)throw Error();
   const d=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));d.setAAD(Buffer.from(JSON.stringify([scope(owner),id,rev])));d.setAuthTag(Buffer.from(tag,'base64url'));
   return validateSyncConversation(JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(data,'base64url')),d.final()]),{maxOutputLength:MAX_BYTES}).toString('utf8')),id);
  }catch{return fail('CONVERSATION_SYNC_CORRUPT');}
 }
 async function index(owner:string){
  const hit=indexCache.get(owner);
  if(hit&&now()-hit.at<indexCacheMs)return {scope:scope(owner),entries:[...hit.entries.values()]};
  const raw=await cmd(['HGETALL',keys(owner)[0]!]);
  const pairs=Array.isArray(raw)?raw:object(raw)?Object.entries(raw).flat():null;
  if(!pairs||pairs.length%2||pairs.length>MAX_RECORDS*2)return fail('CONVERSATION_SYNC_CORRUPT');
  const entries:ConversationSyncIndex[]=[];
  for(let i=0;i<pairs.length;i+=2)entries.push(parseIndex(String(pairs[i]),pairs[i+1]));
  if(indexCacheMs>0){indexCache.delete(owner);if(indexCache.size>=200)indexCache.delete(indexCache.keys().next().value!);indexCache.set(owner,{at:now(),entries:new Map(entries.map(e=>[e.id,e]))});}
  return {scope:scope(owner),entries};
 }
 async function read(owner:string,id:string):Promise<ConversationSyncRow|null>{
  checkId(id);const result=await cmd(['EVAL',READ,2,...keys(owner),id]);
  if(!Array.isArray(result))return fail('CONVERSATION_SYNC_CORRUPT');
  const cachedIndex=indexCache.get(owner)?.entries;
  if(!result.length){cachedIndex?.delete(id);return null;}
  const entry=parseIndex(id,result[0]);cachedIndex?.set(id,entry);
  return {...entry,conversation:entry.deleted?null:open(owner,id,entry.revision,result[1])};
 }
 async function write(owner:string,id:string,input:unknown){
  checkId(id);
  if(!object(input)||input.scope!==scope(owner)||!(input.base===null||typeof input.base==='string'&&REV.test(input.base))||typeof input.deleted!=='boolean')return fail('CONVERSATION_SYNC_INVALID_WRITE',400);
  const deleted=input.deleted;
  const value=deleted?null:validateSyncConversation(input.conversation,id);
  const rev=randomBytes(16).toString('hex'),next=(deleted?'d:':'a:')+rev;
  let result:unknown;
  try{result=await cmd(['EVAL',CAS,2,...keys(owner),id,input.base?'a:'+input.base:'',next,value?seal(owner,id,rev,value):'',MAX_RECORDS]);}
  catch(error){indexCache.delete(owner);throw error;}
  // A write that may or may not have landed leaves the cached index unknown; a confirmed one updates it.
  if(!Array.isArray(result)||result[0]!=='ok'||typeof result[1]!=='string'){indexCache.delete(owner);}
  if(!Array.isArray(result)||typeof result[0]!=='string')return fail('CONVERSATION_SYNC_CORRUPT');
  if(result[0]==='limit')return fail('CONVERSATION_SYNC_CAPACITY',507);
  if(result[0]!=='ok')return {ok:false,conflict:true,current:result[1]?parseIndex(id,result[1]):null};
  const entry=parseIndex(id,result[1]);
  indexCache.get(owner)?.entries.set(id,entry);
  return {ok:true,entry};
 }
 return Object.freeze({configured,scope,index,read,write});
}
