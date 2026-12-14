import {readUpstashReply} from './upstash-rest-guard.ts';
import {createHmac,randomBytes,hkdfSync} from 'node:crypto';
export const AVATAR_IDS=['butterfly','vulture','tiger','frog','turtle','british_cat','doberman','owl','fox'] as const;
export type AvatarPreferences={avatar:typeof AVATAR_IDS[number];rotation:'fixed'|'daily'|'session';intensity:'low'|'normal'|'high'|'still';hero:boolean;framing?:'full'|'close';quality?:'low'|'normal'|'high'|'ultra';scene?:'clean'|'premium'|'cinematic';appearance?:'photo'|'footage'|'3d'|'luminous'|'realistic'|'classic'};
const fail=(code:string,status=503):never=>{throw Object.assign(new Error(code),{code,status});};
const isObject=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validateAvatarPreferences(v:unknown):AvatarPreferences{
 if(!isObject(v)||Object.keys(v).some(k=>!['avatar','rotation','intensity','hero','framing','quality','scene','appearance'].includes(k))||!AVATAR_IDS.includes(v.avatar as AvatarPreferences['avatar'])||typeof v.rotation!=='string'||!['fixed','daily','session'].includes(v.rotation)||typeof v.intensity!=='string'||!['low','normal','high','still'].includes(v.intensity)||typeof v.hero!=='boolean')return fail('AVATAR_PREFERENCES_INVALID',400);
 if((v.framing!==undefined&&(typeof v.framing!=='string'||!['full','close'].includes(v.framing)))||(v.quality!==undefined&&(typeof v.quality!=='string'||!['low','normal','high','ultra'].includes(v.quality)))||(v.scene!==undefined&&(typeof v.scene!=='string'||!['clean','premium','cinematic'].includes(v.scene))))return fail('AVATAR_PREFERENCES_INVALID',400);
 if(v.appearance!==undefined&&(typeof v.appearance!=='string'||!['photo','footage','3d','luminous','realistic','classic'].includes(v.appearance)))return fail('AVATAR_PREFERENCES_INVALID',400);
 return {avatar:v.avatar,rotation:v.rotation,intensity:v.intensity,hero:v.hero,...(v.framing!==undefined?{framing:v.framing}:{}),...(v.quality!==undefined?{quality:v.quality}:{}),...(v.scene!==undefined?{scene:v.scene}:{}),...(v.appearance!==undefined?{appearance:'realistic'}:{})} as AvatarPreferences;
}
const CAS="local old=redis.call('GET',KEYS[1]); if (not old and ARGV[1]~='') or (old and old~=ARGV[1]) then return 0 end; redis.call('SET',KEYS[1],ARGV[2]); return 1";
// The settings page re-reads preferences every 45 s per open tab. One server instance owns every
// write, so a short confirmed-read cache (updated on each successful write) saves Upstash commands
// without showing stale data; another device's change appears within READ_CACHE_MS at most.
const READ_CACHE_MS=5*60_000,READ_CACHE_MAX=500;
export function createAvatarPreferencesStore({env,recoveryKey,fetchImpl=globalThis.fetch,now=Date.now}:{env:Record<string,string|undefined>;recoveryKey?:Buffer;fetchImpl?:typeof fetch;now?:()=>number}){
 let endpoint:URL|null=null;try{const u=new URL(env.UPSTASH_REDIS_REST_URL||'');if(u.protocol==='https:'&&/^[a-z0-9-]+\.upstash\.io$/i.test(u.hostname)&&!u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash)endpoint=u;}catch{}
 const token=env.UPSTASH_REDIS_REST_TOKEN?.trim()||'';
 const key=recoveryKey&&recoveryKey.length>=32?Buffer.from(hkdfSync('sha256',recoveryKey,Buffer.alloc(0),'hafize-avatar-preferences-v1',32)):null;
 const configured=Boolean(endpoint&&token&&token.length<=4096&&key);
 function scope(owner:string){if(!configured||!key||!owner)return fail('AVATAR_SYNC_NOT_CONFIGURED');return createHmac('sha256',key).update(owner).digest('hex');}
 const redisKey=(owner:string)=>'hafize:avatar:v1:'+scope(owner);
 async function cmd(args:(string|number)[]){
  if(!configured||!endpoint)return fail('AVATAR_SYNC_NOT_CONFIGURED');
  try{const r=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(6000)});
   const {data:body}=await readUpstashReply(r);if(!r.ok)return fail('AVATAR_SYNC_UNAVAILABLE');if(!isObject(body)||body.error||!Object.hasOwn(body,'result'))return fail('AVATAR_SYNC_UNAVAILABLE');return body.result;
  }catch{return fail('AVATAR_SYNC_UNAVAILABLE');}
 }
 function decode(raw:unknown){
  if(raw===null)return {revision:null,preferences:null};
  try{if(typeof raw!=='string'||raw.length>512)throw Error();const value=JSON.parse(raw);if(!isObject(value)||typeof value.revision!=='string'||!/^[a-f0-9]{32}$/.test(value.revision))throw Error();return {revision:value.revision,preferences:validateAvatarPreferences(value.preferences)};}catch{return fail('AVATAR_SYNC_CORRUPT');}
 }
 const readCache=new Map<string,{at:number;value:ReturnType<typeof decode>}>();
 function remember(owner:string,value:ReturnType<typeof decode>){readCache.delete(owner);if(readCache.size>=READ_CACHE_MAX)readCache.delete(readCache.keys().next().value!);readCache.set(owner,{at:now(),value});}
 async function read(owner:string){
  const id=scope(owner),hit=readCache.get(owner),age=hit?now()-hit.at:Infinity;
  if(hit&&age>=0&&age<READ_CACHE_MS)return {scope:id,...hit.value};
  const value=decode(await cmd(['GET',redisKey(owner)]));remember(owner,value);return {scope:id,...value};
 }
 async function write(owner:string,input:unknown){
  if(!isObject(input)||input.scope!==scope(owner)||!(input.base===null||typeof input.base==='string'&&/^[a-f0-9]{32}$/.test(input.base)))return fail('AVATAR_SCOPE_OR_REVISION_INVALID',409);
  const preferences=validateAvatarPreferences(input.preferences),k=redisKey(owner),raw=await cmd(['GET',k]),previous=decode(raw);
  if(previous.revision!==input.base){remember(owner,previous);return {ok:false};}
  const revision=randomBytes(16).toString('hex'),next=JSON.stringify({revision,preferences});
  const result=await cmd(['EVAL',CAS,1,k,raw===null?'':String(raw),next]);
  if(result!==1){readCache.delete(owner);return {ok:false};}
  remember(owner,{revision,preferences});
  return {ok:true,scope:scope(owner),revision,preferences};
 }
 return Object.freeze({configured,read,write});
}
