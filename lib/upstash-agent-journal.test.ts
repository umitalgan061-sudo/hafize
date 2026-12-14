import {describe,it,expect,vi} from 'vitest';
import {createUpstashAgentJournal} from './upstash-agent-journal.ts';
import {createScopedJob} from './agent-scoped-job.ts';
import {developmentTaskDigest} from './agent-delivery-resume.ts';
const env={UPSTASH_REDIS_REST_URL:'https://example-123.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test-only-token'};
const recoveryKey=Buffer.alloc(32,8);
function fake(){
 const data=new Map<string,string>();
 const indexes=new Map<string,Map<string,number>>();
 const requests:(string|number)[][]=[];
 const fetchImpl=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
  const args=JSON.parse(String(init?.body)) as (string|number)[];requests.push(args);
  if(args[0]==='GET')return Response.json({result:data.get(String(args[1]))??null});
  if(args[0]==='ZRANGEBYSCORE'){
   const index=indexes.get(String(args[1]))??new Map<string,number>();
   const due=[...index].filter(([,score])=>score<=Number(args[3])).sort((a,b)=>a[1]-b[1]).slice(0,Number(args[6])).map(([name])=>name);
   return Response.json({result:due});
  }
  if(args[0]==='EVAL'){
   const name=String(args[3]);
   if(args[2]===2){
    const indexName=String(args[4]),index=indexes.get(indexName)??new Map<string,number>();
    indexes.set(indexName,index);
    const old=String(args[5]);
    if((data.get(name)??'')!==old)return Response.json({result:0});
    if(args.length===6)return Response.json({result:Number(index.delete(name))});
    data.set(name,String(args[6]));const score=Number(args[8]);
    if(score>=0)index.set(name,score);else index.delete(name);
    return Response.json({result:1});
   }
   const old=String(args[4]),next=String(args[5]);
   if((data.get(name)??'')!==old)return Response.json({result:0});
   data.set(name,next);return Response.json({result:1});
  }
  return Response.json({error:'unexpected'},{status:400});
 });
 return {data,indexes,requests,fetchImpl};
}
const snapshot={id:'turn-1',conversationId:'chat-1',status:'running' as const,receipts:[],pending:[],answer:'',updatedAt:'2026-11-27T00:00:00Z'};
describe('encrypted Upstash task journal',()=>{
 it('survives process replacement, preserves pending work, and uses opaque keys and ciphertext',async()=>{
  const f=fake();let time=1000;
  const a=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
  const loaded=await a.load('owner','chat-1');
  const pending={tool:'github_develop',repository:'owner/repo',operation:'file',branch:'hafize/auto-test',path:'app.ts',sha:'a'.repeat(40),number:null,expectedBlob:'b'.repeat(40)};
  await a.session('owner','chat-1',loaded).save(()=>({...snapshot,pending:[pending]}));
  expect(JSON.stringify([...f.data])).not.toContain('owner/repo');expect(JSON.stringify([...f.data])).not.toContain('chat-1');expect(JSON.stringify([...f.data])).not.toContain('test-only-token');
  const b=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
  const recovered=await b.load('owner','chat-1');
  expect(recovered.record?.snapshot.pending).toEqual([pending]);expect(b.isBusy(recovered)).toBe(true);
  time+=5*60*1000+1;expect(b.isBusy(recovered)).toBe(false);
  expect((await b.load('other','chat-1')).record).toBeNull();
  expect(f.requests.find(a=>a[0]==='EVAL')?.[6]).toBe(0);
 });
 it('fences stale sessions and serializes writes without replay',async()=>{
  const f=fake();const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl})!;
  const old=await j.load('owner','chat-1'),a=j.session('owner','chat-1',old),b=j.session('owner','chat-1',old);
  await Promise.all([a.save(()=>snapshot),a.save(()=>({...snapshot,status:'incomplete'}))]);
  await expect(b.save(()=>snapshot)).rejects.toThrow('AGENT_JOURNAL_CONFLICT');
  const n=f.requests.length;await expect(b.save(()=>snapshot)).rejects.toThrow('AGENT_JOURNAL_CONFLICT');expect(f.requests.length).toBe(n);
  expect((await j.load('owner','chat-1')).record?.snapshot.status).toBe('incomplete');
  expect(f.requests.filter(a=>a[0]==='EVAL')[1]?.[6]).toBe(30*24*60*60);
 });
 it('fails closed on invalid config, provider outage and corrupted records',async()=>{
  const f=fake();expect(createUpstashAgentJournal({env:{},recoveryKey})).toBeNull();
  const invalid=createUpstashAgentJournal({env:{...env,UPSTASH_REDIS_REST_URL:'https://attacker.example'},recoveryKey,fetchImpl:f.fetchImpl})!;
  await expect(invalid.load('owner','chat-1')).rejects.toThrow('AGENT_JOURNAL_CONFIG_INVALID');expect(f.fetchImpl).not.toHaveBeenCalled();
  const down=createUpstashAgentJournal({env,recoveryKey,fetchImpl:async()=>new Response('secret',{status:503})})!;
  await expect(down.load('owner','chat-1')).rejects.toThrow('AGENT_JOURNAL_UNAVAILABLE');
  const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl})!;
  await j.session('owner','chat-1',await j.load('owner','chat-1')).save(()=>snapshot);
  for(const key of f.data.keys())f.data.set(key,'invalid');
  await expect(j.load('owner','chat-1')).rejects.toThrow('AGENT_JOURNAL_CORRUPT');
 });
});

