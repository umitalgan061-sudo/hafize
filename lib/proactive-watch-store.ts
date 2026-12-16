import {createCipheriv,createDecipheriv,hkdfSync,randomBytes,randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {readUpstashReply} from './upstash-rest-guard.ts';
import {normalizeWatch,watchName,WATCH_DAYS,WATCH_INTERVAL_MS,MAX_ACTIVE_WATCHES,checkPublicWatch,type WatchSpec,type WatchEvidence} from './proactive-watch.ts';
import type {TaskResult} from './task-results.ts';
import {normalizePushEndpoint,createWatchPushSender,type WatchPushSender} from './watch-web-push.ts';

type Status='active'|'matched'|'expired';
type Row=WatchSpec&{id:string;ownerId:string;name:string;status:Status;createdAt:number;expiresAt:number;nextCheckAt:number;lastCheckedAt:number|null;checks:number;lease:string|null;leaseUntil:number;lastError:string|null;evidence:WatchEvidence|null;readAt:number|null;watchHidden:boolean;resultHidden:boolean;paused?:boolean};
type PushDevice={ownerId:string;endpoint:string;createdAt:number;expiresAt:number;attempted:string[]};
type Snapshot={version:1;rows:Row[];pushDevices?:PushDevice[]};
const PUSH_MAX=50,PUSH_OWNER_MAX=3,PUSH_AGE=30*86400000,PUSH_RESULT_AGE=24*3600000;
export type WatchVersion={rev:string|null;body:string|null};
export type WatchAdapter={read:()=>Promise<WatchVersion>;cas:(expected:string|null,rev:string,body:string)=>Promise<boolean>};
const LIMIT=150,OWNER_LIMIT=30,MAX_BYTES=768*1024,LEASE_MS=120000,RETENTION_MS=30*86400000;
const REV=/^[a-f0-9]{32}$/u;
// The notification bell asks for results once a minute, even in a hidden tab. Results change only
// through this store's own mutations, which refresh the cache, so a read can stay five minutes old
// before Upstash is asked again (audit finding 19).
export const RESULTS_CACHE_MS=5*60_000;
const ID=/^watch_[a-f0-9-]{36}$/u;
const empty=():Snapshot=>({version:1,rows:[]});
const fail=(code:string):never=>{throw new Error(code);};
const iso=(n:number|null)=>n===null?null:new Date(n).toISOString();
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const validDate=(v:unknown):v is number=>finite(v)&&v<=8.64e15;
function validateSnapshot(raw:unknown):Snapshot{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('WATCH_STORE_CORRUPT');
  const data=raw as Snapshot;
  if(data.version!==1||!Array.isArray(data.rows)||data.rows.length>LIMIT)return fail('WATCH_STORE_CORRUPT');
  const ids=new Set<string>();
  for(const r of data.rows){
    if(!r||!ID.test(r.id)||ids.has(r.id)||typeof r.ownerId!=='string'||!r.ownerId||r.ownerId.length>200||!['active','matched','expired'].includes(r.status))return fail('WATCH_STORE_CORRUPT');
    ids.add(r.id);
    const spec=normalizeWatch({condition:r.condition,urls:r.urls});
    if(watchName(spec)!==r.name||!validDate(r.createdAt)||!validDate(r.expiresAt)||!validDate(r.nextCheckAt)||!validDate(r.leaseUntil)||!finite(r.checks)||!(r.lastCheckedAt===null||validDate(r.lastCheckedAt))||!(r.readAt===null||validDate(r.readAt))||!(r.lease===null||typeof r.lease==='string')||!(r.lastError===null||typeof r.lastError==='string')||typeof r.watchHidden!=='boolean'||typeof r.resultHidden!=='boolean')return fail('WATCH_STORE_CORRUPT');
    if(r.paused!==undefined&&typeof r.paused!=='boolean')return fail('WATCH_STORE_CORRUPT');
    if(r.status==='matched'&&(!r.evidence||typeof r.evidence.url!=='string'||typeof r.evidence.quote!=='string'||typeof r.evidence.observedAt!=='string'||!Number.isFinite(Date.parse(r.evidence.observedAt))))return fail('WATCH_STORE_CORRUPT');
  }
  if(data.pushDevices!==undefined){
    if(!Array.isArray(data.pushDevices)||data.pushDevices.length>PUSH_MAX)return fail('WATCH_STORE_CORRUPT');
    const endpoints=new Set<string>();
    for(const d of data.pushDevices){if(!d||typeof d.ownerId!=='string'||!d.ownerId||d.ownerId.length>200||normalizePushEndpoint(d.endpoint)!==d.endpoint||endpoints.has(d.endpoint)||!validDate(d.createdAt)||!validDate(d.expiresAt)||!Array.isArray(d.attempted)||d.attempted.length>OWNER_LIMIT||d.attempted.some(id=>typeof id!=='string'||!ID.test(id)))return fail('WATCH_STORE_CORRUPT');endpoints.add(d.endpoint);}
  }
  return data;
}
export function createLocalWatchAdapter(db:DatabaseSync):WatchAdapter{
  db.exec('CREATE TABLE IF NOT EXISTS proactive_watch_state (id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL, body TEXT NOT NULL)');
  return {
    async read(){const row=db.prepare('SELECT revision,body FROM proactive_watch_state WHERE id=1').get() as {revision:string;body:string}|undefined;return row?{rev:row.revision,body:row.body}:{rev:null,body:null};},
    async cas(expected,rev,body){
      db.exec('BEGIN IMMEDIATE');
      try{
        const row=db.prepare('SELECT revision FROM proactive_watch_state WHERE id=1').get() as {revision:string}|undefined;
        if((row?.revision??null)!==expected){db.exec('ROLLBACK');return false;}
        db.prepare('INSERT INTO proactive_watch_state(id,revision,body) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,body=excluded.body').run(rev,body);
        db.exec('COMMIT');return true;
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
  };
}
const CAS="local old=redis.call('HGET',KEYS[1],'revision'); if old==ARGV[2] then return 1 end; if (not old and ARGV[1]~='') or (old and old~=ARGV[1]) then return 0 end; redis.call('HSET',KEYS[1],'revision',ARGV[2],'body',ARGV[3]); return 1";
export function createCloudWatchAdapter({env,recoveryKey,fetchImpl=globalThis.fetch}:{env:Record<string,string|undefined>;recoveryKey:Buffer;fetchImpl?:typeof fetch}):WatchAdapter{
  let endpoint:URL;
  try{endpoint=new URL(env.UPSTASH_REDIS_REST_URL||'');if(endpoint.protocol!=='https:'||!/^[a-z0-9-]+\.upstash\.io$/i.test(endpoint.hostname)||endpoint.port||endpoint.pathname!=='/'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw Error();}catch{return fail('WATCH_CLOUD_NOT_CONFIGURED');}
  const token=env.UPSTASH_REDIS_REST_TOKEN?.trim()||'';
  if(!token||token.length>4096||recoveryKey.length<32)return fail('WATCH_CLOUD_NOT_CONFIGURED');
  const scope=Buffer.from(hkdfSync('sha256',recoveryKey,Buffer.alloc(0),'hafize-proactive-watch-namespace-v1',16)).toString('hex');
  const redisKey='hafize:proactive-watches:v1:{'+scope+'}';
  async function cmd(args:(string|number)[]):Promise<unknown>{
    const response=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
    const {data,pressure}=await readUpstashReply(response);
    if(pressure)return fail('WATCH_CLOUD_PRESSURE');
    if(!response.ok||!data||typeof data!=='object'||data.error||!Object.hasOwn(data,'result'))return fail('WATCH_CLOUD_UNAVAILABLE');
    return data.result;
  }
  return {
    async read(){const raw=await cmd(['HMGET',redisKey,'revision','body']);if(!Array.isArray(raw)||raw.length!==2)return fail('WATCH_STORE_CORRUPT');if(raw[0]===null&&raw[1]===null)return{rev:null,body:null};if(typeof raw[0]!=='string'||typeof raw[1]!=='string')return fail('WATCH_STORE_CORRUPT');return{rev:raw[0],body:raw[1]};},
    async cas(expected,rev,body){
      const args=['EVAL',CAS,1,redisKey,expected||'',rev,body];
      let result:unknown;
      // Retry the exact same revision only, not the mutation, after ambiguous delivery.
      try{result=await cmd(args);}catch(error){if(error instanceof Error&&error.message==='WATCH_CLOUD_PRESSURE')throw error;try{result=await cmd(args);}catch{return fail('WATCH_CLOUD_WRITE_UNCERTAIN');}if(result!==1)return fail('WATCH_CLOUD_WRITE_UNCERTAIN');}
      if(result!==0&&result!==1)return fail('WATCH_CLOUD_WRITE_UNCERTAIN');
      return result===1;
    }
  };
}
export function createWatchRepository({adapter,key,now=Date.now,newId=()=>randomUUID()}:{adapter:WatchAdapter;key:Buffer;now?:()=>number;newId?:()=>string}){
  const encKey=Buffer.from(hkdfSync('sha256',key,Buffer.alloc(0),'hafize-proactive-watch-state-v1',32));
  let initialized=false,queue:Promise<unknown>=Promise.resolve();
  let cached:{rev:string|null;data:Snapshot;at:number}|null=null;
  const seal=(data:Snapshot,rev:string)=>{
    const plain=Buffer.from(JSON.stringify(data));if(plain.length>MAX_BYTES)return fail('WATCH_CAPACITY');
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encKey,iv);cipher.setAAD(Buffer.from('watch:'+rev));
    const bytes=Buffer.concat([cipher.update(plain),cipher.final()]);
    return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),bytes.toString('base64url')].join('.');
  };
  const unseal=(body:string,rev:string)=>{
    try{
      if(!REV.test(rev)||body.length>MAX_BYTES*1.4+100)throw Error();
      const [v,i,t,b,...extra]=body.split('.');if(v!=='v1'||!i||!t||!b||extra.length)throw Error();
      const iv=Buffer.from(i,'base64url'),tag=Buffer.from(t,'base64url');if(iv.length!==12||tag.length!==16)throw Error();
      const decipher=createDecipheriv('aes-256-gcm',encKey,iv);decipher.setAAD(Buffer.from('watch:'+rev));decipher.setAuthTag(tag);
      const bytes=Buffer.concat([decipher.update(Buffer.from(b,'base64url')),decipher.final()]);if(bytes.length>MAX_BYTES)throw Error();
      return validateSnapshot(JSON.parse(bytes.toString('utf8')));
    }catch{return fail('WATCH_STORE_CORRUPT');}
  };
  async function load(fresh=false,maxAge=30000){
    // Cache only confirmed reads, not writes or availability claims. Every mutation reads a fresh revision.
    if(!fresh&&cached&&now()-cached.at<maxAge)return cached;
    const current=await adapter.read();
    if(current.rev===null&&current.body===null){if(initialized)return fail('WATCH_STORE_MISSING');cached={rev:null,data:empty(),at:now()};return cached;}
    if(typeof current.rev!=='string'||typeof current.body!=='string')return fail('WATCH_STORE_CORRUPT');
    initialized=true;cached={rev:current.rev,data:unseal(current.body,current.rev),at:now()};return cached;
  }
  function mutate<T>(fn:(data:Snapshot)=>{value:T;changed:boolean}):Promise<T>{
    const job=queue.then(async()=>{
      for(let attempt=0;attempt<5;attempt++){
        const current=await load(true);const data=structuredClone(current.data);const {value,changed}=fn(data);
        if(!changed)return value;
        validateSnapshot(data);const rev=randomBytes(16).toString('hex');
        if(await adapter.cas(current.rev,rev,seal(data,rev))){initialized=true;cached={rev,data,at:now()};return value;}
      }
      return fail('WATCH_STORE_CONFLICT');
    });queue=job.catch(()=>undefined);return job;
  }
  function cleanup(data:Snapshot,at:number){
    const before=data.rows.length;let changed=false;
    data.rows=data.rows.filter(r=>!(r.watchHidden&&(r.status!=='matched'||r.resultHidden))&&!(r.status!=='active'&&r.createdAt+RETENTION_MS<at));
    for(const row of data.rows){if(row.status==='active'&&row.expiresAt<=at){row.status='expired';row.lease=null;row.leaseUntil=0;changed=true;}}
    if(data.pushDevices){const previous=data.pushDevices.length;const live=new Set(data.rows.map(r=>r.id));data.pushDevices=data.pushDevices.filter(d=>d.expiresAt>at);if(data.pushDevices.length!==previous)changed=true;for(const d of data.pushDevices){const n=d.attempted.length;d.attempted=d.attempted.filter(id=>live.has(id));if(d.attempted.length!==n)changed=true;}}
    return changed||data.rows.length!==before;
  }
  const project=(r:Row)=>({id:r.id,condition:r.condition,urls:[...r.urls],enabled:r.status==='active'&&r.expiresAt>now()&&!r.watchHidden&&!r.paused,status:r.status==='active'&&r.expiresAt<=now()?'expired':r.status==='active'&&r.paused?'paused':r.status,createdAt:iso(r.createdAt),expiresAt:iso(r.expiresAt),lastCheckedAt:iso(r.lastCheckedAt),nextCheckAt:iso(r.nextCheckAt),checks:r.checks,lastError:r.lastError});
  const resultId=(r:Row)=>'res_'+r.id;
  function result(r:Row):TaskResult|null{
    if(r.status!=='matched'||!r.evidence||r.resultHidden)return null;
    return {id:resultId(r),task:r.condition,ok:true,error:'',content:'Takip koşulu için olumlu kaynak kanıtı bulundu. Kaynağı açarak doğrulayabilirsin.\n\nKaynak: '+r.evidence.url+'\nGözlem: '+r.evidence.observedAt+'\nAlıntı: '+r.evidence.quote,createdAt:r.evidence.observedAt,readAt:iso(r.readAt)};
  }
  const owner=(ownerId:string)=>{if(typeof ownerId!=='string'||!ownerId||ownerId.length>200)return fail('WATCH_OWNER_REQUIRED');return ownerId;};
  async function create(ownerId:string,input:unknown){
    owner(ownerId);const spec=normalizeWatch(input);const name=watchName(spec);
    return mutate(data=>{
      const at=now(),changed=cleanup(data,at);
      const existing=data.rows.find(r=>r.ownerId===ownerId&&r.name===name&&!r.watchHidden&&r.status==='active');
      if(existing)return{value:project(existing),changed};
      if(data.rows.filter(r=>r.ownerId===ownerId&&r.status==='active'&&!r.watchHidden).length>=MAX_ACTIVE_WATCHES||data.rows.filter(r=>r.ownerId===ownerId).length>=OWNER_LIMIT||data.rows.length>=LIMIT)return fail('WATCH_LIMIT_REACHED');
      const row:Row={...spec,id:'watch_'+newId(),ownerId,name,status:'active',createdAt:at,expiresAt:at+WATCH_DAYS*86400000,nextCheckAt:at,lastCheckedAt:null,checks:0,lease:null,leaseUntil:0,lastError:null,evidence:null,readAt:null,watchHidden:false,resultHidden:false};
      data.rows.push(row);return{value:project(row),changed:true};
    });
  }
  async function list(ownerId:string){owner(ownerId);return(await load()).data.rows.filter(r=>r.ownerId===ownerId&&!r.watchHidden).map(project);}
  async function remove(ownerId:string,id:string){owner(ownerId);return mutate(data=>{
    const row=data.rows.find(r=>r.ownerId===ownerId&&r.id===id&&!r.watchHidden);
    if(!row)return{value:false,changed:false};
    row.watchHidden=true;row.lease=null;row.leaseUntil=0;if(row.status==='active')row.status='expired';cleanup(data,now());return{value:true,changed:true};
  });}
  /**
   * Pause, resume or edit an active watch. Editing replaces the condition and sources and starts its
   * check history over, since earlier checks were about the old condition; the 7-day end date stays,
   * so an edit never extends background reads. A paused watch is not checked and still ends on time.
   */
  async function update(ownerId:string,id:string,input:unknown){owner(ownerId);
    if(!input||typeof input!=='object'||Array.isArray(input))return fail('INVALID_WATCH');
    const body=input as Record<string,unknown>,keys=Object.keys(body);
    const pausing=keys.length===1&&keys[0]==='paused'&&typeof body.paused==='boolean';
    const spec=pausing?null:normalizeWatch(body);
    return mutate(data=>{
      const at=now(),changed=cleanup(data,at);
      const row=data.rows.find(r=>r.ownerId===ownerId&&r.id===id&&!r.watchHidden);
      if(!row)return{value:null,changed};
      if(row.status!=='active')return fail('WATCH_NOT_ACTIVE');
      row.lease=null;row.leaseUntil=0;
      if(pausing){row.paused=body.paused===true;if(!row.paused)row.nextCheckAt=at;return{value:project(row),changed:true};}
      const name=watchName(spec!);
      if(name!==row.name&&data.rows.some(r=>r!==row&&r.ownerId===ownerId&&r.name===name&&!r.watchHidden&&r.status==='active'))return fail('WATCH_DUPLICATE');
      row.condition=spec!.condition;row.urls=spec!.urls;row.name=name;row.checks=0;row.lastCheckedAt=null;row.lastError=null;row.nextCheckAt=at;
      return{value:project(row),changed:true};
    });
  }
  async function claimDue(){return mutate(data=>{
    const at=now(),changed=cleanup(data,at);
    const row=data.rows.filter(r=>r.status==='active'&&!r.watchHidden&&!r.paused&&r.nextCheckAt<=at&&r.leaseUntil<=at).sort((a,b)=>a.nextCheckAt-b.nextCheckAt)[0];
    if(!row)return{value:null,changed};
    row.lease=newId();row.leaseUntil=at+LEASE_MS;return{value:{id:row.id,lease:row.lease,spec:{condition:row.condition,urls:[...row.urls]}},changed:true};
  });}
  async function finish(id:string,lease:string,evidence:WatchEvidence|null,error:string|null=null){return mutate(data=>{
    const row=data.rows.find(r=>r.id===id&&r.status==='active'&&!r.watchHidden&&r.lease===lease&&r.leaseUntil>now());
    if(!row)return{value:false,changed:false};
    const at=now();row.lease=null;row.leaseUntil=0;row.lastCheckedAt=at;row.checks++;row.lastError=error&&['WATCH_SOURCE_UNAVAILABLE','WATCH_EVIDENCE_INVALID','WATCH_VERDICT_INVALID','WATCH_SOURCE_OR_MODEL_UNAVAILABLE','WATCH_INTERRUPTED'].includes(error)?error:error?'WATCH_SOURCE_OR_MODEL_UNAVAILABLE':null;
    if(row.expiresAt<=at)row.status='expired';
    else if(evidence&&!row.lastError){row.status='matched';row.evidence=evidence;row.lastError=null;}
    else row.nextCheckAt=at+WATCH_INTERVAL_MS;
    return{value:true,changed:true};
  });}
  async function results(ownerId:string){owner(ownerId);return(await load(false,RESULTS_CACHE_MS)).data.rows.filter(r=>r.ownerId===ownerId).map(result).filter((r):r is TaskResult=>r!==null);}
  async function markRead(ownerId:string,ids?:readonly string[]){owner(ownerId);return mutate(data=>{
    let count=0;for(const r of data.rows){if(r.ownerId===ownerId&&result(r)&&r.readAt===null&&(!ids||ids.includes(resultId(r)))){r.readAt=now();count++;}}
    return{value:count,changed:count>0};
  });}
  async function removeResults(ownerId:string,ids?:readonly string[]){owner(ownerId);return mutate(data=>{
    let count=0;for(const r of data.rows){if(r.ownerId===ownerId&&result(r)&&(!ids||ids.includes(resultId(r)))){r.resultHidden=true;count++;}}
    cleanup(data,now());return{value:count,changed:count>0};
  });}
  async function enrollPush(ownerId:string,input:unknown){
    owner(ownerId);const endpoint=normalizePushEndpoint(input);
    return mutate(data=>{
      const at=now();cleanup(data,at);const devices=data.pushDevices??(data.pushDevices=[]);
      const existing=devices.find(d=>d.endpoint===endpoint);
      if(existing){if(existing.ownerId!==ownerId)return fail('PUSH_ENDPOINT_OWNED');existing.expiresAt=at+PUSH_AGE;return{value:true,changed:true};}
      if(devices.length>=PUSH_MAX||devices.filter(d=>d.ownerId===ownerId).length>=PUSH_OWNER_MAX)return fail('PUSH_LIMIT');
      devices.push({ownerId,endpoint,createdAt:at,expiresAt:at+PUSH_AGE,attempted:[]});return{value:true,changed:true};
    });
  }
  async function pushStatus(ownerId:string,input:unknown){owner(ownerId);const endpoint=normalizePushEndpoint(input);return Boolean((await load()).data.pushDevices?.some(d=>d.ownerId===ownerId&&d.endpoint===endpoint&&d.expiresAt>now()));}
  async function revokePush(ownerId:string,input:unknown){
    owner(ownerId);const endpoint=normalizePushEndpoint(input);
    return mutate(data=>{const devices=data.pushDevices??[];const kept=devices.filter(d=>d.ownerId!==ownerId||d.endpoint!==endpoint);data.pushDevices=kept;return{value:true,changed:kept.length!==devices.length};});
  }
  async function claimPush(){
    return mutate(data=>{
      const at=now(),changed=cleanup(data,at);
      for(const d of data.pushDevices??[]){
        const row=data.rows.find(r=>r.ownerId===d.ownerId&&r.status==='matched'&&!r.resultHidden&&!r.readAt&&r.evidence&&Date.parse(r.evidence.observedAt)>=d.createdAt&&Date.parse(r.evidence.observedAt)>=at-PUSH_RESULT_AGE&&!d.attempted.includes(r.id));
        if(row){d.attempted.push(row.id);return{value:{endpoint:d.endpoint,ownerId:d.ownerId},changed:true};}
      }
      return{value:null,changed};
    });
  }
  return{create,list,update,remove,claimDue,finish,results,markRead,removeResults,enrollPush,pushStatus,revokePush,claimPush};
}
export type WatchRepository=ReturnType<typeof createWatchRepository>;
export function createWatchRuntime({store,check,push,now=Date.now}:{store:WatchRepository;check:(spec:WatchSpec,signal?:AbortSignal)=>Promise<WatchEvidence|null>;push?:WatchPushSender;now?:()=>number}){
  let running:Promise<void>|null=null,lastTick=-Infinity,stopped=false;
  let activeAbort:AbortController|null=null;
  let pending:{id:string;lease:string;evidence:WatchEvidence|null;error:string|null}|null=null;
  async function settle(){if(!pending)return;const value=pending;await store.finish(value.id,value.lease,value.evidence,value.error);pending=null;}
  function tick(force=false){
    if(stopped)return Promise.resolve();
    if(running)return running;
    if(!force&&now()-lastTick<(pending?30000:5*60000))return Promise.resolve();
    lastTick=now();
    running=(async()=>{
      // Retrying a terminal CAS is safer than re-reading sources or rerunning a model.
      await settle();
      for(let i=0;i<3&&!stopped;i++){
        const claim=await store.claimDue();if(!claim)break;
        let evidence:WatchEvidence|null=null,error:string|null=null;
        activeAbort=new AbortController();if(stopped)activeAbort.abort();
        try{evidence=await check(claim.spec,activeAbort.signal);if(activeAbort.signal.aborted){evidence=null;error='WATCH_INTERRUPTED';}}
        catch(cause){const code=cause instanceof Error?cause.message:'';error=activeAbort.signal.aborted?'WATCH_INTERRUPTED':['WATCH_SOURCE_UNAVAILABLE','WATCH_EVIDENCE_INVALID','WATCH_VERDICT_INVALID'].includes(code)?code:'WATCH_SOURCE_OR_MODEL_UNAVAILABLE';}
        finally{activeAbort=null;}
        pending={id:claim.id,lease:claim.lease,evidence,error};await settle();
      }
      // Reserve before sending. An ambiguous external POST is never blindly replayed.
      if(push&&!stopped)for(let i=0;i<2&&!stopped;i++){
        const delivery=await store.claimPush();if(!delivery||stopped)break;
        activeAbort=new AbortController();
        try{if(await store.pushStatus(delivery.ownerId,delivery.endpoint)&&!stopped){const outcome=await push.send(delivery.endpoint,activeAbort.signal);if(outcome==='gone')await store.revokePush(delivery.ownerId,delivery.endpoint);}}
        finally{activeAbort=null;}
      }
    })().finally(()=>{running=null;});
    return running;
  }
  async function stop(){stopped=true;activeAbort?.abort();await running?.catch(()=>{});}
  return{tick,stop};
}
export function createPlatformWatches({env,db,recoveryKey,localKey,fetchImpl,check}:{env:Record<string,string|undefined>;db:DatabaseSync;recoveryKey?:Buffer;localKey:Buffer;fetchImpl?:typeof fetch;check:(spec:WatchSpec,signal?:AbortSignal)=>Promise<WatchEvidence|null>}){
  try{
    const cloud=Boolean(env.UPSTASH_REDIS_REST_URL||env.UPSTASH_REDIS_REST_TOKEN);
    if((env.NODE_ENV==='production'||cloud)&&(!recoveryKey||!cloud))return null;
    const adapter=cloud?createCloudWatchAdapter({env,recoveryKey:recoveryKey!,fetchImpl}):createLocalWatchAdapter(db);
    const store=createWatchRepository({adapter,key:cloud?recoveryKey!:localKey});
    // Disabled unless explicitly enabled after real device verification. No extra polling when disabled.
    const push=cloud&&recoveryKey&&env.HAFIZE_WEB_PUSH_ENABLED==='true'?createWatchPushSender(recoveryKey):undefined;
    return{store,backend:cloud?'upstash':'sqlite',push,...createWatchRuntime({store,check,push})};
  }catch{return null;}
}
