import {readUpstashReply} from './upstash-rest-guard.ts';
import {createCipheriv,createDecipheriv,createHmac,hkdfSync,randomBytes} from 'node:crypto';
const CHUNK=3*1024*1024;
const IMAGE_MIME=/^image\/(?:png|jpeg|webp|gif|svg\+xml)$/;
type Meta={id:string;mime:string;model:string;prompt:string;createdAt:number;size:number;parts:number};
type Input={ownerId:string;bytes:Buffer;mime:string;model:string;prompt?:string;seed?:number};
const fail=(code:string,status=503):never=>{throw Object.assign(new Error(code),{code,status});};
// Temporary chunks expire if a deploy interrupts a write. Only commit publishes
// an image ID; all quota, metadata and chunk persistence changes are atomic.
const COMMIT="local n=tonumber(ARGV[4]); if redis.call('EXISTS',KEYS[1])==1 then return 0 end; for i=4,#KEYS do if redis.call('EXISTS',KEYS[i])==0 then return -1 end end; local used=tonumber(redis.call('GET',KEYS[3]) or '0'); if used+n>tonumber(ARGV[5]) then return -2 end; if tonumber(ARGV[6])>0 and redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[6]) then return -2 end; redis.call('SET',KEYS[1],ARGV[1]); redis.call('ZADD',KEYS[2],ARGV[2],ARGV[3]); redis.call('INCRBY',KEYS[3],n); for i=4,#KEYS do redis.call('PERSIST',KEYS[i]) end; return 1";
const REMOVE="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('DEL',KEYS[1]); redis.call('ZREM',KEYS[2],ARGV[2]); redis.call('DECRBY',KEYS[3],ARGV[3]); for i=4,#KEYS do redis.call('DEL',KEYS[i]) end; return 1";
// Per-account byte caps. Stored values are AES-GCM sealed and base64url encoded (about 4/3 of
// the raw size), and the free Upstash database holds 256 MB for everything Hafize keeps there
// (sessions, schedules, agent journal, backups). The old 96 MB + 64 MB raw caps let one account
// take about 213 MB of it (audit finding 30). Existing items are never removed by a lower cap;
// only new uploads are refused with IMAGE_STORAGE_CAPACITY once an account is over it.
export const DURABLE_IMAGE_ACCOUNT_MB=48, DURABLE_DOCUMENT_ACCOUNT_MB=32;
export function accountLimitBytes(env:Record<string,string|undefined>,document:boolean){
 const raw=Number.parseInt(String((document?env.HAFIZE_DURABLE_DOCUMENT_ACCOUNT_MB:env.HAFIZE_DURABLE_IMAGE_ACCOUNT_MB)??''),10);
 const mb=Number.isInteger(raw)?Math.min(Math.max(raw,16),document?64:96):(document?DURABLE_DOCUMENT_ACCOUNT_MB:DURABLE_IMAGE_ACCOUNT_MB);
 return mb*1024*1024;
}
function createSingleDurableImageStore({env,recoveryKey,fetchImpl=globalThis.fetch,kind='image'}:{env:Record<string,string|undefined>;recoveryKey?:Buffer;fetchImpl?:typeof fetch;kind?:'image'|'document'}){
 const document=kind==='document';
 const ID=document?/^doc_[a-f0-9]{20}$/:/^img_[a-f0-9]{20}$/;
 const MIME=document?/^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,59}\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,59}$/:IMAGE_MIME;
 const MAX=(document?16:8)*1024*1024, ACCOUNT_MAX=accountLimitBytes(env,document);
 const token=env.UPSTASH_REDIS_REST_TOKEN?.trim()||'';
 let endpoint:URL|null=null;
 try{const u=new URL(env.UPSTASH_REDIS_REST_URL||'');if(u.protocol==='https:'&&/^[a-z0-9-]+\.upstash\.io$/i.test(u.hostname)&&!u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash)endpoint=u;}catch{}
 const key=recoveryKey&&recoveryKey.length>=32?Buffer.from(hkdfSync('sha256',recoveryKey,Buffer.alloc(0),document?'hafize-durable-documents-v1':'hafize-durable-media-v1',32)):null;
 const configured=Boolean(endpoint&&token&&token.length<=4096&&key);
 const requested=Boolean(env.UPSTASH_REDIS_REST_URL||env.UPSTASH_REDIS_REST_TOKEN);
 function prefix(owner:string){if(!configured||!key||!owner)return fail('IMAGE_STORAGE_NOT_CONFIGURED');return (document?'hafize:documents:v1:{':'hafize:media:v1:{')+createHmac('sha256',key).update(owner).digest('hex')+'}:';}
 async function cmd(args:(string|number)[]){
  if(!configured||!endpoint)return fail('IMAGE_STORAGE_NOT_CONFIGURED');
  try{
   const r=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(20000)});
   const {data:d,pressure}=await readUpstashReply(r);
   if(pressure==='quota')return fail('IMAGE_STORAGE_QUOTA',507);
   if(pressure==='auth')return fail('IMAGE_STORAGE_AUTH',503);
   if(pressure==='rate_limit')return fail('IMAGE_STORAGE_RATE_LIMIT',429);
   if(!r.ok||!d||d.error||!Object.hasOwn(d,'result'))return fail('IMAGE_STORAGE_UNAVAILABLE');
   return d.result as unknown;
  }catch(error){
   const code=(error as {code?:unknown})?.code;
   if(typeof code==='string'&&/^IMAGE_STORAGE_(?:QUOTA|AUTH|RATE_LIMIT|UNAVAILABLE|NOT_CONFIGURED)$/.test(code))throw error;
   return fail('IMAGE_STORAGE_UNAVAILABLE');
  }
 }
 function seal(name:string,bytes:Buffer){if(!key)return fail('IMAGE_STORAGE_NOT_CONFIGURED');const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(name));const body=Buffer.concat([c.update(bytes),c.final()]);return [iv.toString('base64url'),c.getAuthTag().toString('base64url'),body.toString('base64url')].join('.');}
 function open(name:string,raw:unknown){try{if(!key||typeof raw!=='string'||raw.length>5*1024*1024)throw Error();const [iv,tag,body,...rest]=raw.split('.');if(!iv||!tag||!body||rest.length)throw Error();const d=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));d.setAAD(Buffer.from(name));d.setAuthTag(Buffer.from(tag,'base64url'));return Buffer.concat([d.update(Buffer.from(body,'base64url')),d.final()]);}catch{return fail('IMAGE_STORAGE_CORRUPT');}}
 const metaName=(p:string,id:string)=>p+id+':meta';
 const parts=(p:string,id:string,n:number)=>Array.from({length:n},(_,i)=>p+id+':part:'+i);
 function decode(p:string,id:string,raw:unknown):Meta{
  try{const m=JSON.parse(open(metaName(p,id),raw).toString('utf8')) as Meta;if(m.id!==id||!MIME.test(m.mime)||!Number.isInteger(m.size)||m.size<1||m.size>MAX||m.parts!==Math.ceil(m.size/CHUNK)||typeof m.model!=='string'||typeof m.prompt!=='string'||!Number.isFinite(m.createdAt))throw Error();return m;}catch{return fail('IMAGE_STORAGE_CORRUPT');}
 }
 async function save(input:Input){
  if(!MIME.test(input.mime)||input.bytes.length<1||input.bytes.length>MAX)return fail('IMAGE_TOO_LARGE',413);
  const p=prefix(input.ownerId),id=(document?'doc_':'img_')+randomBytes(10).toString('hex'),m:Meta={id,mime:input.mime,model:input.model.slice(0,120),prompt:(input.prompt||'').slice(0,2000),createdAt:Date.now(),size:input.bytes.length,parts:Math.ceil(input.bytes.length/CHUNK)};
  const names=parts(p,id,m.parts),mn=metaName(p,id);
  // Each request is below Upstash's 10 MB REST limit even with base64.
  for(let i=0;i<names.length;i++){const name=names[i]!;const result=await cmd(['SET',name,seal(name,input.bytes.subarray(i*CHUNK,(i+1)*CHUNK)),'EX',3600,'NX']);if(result!=='OK')return fail('IMAGE_STORAGE_UNAVAILABLE');}
  const result=await cmd(['EVAL',COMMIT,3+names.length,mn,p+'index',p+'bytes',...names,seal(mn,Buffer.from(JSON.stringify(m))),m.createdAt,id,m.size,ACCOUNT_MAX,document?200:0]);
  if(result===-2)return fail('IMAGE_STORAGE_CAPACITY',507);
  if(result!==1)return fail('IMAGE_STORAGE_UNAVAILABLE');
  return {id,url:(document?'/api/documents/':'/api/images/')+id,mime:m.mime};
 }
 async function read(id:string,owner:string){
  if(!ID.test(id))return null;
  const p=prefix(owner),raw=await cmd(['GET',metaName(p,id)]);if(raw===null)return null;
  const m=decode(p,id,raw),names=parts(p,id,m.parts);
  const chunks:Buffer[]=[];
  for(let i=0;i<names.length;i+=2)chunks.push(...await Promise.all(names.slice(i,i+2).map(async n=>open(n,await cmd(['GET',n])))));
  const bytes=Buffer.concat(chunks);if(bytes.length!==m.size)return fail('IMAGE_STORAGE_CORRUPT');
  return {bytes,mime:m.mime,prompt:m.prompt,model:m.model};
 }
 async function list(owner:string,limit=50){
  const p=prefix(owner),ids=await cmd(['ZREVRANGE',p+'index',0,Math.min(200,Math.max(1,limit))-1]);
  if(!Array.isArray(ids)||!ids.every(id=>typeof id==='string'&&ID.test(id)))return fail('IMAGE_STORAGE_CORRUPT');
  if(!ids.length)return [];
  const records=await cmd(['MGET',...ids.map(id=>metaName(p,id))]);if(!Array.isArray(records)||records.length!==ids.length)return fail('IMAGE_STORAGE_CORRUPT');
  return records.flatMap((raw,i)=>{if(raw===null)return [];const m=decode(p,ids[i]!,raw);return [{id:m.id,model:m.model,prompt:m.prompt,mime:m.mime,createdAt:m.createdAt,size:m.size}];});
 }
 async function remove(id:string,owner:string){
  if(!ID.test(id))return false;
  const p=prefix(owner),mn=metaName(p,id),raw=await cmd(['GET',mn]);if(raw===null)return false;
  const m=decode(p,id,raw),names=parts(p,id,m.parts);
  return await cmd(['EVAL',REMOVE,3+names.length,mn,p+'index',p+'bytes',...names,String(raw),id,m.size])===1;
 }
 return Object.freeze({configured,requested,save,read,list,remove});
}