it('renews an active journal during long model or CI waits and stops after terminal state',async()=>{
 const f=fake();let time=1000;
 const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
 const session=j.session('owner','chat-1',await j.load('owner','chat-1'));
 await session.save(()=>snapshot);
 const n=f.requests.length;await session.renew();expect(f.requests.length).toBe(n);
 time+=4*60*1000;await session.renew();
 time+=2*60*1000;expect(j.isBusy(await j.load('owner','chat-1'))).toBe(true);
 await session.save(()=>({...snapshot,status:'answered'}));
 time+=60_000;const terminal=f.requests.length;await session.renew();expect(f.requests.length).toBe(terminal);
 expect(j.isBusy(await j.load('owner','chat-1'))).toBe(false);
});
it('fails closed on a stale heartbeat and never overwrites the new process checkpoint',async()=>{
 const f=fake();let time=1000;
 const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
 const a=j.session('owner','chat-1',await j.load('owner','chat-1'));await a.save(()=>snapshot);
 time+=6*60*1000;
 const b=j.session('owner','chat-1',await j.load('owner','chat-1'));await b.save(()=>({...snapshot,id:'turn-2',status:'incomplete'}));
 await expect(a.renew()).rejects.toThrow('AGENT_JOURNAL_CONFLICT');
 await expect(a.save(()=>snapshot)).rejects.toThrow('AGENT_JOURNAL_CONFLICT');
 expect((await j.load('owner','chat-1')).record?.snapshot.id).toBe('turn-2');
});

it('recovers exact latest terminal or active result after process replacement without a browser capsule',async()=>{
 const f=fake();let time=1000;
 const a=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
 const session=a.session('owner','chat-1',await a.load('owner','chat-1'));
 await session.save(()=>snapshot);
 const b=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
 expect(await b.preview('owner','chat-1','turn-1')).toMatchObject({id:'turn-1',status:'running',source:'redis',recovered:false});
 time+=6*60*1000;
 expect(await b.preview('owner','chat-1','turn-1')).toMatchObject({status:'interrupted'});
 await session.save(()=>({...snapshot,status:'answered',answer:'verified result'}));
 const writes=f.requests.filter(x=>x[0]==='EVAL').length;
 expect(await b.preview('owner','chat-1','turn-1')).toMatchObject({status:'answered',answer:'verified result',source:'redis'});
 expect(await b.preview('owner','chat-1','other-turn')).toBeNull();
 expect(await b.preview('other-owner','chat-1','turn-1')).toBeNull();
 expect(await b.preview('owner','other-chat','turn-1')).toBeNull();
 expect(await b.preview('owner','../bad','turn-1')).toBeNull();
 expect(f.requests.filter(x=>x[0]==='EVAL')).toHaveLength(writes);
});

it('retains resumable file candidates across a new process and fences an expired old writer before dispatch',async()=>{
 const f=fake();let time=1000;
 const old=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
 const resumeFiles=[{path:'game/a.js',blobSha:'a'.repeat(40),commitSha:'b'.repeat(40)}],taskDigest='c'.repeat(64);
 const active={...snapshot,taskDigest,resumeFiles};
 const first=old.session('owner','chat-1',await old.load('owner','chat-1'));
 await first.save(()=>active);
 time+=5*60_000+1;
 const next=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
 const loaded=await next.load('owner','chat-1');
 expect(next.isBusy(loaded)).toBe(false);
 expect(loaded.record?.snapshot).toMatchObject({resumeFiles,taskDigest});
 const resumed=next.session('owner','chat-1',loaded);
 await resumed.save(()=>({...active,id:'turn-2'}));
 // The old server cannot persist a mutation intent after the fresh CAS.
 await expect(first.save(()=>({...active,pending:[{tool:'github_develop',repository:'owner/repo',operation:'file',branch:'hafize/auto-game',path:'game/a.js',sha:'a'.repeat(40),number:null}]}))).rejects.toThrow('AGENT_JOURNAL_CONFLICT');
 expect((await next.load('owner','chat-1')).record?.snapshot).toMatchObject({id:'turn-2',pending:[],resumeFiles,taskDigest});
});

