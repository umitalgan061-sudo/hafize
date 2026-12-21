type Chat={id:string;title:string;messages:unknown[];updatedAt?:string;[key:string]:unknown};
type Entry={id:string;revision:string;deleted:boolean};
type Known={revision:string;fingerprint:string;deleted:boolean};
type Meta={scope:string;known:Record<string,Known>};
type Status='waiting'|'offline'|'syncing'|'synced'|'pending'|'error'|'account';
const HISTORY='hafize.conversations.v1', META='hafize.conversation-sync.v1', DELETES='hafize.conversation-sync.deletes.v1';
const ID=/^[A-Za-z0-9_-]{1,120}$/, REV=/^[a-f0-9]{32}$/, SCOPE=/^[a-f0-9]{64}$/;
const LIMIT=12;
// A CAS conflict can persist while another device is editing. Re-read on a
// bounded cadence rather than spending the shared Redis budget once per second.
const REVISION_RETRY_MS=15_000;
// Local edits, manual sync and reconnect still trigger immediate sync. Only idle checks slow down.
export function conversationPollMs(idleMs:number):number{return idleMs<120_000?60_000:300_000;}
export function syncRetryDelay(reason:string,failures:number):number{
 if(reason==='CONVERSATION_SYNC_QUOTA')return 3600000;
 if(/^(?:ACCOUNT_SESSION_UNAVAILABLE|ACCOUNT_POLICY_UNAVAILABLE|UPSTASH_[A-Z_]+|SYNC_HTTP_429|CONVERSATION_SYNC_RATE_LIMIT)$/.test(reason))return Math.min(3600000,300000*2**Math.min(4,Math.max(0,failures-1)));
 if(reason==='CONVERSATION_SYNC_AUTH')return Math.min(3600000,900000*2**Math.min(2,Math.max(0,failures-1)));
 return reason==='CONVERSATION_SYNC_UNAVAILABLE'||reason==='CONVERSATION_SYNC_NOT_CONFIGURED'?Math.min(900000,60000*2**Math.min(4,Math.max(0,failures-1))):Math.min(120000,3000*2**Math.min(5,Math.max(0,failures)));
}
// Resume after the last attempted record so a busy or repeatedly conflicting
// prefix cannot permanently starve later conversations.
export function rotateSyncIds(ids:readonly string[],after:string|null):string[]{
 const offset=after===null?-1:ids.indexOf(after);
 return offset<0?[...ids]:[...ids.slice(offset+1),...ids.slice(0,offset+1)];
}
function isChat(v:unknown):v is Chat {return !!v&&typeof v==='object'&&typeof (v as Chat).id==='string'&&ID.test((v as Chat).id)&&typeof (v as Chat).title==='string'&&Array.isArray((v as Chat).messages);}
function isEntry(v:unknown):v is Entry {return !!v&&typeof v==='object'&&typeof (v as Entry).id==='string'&&ID.test((v as Entry).id)&&typeof (v as Entry).revision==='string'&&REV.test((v as Entry).revision)&&typeof (v as Entry).deleted==='boolean';}
// JSON object properties with undefined values are omitted by storage and by
// the wire protocol; comparing them as null creates artificial conflicts.
function stable(v:unknown):string{
 if(Array.isArray(v))return '['+v.map(stable).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).filter(k=>(v as Record<string,unknown>)[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stable((v as Record<string,unknown>)[k])).join(',')+'}';
 return JSON.stringify(v)??'null';
}
export async function conversationFingerprint(v:unknown):Promise<string>{
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable(v)));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
export function chooseConversationSync(local:string|null,known:Known|undefined,remote:Entry|undefined,deleteRequested=false):'none'|'push'|'pull'|'delete'|'conflict'|'tombstone'|'missing'{
 if(remote?.deleted)return local!==null||known?.revision!==remote.revision||deleteRequested?'tombstone':'none';
 if(deleteRequested&&local===null)return 'delete';
 if(!remote){if(known&&!known.deleted)return 'missing';return local!==null&&!known?.deleted?'push':'none';}
 if(local===null)return 'pull';
 if(!known||known.deleted)return 'conflict';
 const localChanged=known.fingerprint!==local, remoteChanged=known.revision!==remote.revision;
 return localChanged&&remoteChanged?'conflict':localChanged?'push':remoteChanged?'pull':'none';
}

