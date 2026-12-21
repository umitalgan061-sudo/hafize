import {describe,it,expect,vi} from 'vitest';
import {createConversationSyncStore,validateSyncConversation} from './conversation-sync-store.ts';
const env={UPSTASH_REDIS_REST_URL:'https://example.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test-token'};
const recoveryKey=Buffer.alloc(32,7);
function fixture(){
 const hashes=new Map<string,Map<string,string>>();
 const hash=(key:string)=>{if(!hashes.has(key))hashes.set(key,new Map());return hashes.get(key)!;};
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  const a=JSON.parse(String(init?.body));
  let result:unknown;
  if(a[0]==='HGETALL')result=[...hash(a[1])].flat();
  else if(a[0]==='EVAL'){
   const ix=hash(a[3]),bodies=hash(a[4]),id=a[5],old=ix.get(id);
   if(a[1].includes('HLEN')){
    if(old?.startsWith('d:'))result=['deleted',old];
    else if((!old&&a[6]!=='')||(old&&old!==a[6]))result=['conflict',old||''];
    else {ix.set(id,a[7]);if(a[7].startsWith('d:'))bodies.delete(id);else bodies.set(id,a[8]);result=['ok',a[7]];}
   }else result=old?[old,bodies.get(id)||'']:[];
  }else throw Error('Unexpected Redis command');
  return Response.json({result});
 });
 return {hashes,fetchImpl,store:createConversationSyncStore({env,recoveryKey,fetchImpl:fetchImpl as typeof fetch})};
}
const chat=(id:string,content='private text')=>({id,title:'Private title',messages:[{id:'message-1',role:'user',content}]});
describe('encrypted account conversation sync',()=>{
 it('preserves records across store instances and never sends raw messages to Redis',async()=>{
  const f=fixture(),s=f.store,scope=s.scope('alice');
  const saved=await s.write('alice','chat-1',{scope,base:null,deleted:false,conversation:chat('chat-1')});
  expect(saved.ok).toBe(true);
  const restart=createConversationSyncStore({env,recoveryKey,fetchImpl:f.fetchImpl as typeof fetch});
  expect((await restart.index('alice')).entries).toHaveLength(1);
  expect((await restart.read('alice','chat-1'))?.conversation).toEqual(chat('chat-1'));
  expect(JSON.stringify(f.fetchImpl.mock.calls)).not.toContain('private text');
  expect(JSON.stringify(f.fetchImpl.mock.calls)).not.toContain('Private title');
  expect((await restart.index('bob')).entries).toEqual([]);
  expect(await restart.read('bob','chat-1')).toBeNull();
  await expect(restart.write('bob','chat-1',{scope,base:null,deleted:false,conversation:chat('chat-1')})).rejects.toMatchObject({status:400});
 });
 it('rejects stale edits and prevents offline resurrection after deletion',async()=>{
  const s=fixture().store,scope=s.scope('alice');
  const first=await s.write('alice','chat-1',{scope,base:null,deleted:false,conversation:chat('chat-1')});
  const rev=first.entry!.revision;
  const second=await s.write('alice','chat-1',{scope,base:rev,deleted:false,conversation:chat('chat-1','newer')});
  expect(second.ok).toBe(true);
  expect((await s.write('alice','chat-1',{scope,base:rev,deleted:false,conversation:chat('chat-1','stale')})).ok).toBe(false);
  const deleted=await s.write('alice','chat-1',{scope,base:second.entry!.revision,deleted:true});
  expect(deleted.ok).toBe(true);
  expect((await s.write('alice','chat-1',{scope,base:null,deleted:false,conversation:chat('chat-1')})).ok).toBe(false);
  expect(await s.read('alice','chat-1')).toMatchObject({deleted:true,conversation:null});
 });
 it('fails closed when configuration, ciphertext or provider availability is invalid',async()=>{
  const f=fixture(),scope=f.store.scope('alice');
  await f.store.write('alice','chat-1',{scope,base:null,deleted:false,conversation:chat('chat-1')});
  for(const [name,hash] of f.hashes)if(name.endsWith(':body'))hash.set('chat-1','v1.bad.bad.bad');
  await expect(f.store.read('alice','chat-1')).rejects.toMatchObject({code:'CONVERSATION_SYNC_CORRUPT'});
  const bad=createConversationSyncStore({env:{...env,UPSTASH_REDIS_REST_URL:'https://evil.example'},recoveryKey,fetchImpl:f.fetchImpl as typeof fetch});
  expect(bad.configured).toBe(false);
  await expect(bad.index('alice')).rejects.toMatchObject({code:'CONVERSATION_SYNC_NOT_CONFIGURED'});
  const failed=createConversationSyncStore({env,recoveryKey,fetchImpl:async()=>new Response('rate limit',{status:429})});
  await expect(failed.index('alice')).rejects.toMatchObject({code:'CONVERSATION_SYNC_RATE_LIMIT'});
  const quota=createConversationSyncStore({env,recoveryKey,fetchImpl:async()=>Response.json({error:'ERR max requests limit exceeded'},{status:400})});
  await expect(quota.index('alice')).rejects.toMatchObject({code:'CONVERSATION_SYNC_QUOTA'});
 });
 it('answers repeated index polls from a write-through cache instead of Upstash',async()=>{
  let clock=1_000_000;
  const f=fixture();const s=createConversationSyncStore({env,recoveryKey,fetchImpl:f.fetchImpl as typeof fetch,now:()=>clock});
  const scope=s.scope('alice');
  const hgetall=()=>f.fetchImpl.mock.calls.filter(c=>JSON.parse(String(c[1]?.body))[0]==='HGETALL').length;
  expect((await s.index('alice')).entries).toEqual([]);
  expect((await s.index('alice')).entries).toEqual([]);
  expect(hgetall()).toBe(1);
  const saved=await s.write('alice','chat-1',{scope,base:null,deleted:false,conversation:chat('chat-1')});
  expect((await s.index('alice')).entries).toEqual([saved.entry]);
  expect(hgetall()).toBe(1);
  // Another writer changed the record behind this server's back: the next conflict drops the cache.
  for(const [name,hash] of f.hashes)if(name.endsWith(':index'))hash.set('chat-1','a:'+'f'.repeat(32));
  expect((await s.write('alice','chat-1',{scope,base:saved.entry!.revision,deleted:false,conversation:chat('chat-1','b')})).ok).toBe(false);
  expect((await s.index('alice')).entries[0]?.revision).toBe('f'.repeat(32));
  expect(hgetall()).toBe(2);
  clock+=5*60_000;await s.index('alice');expect(hgetall()).toBe(3);
  expect((await s.index('bob')).entries).toEqual([]);expect(hgetall()).toBe(4);
 });
 it('validates IDs, message shape and maximum size without truncation',()=>{
  expect(()=>validateSyncConversation(chat('chat-1'),'other')).toThrow('CONVERSATION_INVALID');
  const bad=chat('chat-1');bad.messages.push(bad.messages[0]!);
  expect(()=>validateSyncConversation(bad,'chat-1')).toThrow('CONVERSATION_INVALID');
  expect(()=>validateSyncConversation(chat('chat-1','a'.repeat(5_000_001)),'chat-1')).toThrow('CONVERSATION_INVALID');
 });
});