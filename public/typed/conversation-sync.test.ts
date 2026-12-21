import {describe,it,expect,vi,afterEach} from 'vitest';
import {conversationPollMs,chooseConversationSync,conflictConversation,conversationFingerprint,rotateSyncIds,mountConversationSync,appendOnlyResolution,conflictContentFingerprint,stableConflictConversation} from './conversation-sync.ts';
const revision='a'.repeat(32),next='b'.repeat(32);
const remote={id:'chat-1',revision,deleted:false},newRemote={...remote,revision:next};
const known={revision,fingerprint:'old',deleted:false};
describe('cross-device sync decisions',()=>{
 it('bounds passive cloud polling while preserving a faster recent-activity window',()=>{
  expect(conversationPollMs(0)).toBe(60_000);
  expect(conversationPollMs(119_999)).toBe(60_000);
  expect(conversationPollMs(120_000)).toBe(300_000);
  expect(conversationPollMs(86_400_000)).toBe(300_000);
 });
 it('imports local-only chats and restores an absent cache without deleting cloud history',()=>{
  expect(chooseConversationSync('new',undefined,undefined)).toBe('push');
  expect(chooseConversationSync(null,undefined,remote)).toBe('pull');
  expect(chooseConversationSync(null,known,remote)).toBe('pull');
  expect(chooseConversationSync(null,known,remote,true)).toBe('delete');
  expect(chooseConversationSync(null,undefined,undefined,true)).toBe('delete');
 });
 it('syncs changes in either direction and recognizes concurrent edits',()=>{
  expect(chooseConversationSync('old',known,remote)).toBe('none');
  expect(chooseConversationSync('edited',known,remote)).toBe('push');
  expect(chooseConversationSync('old',known,newRemote)).toBe('pull');
  expect(chooseConversationSync('edited',known,newRemote)).toBe('conflict');
  expect(chooseConversationSync('local',undefined,remote)).toBe('conflict');
  expect(chooseConversationSync('old',known,undefined)).toBe('missing');
 });
 it('never recreates a deleted identity from a stale device',()=>{
  const tomb={...newRemote,deleted:true};
  expect(chooseConversationSync('old',known,tomb)).toBe('tombstone');
  expect(chooseConversationSync('old',undefined,tomb)).toBe('tombstone');
  expect(chooseConversationSync(null,{revision:next,fingerprint:'',deleted:true},tomb)).toBe('none');
 });
 it('uses deterministic conflict copies and canonical content fingerprints',async()=>{
  const chat={id:'chat-1',title:'Original',messages:[{id:'m1',content:'hello'}]};
  const same={messages:[{content:'hello',id:'m1'}],title:'Original',id:'chat-1'};
  const hash=await conversationFingerprint(chat);
  expect(await conversationFingerprint(same)).toBe(hash);
  expect(await conversationFingerprint({...chat,title:'Renamed'})).not.toBe(hash);
  const copy=conflictConversation(chat,hash);
  expect(copy.id).not.toBe(chat.id);expect(copy.title).toContain('Çakışma kopyası');
  expect(conflictConversation(chat,hash)).toEqual(copy);
  expect(copy.messages).toEqual(chat.messages);
 });
});
describe('cross-device sync lifecycle and fairness',()=>{
 afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
 it('resumes after a saturated batch rather than starving later records',()=>{
  const ids=Array.from({length:30},(_,i)=>'chat-'+i);
  expect(rotateSyncIds(ids,null)).toEqual(ids);
  expect(rotateSyncIds(ids,'chat-11').slice(0,12)).toEqual(ids.slice(12,24));
  expect(rotateSyncIds(ids,'chat-23').slice(0,6)).toEqual(ids.slice(24));
  expect(rotateSyncIds(ids,'chat-29')).toEqual(ids);
  expect(rotateSyncIds(ids,'removed')).toEqual(ids);
 });
 function browser(){
  vi.useFakeTimers();
  const map=new Map<string,string>();
  const storage={getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value);},removeItem:(key:string)=>{map.delete(key);}} as Storage;
  const win=Object.assign(new EventTarget(),{setTimeout:globalThis.setTimeout,setInterval:globalThis.setInterval});
  vi.stubGlobal('window',win);
  vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:false}));
  vi.stubGlobal('navigator',{onLine:true});
  return storage;
 }
 it('aborts an in-flight request on disposal and suppresses late state writes',async()=>{
  const storage=browser(),onStatus=vi.fn(),onChange=vi.fn();
  let resolve!: (r:Response)=>void;
  let signal:AbortSignal|null|undefined;
  const fetchImpl=vi.fn((_path:unknown,init?:RequestInit)=>{
   signal=init?.signal;return new Promise<Response>(r=>{resolve=r;});
  });
  const sync=mountConversationSync({storage,fetchImpl:fetchImpl as typeof fetch,onStatus,onChange,isBusy:()=>false});
  try{
   await vi.advanceTimersByTimeAsync(250);
   expect(fetchImpl).toHaveBeenCalledTimes(1);
   const statusCount=onStatus.mock.calls.length;
   sync.destroy();
   expect(signal?.aborted).toBe(true);
   resolve(Response.json({required:true,authenticated:true,csrf:'test'}));
   await vi.advanceTimersByTimeAsync(100);
   expect(fetchImpl).toHaveBeenCalledTimes(1);
   expect(onStatus).toHaveBeenCalledTimes(statusCount);
   expect(onChange).not.toHaveBeenCalled();
   expect(storage.getItem('hafize.conversation-sync.v1')).toBeNull();
  }finally{sync.destroy();}
 });
 it('never applies a delayed pull after the local account scope changes',async()=>{
  const storage=browser(),onStatus=vi.fn(),onChange=vi.fn(),scope='a'.repeat(64),other='b'.repeat(64);
  let resolve!: (r:Response)=>void;
  const fetchImpl=vi.fn(async(path:unknown)=>{
   if(path==='/api/auth/session')return Response.json({required:true,authenticated:true,csrf:'test'});
   if(path==='/api/conversations')return Response.json({scope,entries:[remote]});
   return new Promise<Response>(r=>{resolve=r;});
  });
  const sync=mountConversationSync({storage,fetchImpl:fetchImpl as typeof fetch,onStatus,onChange,isBusy:()=>false});
  try{
   await vi.advanceTimersByTimeAsync(250);
   expect(fetchImpl).toHaveBeenCalledTimes(3);
   storage.setItem('hafize.conversation-sync.v1',JSON.stringify({scope:other,known:{}}));
   resolve(Response.json({...remote,conversation:{id:remote.id,title:'Previous account',messages:[]}}));
   await vi.waitFor(()=>expect(onStatus).toHaveBeenCalledWith('error','CONVERSATION_SYNC_ACCOUNT_CHANGED'));
   expect(storage.getItem('hafize.conversations.v1')).toBeNull();
   expect(JSON.parse(storage.getItem('hafize.conversation-sync.v1')!).scope).toBe(other);
   expect(onChange).not.toHaveBeenCalled();
  }finally{sync.destroy();}
 });

 it('backs off a repeated revision conflict while syncing unrelated chats',async()=>{
  const storage=browser(),onStatus=vi.fn(),scope='a'.repeat(64);
  const first={id:'chat-1',title:'First',messages:[{id:'m1',role:'user',content:'first'}]};
  const second={id:'chat-2',title:'Second',messages:[{id:'m2',role:'user',content:'second'}]};
  storage.setItem('hafize.conversations.v1',JSON.stringify([first,second]));
  let conflicts=0,saved=false,indexReads=0;
  const fetchImpl=vi.fn(async(path:unknown,init?:RequestInit)=>{
   if(path==='/api/auth/session')return Response.json({required:true,authenticated:true,csrf:'test'});
   if(path==='/api/conversations'){indexReads++;return Response.json({scope,entries:saved?[{id:second.id,revision,deleted:false}]:[]});}
   if(path==='/api/conversations/'+first.id&&init?.method==='PUT'){conflicts++;return Response.json({ok:false,conflict:true,current:null},{status:409});}
   if(path==='/api/conversations/'+second.id&&init?.method==='PUT'){saved=true;return Response.json({ok:true,entry:{id:second.id,revision,deleted:false}});}
   throw Error('Unexpected request');
  });
  const sync=mountConversationSync({storage,fetchImpl:fetchImpl as typeof fetch,onStatus,onChange:vi.fn(),isBusy:()=>false});
  try{
   await vi.waitFor(()=>{expect(saved).toBe(true);expect(onStatus).toHaveBeenCalledWith('pending',undefined);});
   expect(conflicts).toBe(1);
   sync.notify();
   await vi.waitFor(()=>expect(indexReads).toBeGreaterThanOrEqual(2));
   await vi.advanceTimersByTimeAsync(2500);
   expect(conflicts).toBe(1);
   expect(JSON.parse(storage.getItem('hafize.conversations.v1')!)).toEqual([first,second]);
   await vi.advanceTimersByTimeAsync(15000);
   await vi.waitFor(()=>expect(conflicts).toBe(2));
  }finally{sync.destroy();}
 });

});