describe('durable scoped job index',()=>{
 const request='GitHub deposu: owner/game\nMevcut hafize/auto-game dalında projeyi geliştir.\nAşağıdaki dosyaları düzenle ve commit et:\n1. game/a.js\n2. game/b.js\nYeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
 const taskDigest=developmentTaskDigest(request);
 const autoJob=createScopedJob(request,'nvidia/test','a'.repeat(64),1000)!;
 const running={...snapshot,taskDigest,autoJob};
 it('queues only after lease expiry, uses opaque index keys and fences old workers',async()=>{
  const f=fake();let time=1000;
  const a=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
  const old=a.session('owner','chat-1',await a.load('owner','chat-1'));
  await old.save(()=>running);
  expect(await a.dueJobs('owner')).toEqual([]);
  expect(await a.dueJobs('other')).toEqual([]);
  expect(JSON.stringify([...f.indexes.keys()])).not.toContain('owner');
  time+=5*60_000+1;
  const b=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
  const due=await b.dueJobs('owner');expect(due).toHaveLength(1);expect(due[0]?.id).toBe('turn-1');
  expect(await b.preview('owner','chat-1','turn-1')).toMatchObject({status:'running',queued:true});
  expect(await b.preview('owner','chat-1','turn-1')).not.toHaveProperty('autoJob');
  const claimed=b.session('owner','chat-1',await b.load('owner','chat-1'));
  await claimed.save(()=>({...running,autoJob:{...autoJob,restarts:1}}));
  await expect(old.save(()=>running)).rejects.toThrow('AGENT_JOURNAL_CONFLICT');
  expect(await b.dueJobs('owner')).toEqual([]);
  await claimed.save(()=>({...running,status:'interrupted',autoJob:{...autoJob,restarts:1}}));
  expect(await b.dueJobs('owner')).toHaveLength(1);
  expect(await b.cancelJob('owner','chat-1','turn-1')).toBe(true);
  expect(await b.dueJobs('owner')).toEqual([]);
  expect(await b.preview('owner','chat-1','turn-1')).toMatchObject({status:'cancelled'});
  await expect(claimed.save(()=>running)).rejects.toThrow('AGENT_JOURNAL_CONFLICT');
 });
 it('never queues pending external writes, and preserves them through remote cancellation',async()=>{
  const f=fake();let time=1000;
  const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
  const pending=[{tool:'github_develop',repository:'owner/game',operation:'file',branch:'hafize/auto-game',path:'game/a.js',sha:'b'.repeat(40),number:null}];
  const s=j.session('owner','chat-1',await j.load('owner','chat-1'));
  await s.save(()=>running);
  await s.save(()=>({...running,pending}));
  time+=5*60_000+1;
  expect(await j.dueJobs('owner')).toEqual([]);
  expect(await j.preview('owner','chat-1','turn-1')).toMatchObject({status:'interrupted',pending});
  expect(await j.cancelJob('owner','chat-1','turn-1')).toBe(true);
  expect(await j.preview('owner','chat-1','turn-1')).toMatchObject({status:'cancelled',pending});
 });
 it('expires queued work without creating an infinite retry loop',async()=>{
  const f=fake();let time=1000;
  const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:f.fetchImpl,now:()=>time})!;
  await j.session('owner','chat-1',await j.load('owner','chat-1')).save(()=>({...running,status:'interrupted'}));
  time=autoJob.deadline;
  expect(await j.dueJobs('owner')).toEqual([]);
  expect(await j.preview('owner','chat-1','turn-1')).toMatchObject({status:'interrupted'});
  expect([...f.indexes.values()].every(index=>index.size===0)).toBe(true);
 });
});

it('classifies provider quota and auth failures without returning raw error text',async()=>{for(const [status,error,code] of [[400,'ERR max requests limit exceeded private text','AGENT_JOURNAL_QUOTA'],[401,'private credential','AGENT_JOURNAL_AUTH'],[429,'slow down','AGENT_JOURNAL_RATE_LIMIT']] as const){const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:async()=>Response.json({error},{status})})!;await expect(j.dueJobs('owner')).rejects.toMatchObject({code,message:code});}});