/**
 * Two-account layout: new media/documents go to Redis #2, while reads and deletes
 * retain access to records written to Redis #1 before the split. Redis databases
 * are independent stores; no round-robin writes or implicit replication occurs.
 */
export function createDurableImageStore({
 env,recoveryKey,fetchImpl=globalThis.fetch,secondaryFetchImpl=fetchImpl,kind='image'
}:{env:Record<string,string|undefined>;recoveryKey?:Buffer;fetchImpl?:typeof fetch;secondaryFetchImpl?:typeof fetch;kind?:'image'|'document'}){
 const primary=createSingleDurableImageStore({env,recoveryKey,fetchImpl,kind});
 const secondaryUrl=env.UPSTASH_REDIS_REST_URL_2?.trim()||'';
 const secondaryToken=env.UPSTASH_REDIS_REST_TOKEN_2?.trim()||'';
 const secondaryRequested=Boolean(secondaryUrl||secondaryToken);
 if(!secondaryRequested)return primary;
 const secondaryEnv={...env,UPSTASH_REDIS_REST_URL:secondaryUrl,UPSTASH_REDIS_REST_TOKEN:secondaryToken};
 const secondary=createSingleDurableImageStore({env:secondaryEnv,recoveryKey,fetchImpl:secondaryFetchImpl,kind});
 const stores=[secondary,primary].filter(store=>store.configured);
 return Object.freeze({
  configured:primary.configured||secondary.configured,
  requested:primary.requested||secondary.requested||secondaryRequested,
  // Do not fall back to the primary on a configured-but-unavailable secondary:
  // that would keep consuming the exhausted primary account invisibly.
  save(input:Input){return secondaryRequested?secondary.save(input):primary.save(input);},
  async read(id:string,owner:string){
   let firstError:unknown;
   for(const store of stores){
    try{const value=await store.read(id,owner);if(value)return value;}
    catch(error){firstError??=error;}
   }
   if(firstError)throw firstError;
   return null;
  },
  async list(owner:string,limit=50){
   const outcomes=await Promise.allSettled(stores.map(store=>store.list(owner,limit)));
   const available=outcomes.filter((row):row is PromiseFulfilledResult<Awaited<ReturnType<typeof primary.list>>>=>row.status==='fulfilled');
   if(!available.length){
    const failed=outcomes.find((row):row is PromiseRejectedResult=>row.status==='rejected');
    if(failed)throw failed.reason;
    return primary.list(owner,limit);
   }
   // If one provider is unavailable, return the reachable partition; reads by ID
   // still try both providers and therefore do not lose legacy addressability.
   const byId=new Map<string,Awaited<ReturnType<typeof primary.list>>[number]>();
   for(const outcome of available)for(const row of outcome.value){
    const old=byId.get(row.id);
    if(!old||row.createdAt>old.createdAt)byId.set(row.id,row);
   }
   return [...byId.values()].sort((a,b)=>b.createdAt-a.createdAt).slice(0,Math.min(200,Math.max(1,limit)));
  },
  async remove(id:string,owner:string){
   const outcomes=await Promise.allSettled(stores.map(store=>store.remove(id,owner)));
   if(outcomes.some(row=>row.status==='fulfilled'&&row.value))return true;
   const failed=outcomes.find((row):row is PromiseRejectedResult=>row.status==='rejected');
   if(failed)throw failed.reason;
   return false;
  }
 });
}