it('reconciles timestamp churn and exact message prefixes without losing divergent histories',()=>{
 const base={id:'chat-1',title:'Retake',messages:[{id:'m1',role:'user',content:'hello'}],toolsEnabled:true,updatedAt:'old'};
 const longer={...base,updatedAt:'new',messages:[...base.messages,{id:'m2',role:'assistant',content:'answer'}]};
 expect(appendOnlyResolution(base,{...base,updatedAt:'new'})).toBe('remote');
 expect(appendOnlyResolution(base,longer)).toBe('remote');
 expect(appendOnlyResolution(longer,base)).toBe('local');
 expect(appendOnlyResolution(base,{...longer,toolsEnabled:false})).toBe('conflict');
 expect(appendOnlyResolution(base,{...longer,messages:[{id:'m1',role:'user',content:'different'}]})).toBe('conflict');
 expect(appendOnlyResolution(base,{...longer,messages:[...base.messages,{id:'m2',agentCheckpoint:'running'}]})).toBe('conflict');
});

it('reconciles identical historical checkpoint messages without manufacturing copies',async()=>{
 const chat={id:'chat-1',title:'Original',messages:[{id:'m1',content:'result',agentCheckpoint:'finished',agentCheckpointEvidence:{count:1}}],createdAt:'same',updatedAt:'old'};
 const later={...chat,updatedAt:'new',messages:[...chat.messages,{id:'m2',content:'new question'}]};
 expect(appendOnlyResolution(chat,later)).toBe('remote');
 expect(appendOnlyResolution(chat,{...chat,messages:[{...chat.messages[0],content:'changed'}]})).toBe('conflict');
 const copy=conflictConversation(chat,'a'.repeat(64));
 expect(await conflictContentFingerprint(chat)).toBe(await conflictContentFingerprint(copy));
 expect(await conflictContentFingerprint(copy)).not.toBe(await conflictContentFingerprint({...copy,messages:[{id:'other',content:'result'}]}));
 expect(conflictConversation(copy,'b'.repeat(64)).title).toBe(copy.title);
});
it('does not contact cloud storage or upload incomplete streaming data while busy',async()=>{
 vi.useFakeTimers();
 const map=new Map<string,string>(),storage={getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value);}} as Storage;
 const win=Object.assign(new EventTarget(),{setTimeout:globalThis.setTimeout,setInterval:globalThis.setInterval});
 vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:false}));vi.stubGlobal('navigator',{onLine:true});
 const request=vi.fn(async()=>Response.json({required:false}));let busy=true;
 const sync=mountConversationSync({storage,isBusy:()=>busy,onChange:vi.fn(),onStatus:vi.fn(),fetchImpl:request as typeof fetch});
 try{
  await vi.advanceTimersByTimeAsync(250);expect(request).not.toHaveBeenCalled();
  busy=false;sync.notify();await vi.advanceTimersByTimeAsync(800);expect(request).toHaveBeenCalledTimes(1);
 }finally{sync.destroy();vi.useRealTimers();vi.unstubAllGlobals();}
});