// Only reconcile a provably identical conversation or append-only extension.
// Ignore timestamp churn, never ignore title/settings/tags, edited messages,
// recovery tokens or branches. Divergent histories remain separate copies.
export function appendOnlyResolution(local:Chat,remote:Chat):'local'|'remote'|'conflict'{
 if(local.id!==remote.id)return 'conflict';
 const {messages:left,updatedAt:_l,...leftMeta}=local;
 const {messages:right,updatedAt:_r,...rightMeta}=remote;
 if(stable(leftMeta)!==stable(rightMeta))return 'conflict';
 const n=Math.min(left.length,right.length);
 for(let i=0;i<n;i++)if(stable(left[i])!==stable(right[i]))return 'conflict';
 // Exact historical checkpoint records are safe to preserve. An unmatched
 // new checkpoint may still be running, so defer that merge conservatively.
 if([...left.slice(n),...right.slice(n)].some(m=>m&&typeof m==='object'&&('agentCheckpoint' in m||'agentRecoveryToken' in m)))return 'conflict';
 return left.length>right.length?'local':'remote';
}
export function conflictConversation(chat:Chat,fingerprint:string):Chat{
 const originalTitle=typeof chat.conflictOriginalTitle==='string'?chat.conflictOriginalTitle:chat.title.replace(/(?:\s*·\s*(?:Çakı(?:şma kopyası)?))+$/u,'');
 const origin=typeof chat.conflictOriginId==='string'&&ID.test(chat.conflictOriginId)?chat.conflictOriginId:chat.id;
 return {...chat,id:'conflict-'+fingerprint.slice(0,40),title:(originalTitle.slice(0,55)+' · Çakışma kopyası').slice(0,80),conflictOriginId:origin,conflictOriginalTitle:originalTitle};
}
/** Preserve exact content and message IDs, ignoring recovery label and update time. */
export async function conflictContentFingerprint(chat:Chat):Promise<string>{
 const {id:_id,updatedAt:_at,title,conflictOriginId:_origin,conflictOriginalTitle,...rest}=chat;
 return conversationFingerprint({...rest,title:typeof conflictOriginalTitle==='string'?conflictOriginalTitle:title.replace(/(?:\s*·\s*(?:Çakı(?:şma kopyası)?))+$/u,'')});
}
/** Source lineage + content is stable even if devices saved at different times. */
export async function stableConflictConversation(chat:Chat):Promise<Chat>{
 const content=await conflictContentFingerprint(chat);
 const origin=typeof chat.conflictOriginId==='string'&&ID.test(chat.conflictOriginId)?chat.conflictOriginId:chat.id;
 return conflictConversation(chat,await conversationFingerprint({origin,content}));
}
function readHistory(storage:Storage):{raw:string|null;rows:Chat[]}{
 const raw=storage.getItem(HISTORY);
 if(raw===null)return {raw,rows:[]};
 const rows:unknown=JSON.parse(raw);
 if(!Array.isArray(rows)||!rows.every(isChat)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('SYNC_LOCAL_INVALID');
 return {raw,rows};
}
function readMeta(storage:Storage):Meta|null{
 const raw=storage.getItem(META);if(raw===null)return null;
 const data=JSON.parse(raw) as Meta;
 if(!data||!SCOPE.test(data.scope)||!data.known||typeof data.known!=='object'||Array.isArray(data.known))throw Error('SYNC_META_INVALID');
 const known=Object.create(null) as Record<string,Known>;
 for(const [id,v] of Object.entries(data.known)){
  if(!ID.test(id)||!v||!REV.test(v.revision)||typeof v.deleted!=='boolean'||typeof v.fingerprint!=='string'||(v.fingerprint!==''&&!SCOPE.test(v.fingerprint)))throw Error('SYNC_META_INVALID');
  known[id]=v;
 }
 return {scope:data.scope,known};
}
function readDeletes(storage:Storage):Set<string>{
 const raw=storage.getItem(DELETES);if(!raw)return new Set();const value:unknown=JSON.parse(raw);
 if(!Array.isArray(value)||!value.every(x=>typeof x==='string'&&ID.test(x)))throw Error('SYNC_DELETE_QUEUE_INVALID');return new Set(value);
}
function removeDelete(storage:Storage,id:string){const queue=readDeletes(storage);queue.delete(id);storage.setItem(DELETES,JSON.stringify([...queue]));}
function code(value:unknown){return value&&typeof value==='object'&&'message' in value?String(value.message):'SYNC_FAILED';}

export function mountConversationSync(options:{isBusy:()=>boolean;onChange:()=>void;onStatus:(status:Status,detail?:string)=>void;storage?:Storage;fetchImpl?:typeof fetch}){
 const storage=options.storage??localStorage,request=options.fetchImpl??fetch.bind(globalThis);
 let running=false,again=false,timer:number|undefined,disposed=false,failures=0,lastActivity=Date.now(),lastRun=0,retryNotBefore=0,lastAttempt:string|null=null;
 const lifetime=new AbortController();
 const blocked=new Map<string,{signature:string;until:number;code:string}>();
 const status=(state:Status,detail?:string)=>{if(!disposed)options.onStatus(state,detail);};
 function schedule(delay=700){if(disposed)return;if(timer!==undefined)clearTimeout(timer);timer=window.setTimeout(()=>{timer=undefined;void run();},Math.max(delay,retryNotBefore-Date.now()));}
 async function json(path:string,init:RequestInit={}){
  const response=await request(path,{...init,credentials:'same-origin',cache:'no-store',signal:AbortSignal.any([lifetime.signal,AbortSignal.timeout(22000)])});
  const data=await response.json().catch(()=>null);
  if(disposed)throw Error('SYNC_DISPOSED');
  if(!response.ok&&response.status!==409)throw Error(String(data?.error||'SYNC_HTTP_'+response.status));
  return {response,data};
 }
 async function tick(){
  // Streaming answers are mutable. Do not upload transient assistant text,
  // elapsed timers or incomplete recovery capsules as a cloud revision.
  if(options.isBusy()){status('pending');schedule(15000);return;}
  if(navigator.onLine===false){status('offline');return;}
  // Do not open a login dialog from a background synchronization request.
  const session=await json('/api/auth/session');
  if(session.data?.required!==true||session.data?.authenticated!==true){status('waiting');return;}
  const {data:index}=await json('/api/conversations');
  if(!index||!SCOPE.test(index.scope)||!Array.isArray(index.entries)||!index.entries.every(isEntry)||new Set(index.entries.map((e:Entry)=>e.id)).size!==index.entries.length)throw Error('SYNC_INDEX_INVALID');
  const scope:string=index.scope;
  let meta=readMeta(storage);
  if(meta&&meta.scope!==scope){status('account');return;}
  if(!meta){meta={scope,known:Object.create(null)};storage.setItem(META,JSON.stringify(meta));}
  const baseline=meta;
  function assertCurrentScope(){
   if(disposed)throw Error('SYNC_DISPOSED');
   if(readMeta(storage)?.scope!==scope)throw Error('CONVERSATION_SYNC_ACCOUNT_CHANGED');
  }
  const remote=new Map<string,Entry>(index.entries.map((e:Entry)=>[e.id,e]));
  const initial=readHistory(storage);
  // An absent cache is a restore, never a request to delete the cloud history.
  const deletes=readDeletes(storage);
  const local=new Map(initial.rows.map(c=>[c.id,c]));
  const ids=new Set([...deletes,...local.keys(),...remote.keys(),...Object.keys(baseline.known)]);
  let processed=0,changed=false,pending=false,missing=false,recordError='',revisionRetryAt=0;
  function deferRevision(until:number){revisionRetryAt=revisionRetryAt===0?until:Math.min(revisionRetryAt,until);}
  const headers={'X-Hafize-Sync-Scope':scope,'X-Hafize-CSRF':String(session.data.csrf||''),'Content-Type':'application/json',Accept:'application/json'};
  function remember(entry:Entry,fingerprint:string){
   assertCurrentScope();
   baseline.known[entry.id]={revision:entry.revision,deleted:entry.deleted,fingerprint};
   storage.setItem(META,JSON.stringify(baseline));
  }
  async function getRow(entry:Entry){
   const {response,data}=await json('/api/conversations/'+encodeURIComponent(entry.id),{headers});
   if(!response.ok||!isEntry(data)||data.id!==entry.id||(!data.deleted&&(!isChat(data.conversation)||data.conversation.id!==entry.id)))throw Error('SYNC_ROW_INVALID');
   return data as Entry&{conversation:Chat|null};
  }
  async function put(id:string,base:string|null,conversation:Chat|null){
   assertCurrentScope();
   const {response,data}=await json('/api/conversations/'+encodeURIComponent(id),{method:'PUT',headers,body:JSON.stringify({scope,base,deleted:conversation===null,conversation})});
   if(response.status===409){if(data?.error==='CONVERSATION_SYNC_ACCOUNT_CHANGED')throw Error(data.error);throw Error('SYNC_REVISION_CONFLICT');}
   if(!response.ok||data?.ok!==true||!isEntry(data.entry)||data.entry.id!==id)throw Error('SYNC_WRITE_INVALID');
   return data.entry as Entry;
  }
  // Pull only if the exact local snapshot is still current. No asynchronous
  // overwrite of newer messages or an active answer.
  async function apply(id:string,expected:string|null,next:Chat|null,copy?:Chat){
   assertCurrentScope();
   if(options.isBusy()){pending=true;return false;}
   const current=readHistory(storage),item=current.rows.find(c=>c.id===id);
   const actual=item?await conversationFingerprint(item):null;
   assertCurrentScope();
   if(actual!==expected||options.isBusy()||storage.getItem(HISTORY)!==current.raw){pending=true;return false;}
   const rows=current.rows.filter(c=>c.id!==id);
   if(next)rows.push(next);
   if(copy){
     const contentKey=await conflictContentFingerprint(copy);
     const equivalent=(await Promise.all(rows.filter(c=>c.id===id||(c.id.startsWith('conflict-')&&(!c.conflictOriginId||c.conflictOriginId===copy.conflictOriginId))).map(async c=>await conflictContentFingerprint(c)===contentKey))).some(Boolean);
     assertCurrentScope();
     if(options.isBusy()||storage.getItem(HISTORY)!==current.raw){pending=true;return false;}
     if(!equivalent){
      // An edited recovery row may occupy the deterministic ID. Preserve both.
      let candidate=copy;
      for(let attempt=0;rows.some(c=>c.id===candidate.id)&&attempt<16;attempt++){
       const collision=await conversationFingerprint({id:copy.id,contentKey,attempt});
       candidate={...copy,id:'conflict-'+collision.slice(0,40)};
      }
      if(rows.some(c=>c.id===candidate.id))throw Error('SYNC_CONFLICT_ID_COLLISION');
      assertCurrentScope();
      if(options.isBusy()||storage.getItem(HISTORY)!==current.raw){pending=true;return false;}
      rows.push(candidate);
     }
    }
   rows.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
   storage.setItem(HISTORY,JSON.stringify(rows));
   changed=true;options.onChange();return true;
  }
  try{
   for(const id of rotateSyncIds([...ids],lastAttempt)){
    if(disposed)return;
    const chat=local.get(id),known=baseline.known[id],entry=remote.get(id);
    // An untouched blank composer is local UI state, not cloud history.
    if(chat&&!chat.messages.length&&!entry&&!known)continue;
    const fingerprint=chat?await conversationFingerprint(chat):null;
    assertCurrentScope();
    if(chat&&deletes.has(id)){removeDelete(storage,id);deletes.delete(id);}
    const action=chooseConversationSync(fingerprint,known,entry,deletes.has(id));
    if(action==='none')continue;
    if(action==='missing'){missing=true;continue;}
    const signature=JSON.stringify([fingerprint,entry?.revision,action]);
    const skip=blocked.get(id);
    if(skip?.signature===signature&&skip.until>Date.now()){
     if(skip.code==='SYNC_REVISION_CONFLICT')deferRevision(skip.until);else recordError=skip.code;
     continue;
    }
    if(processed>=LIMIT){pending=true;continue;}
    processed++;lastAttempt=id;
    try {
    if(action==='push'&&chat){
     if(options.isBusy()){pending=true;continue;}
     const latest=readHistory(storage).rows.find(c=>c.id===id);
     if(!latest||await conversationFingerprint(latest)!==fingerprint||options.isBusy()){pending=true;continue;}
     const saved=await put(id,entry?.revision??null,chat);
     if(saved)remember(saved,fingerprint!);
    }else if(action==='delete'){
     // Recheck absence after the network read; deletion is never inferred from a failed parse.
     const latest=readHistory(storage);
     if(latest.rows.some(c=>c.id===id)||!readDeletes(storage).has(id)||options.isBusy()){pending=true;continue;}
     const saved=await put(id,entry?.revision??null,null);if(saved){remember(saved,'');removeDelete(storage,id);}
    }else if(action==='tombstone'&&entry){
     // Never resurrect a deleted ID. Preserve only a genuinely new edit as a
     // separate conflict copy, not every stale copy from an old device.
     const copy=chat&&known&&!known.deleted&&fingerprint!==known.fingerprint?await stableConflictConversation(chat):undefined;
     if(!chat||await apply(id,fingerprint,null,copy)){remember(entry,'');if(deletes.has(id))removeDelete(storage,id);if(copy)pending=true;}
    }else if(entry){
     const row=await getRow(entry);
     if(row.deleted){pending=true;continue;}
     const incoming=row.conversation!,incomingHash=await conversationFingerprint(incoming);
     if(fingerprint===incomingHash){remember(row,incomingHash);continue;}
     const resolution=action==='conflict'&&chat?appendOnlyResolution(chat,incoming):'conflict';
     if(resolution==='local'&&chat){
      if(options.isBusy()){pending=true;continue;}
      const latest=readHistory(storage).rows.find(c=>c.id===id);
      if(!latest||await conversationFingerprint(latest)!==fingerprint||options.isBusy()){pending=true;continue;}
      const saved=await put(id,row.revision,chat);
      if(saved)remember(saved,fingerprint!);
     }else{
      const copy=action==='conflict'&&chat&&resolution==='conflict'?await stableConflictConversation(chat):undefined;
      if(await apply(id,fingerprint,incoming,copy)){remember(row,incomingHash);if(copy)pending=true;}
     }
    }
    blocked.delete(id);
    }catch(error){
      const reason=code(error);
      if(reason==='SYNC_REVISION_CONFLICT'){
       const until=Date.now()+REVISION_RETRY_MS;
       blocked.set(id,{signature,until,code:reason});deferRevision(until);continue;
      }
      if(!['CONVERSATION_TOO_LARGE','CONVERSATION_INVALID','CONVERSATION_INVALID_ID','BODY_TOO_LARGE','CONVERSATION_SYNC_CORRUPT','CONVERSATION_SYNC_CAPACITY','SYNC_ROW_INVALID','CONVERSATION_NOT_FOUND'].includes(reason))throw error;
      blocked.set(id,{signature,until:Date.now()+120000,code:reason});recordError=reason;
    }
   }
  }finally{if(changed)again=true;}
  if(missing)throw Error('SYNC_REMOTE_RECORD_MISSING');
  failures=0;retryNotBefore=0;if(recordError)status('error',recordError);else status(pending||revisionRetryAt?'pending':'synced');
  if(pending)schedule(options.isBusy()?15000:1000);
  else if(revisionRetryAt)schedule(Math.max(1000,revisionRetryAt-Date.now()));
 }
 async function run(){
  if(disposed)return;
  if(Date.now()<retryNotBefore){schedule(retryNotBefore-Date.now());return;}
  if(running){again=true;return;}
  running=true;lastRun=Date.now();status('syncing');
  try{
   const locks=navigator.locks;
   if(locks?.request){await locks.request('hafize-conversation-sync-v1',{ifAvailable:true},async lock=>{if(lock)await tick();else{status('pending');schedule(1800);}});}
   else await tick();
  }catch(error){if(disposed)return;failures++;const reason=code(error);status('error',reason);const delay=syncRetryDelay(reason,failures);retryNotBefore=Date.now()+delay;schedule(delay);}
  finally{running=false;if(again){again=false;schedule();}}
 }
 const onStorage=(event:StorageEvent)=>{if(event.key===HISTORY||event.key===DELETES||event.key===null){if(event.key===HISTORY&&!options.isBusy()){try{readHistory(storage);options.onChange();}catch{status('error','SYNC_LOCAL_INVALID');}}schedule();}};
 const onVisible=()=>{if(!document.hidden){lastActivity=Date.now();schedule(100);}};
 const onOnline=()=>{lastActivity=Date.now();schedule(100);};
 const onOffline=()=>status('offline');
 window.addEventListener('storage',onStorage);window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);
 document.addEventListener('visibilitychange',onVisible);
 const poll=window.setInterval(()=>{const interval=conversationPollMs(Date.now()-lastActivity);if(!document.hidden&&navigator.onLine!==false&&!running&&timer===undefined&&Date.now()-lastRun>=interval)void run();},3000);
 schedule(250);
 return Object.freeze({notify:()=>{lastActivity=Date.now();schedule();},markDeleted:(ids:readonly string[])=>{try{const queue=readDeletes(storage);for(const id of ids)if(ID.test(id))queue.add(id);storage.setItem(DELETES,JSON.stringify([...queue]));schedule();return true;}catch{status('error','SYNC_DELETE_QUEUE_FAILED');return false;}},now:()=>{lastActivity=Date.now();blocked.clear();schedule(0);},destroy:()=>{disposed=true;lifetime.abort();clearInterval(poll);if(timer!==undefined)clearTimeout(timer);window.removeEventListener('storage',onStorage);window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);document.removeEventListener('visibilitychange',onVisible);}});
}