it('derives one recovery ID across timestamp churn, preserving full titles and source lineage',async()=>{
 const original={id:'original-1',title:'A very long conversation title that would otherwise be truncated in a recovery copy',messages:[{id:'m1',role:'user',content:'hello'}],updatedAt:'old'};
 const first=await stableConflictConversation(original);
 expect((await stableConflictConversation({...original,updatedAt:'new'})).id).toBe(first.id);
 expect(await conflictContentFingerprint(first)).toBe(await conflictContentFingerprint(original));
 expect((await stableConflictConversation(first)).id).toBe(first.id);
 expect((await stableConflictConversation({...original,id:'original-2'})).id).not.toBe(first.id);
 expect((await stableConflictConversation({...original,messages:[{id:'m1',role:'user',content:'edited'}]})).id).not.toBe(first.id);
});

it('backs off unconfigured storage without hammering the server',async()=>{const {syncRetryDelay}=await import('./conversation-sync.ts');expect(syncRetryDelay('CONVERSATION_SYNC_NOT_CONFIGURED',1)).toBe(60000);expect(syncRetryDelay('CONVERSATION_SYNC_UNAVAILABLE',20)).toBe(900000);expect(syncRetryDelay('OTHER',1)).toBe(6000);});

it('waits for the shared quota circuit instead of retrying cloud sync every few minutes',async()=>{
 const {syncRetryDelay}=await import('./conversation-sync.ts');
 expect(syncRetryDelay('CONVERSATION_SYNC_QUOTA',1)).toBe(3600000);
 expect(syncRetryDelay('CONVERSATION_SYNC_RATE_LIMIT',1)).toBe(300000);
 expect(syncRetryDelay('CONVERSATION_SYNC_AUTH',1)).toBe(900000);
});

it('avoids false conflicts on omitted JSON properties and backs off account quota failures',async()=>{
 const {syncRetryDelay}=await import('./conversation-sync.ts');
 const left={id:'chat-1',title:'test',messages:[{id:'m1',content:'hi',feedback:undefined}]};
 const right=JSON.parse(JSON.stringify(left));
 expect(await conversationFingerprint(left)).toBe(await conversationFingerprint(right));
 expect(appendOnlyResolution(left,right)).toBe('remote');
 expect(syncRetryDelay('ACCOUNT_SESSION_UNAVAILABLE',1)).toBe(300000);
 expect(syncRetryDelay('UPSTASH_QUOTA',10)).toBe(3600000);
 expect(syncRetryDelay('SYNC_HTTP_429',1)).toBe(300000);
});
