import {it,expect,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openUpstashUsageLedger} from './upstash-usage-ledger.ts';
import {createUpstashRestGuard,readUpstashReply,upstashCommandSource,upstashQuotaKind} from './upstash-rest-guard.ts';
import {createUpstashAgentJournal} from './upstash-agent-journal.ts';
import {createConversationSyncStore} from './conversation-sync-store.ts';
const env={UPSTASH_REDIS_REST_URL:'https://example.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test'};
const recoveryKey=Buffer.alloc(32,1);

it('counts billable commands executed inside EVAL Lua scripts',()=>{
 const script="local v=redis.call('GET',KEYS[1]); for i=2,#KEYS do redis.call('EXISTS',KEYS[i]) end; return v";
 const body=JSON.stringify(['EVAL',script,4,'hafize:documents:v1:{owner}:meta','k2','k3','k4']);
 expect(upstashCommandSource(body)).toEqual({source:'documents',commands:5});
 expect(upstashQuotaKind(400,{error:'ERR max requests limit exceeded'})).toBe('commands');
 expect(upstashQuotaKind(400,{error:'ERR DB capacity quota exceeded'})).toBe('storage');
});

it('records quota subtype and estimated billable commands without logging Redis payloads',async()=>{
 const log=vi.fn();
 const g=createUpstashRestGuard({log,fetchImpl:async()=>Response.json({error:'ERR max requests limit exceeded private-value'},{status:400})});
 const script="local v=redis.call('GET',KEYS[1]); for i=2,#KEYS do redis.call('EXISTS',KEYS[i]) end; return v";
 const body=JSON.stringify(['EVAL',script,4,'hafize:documents:v1:{owner}:meta','k2','k3','k4']);
 await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL,{method:'POST',body}));
 expect(g.status()).toMatchObject({reason:'quota',quotaKind:'commands',monthly:{commands:5}});
 const pressureEvent=JSON.parse(String(log.mock.calls[0]?.[0]||'{}'));
 expect(pressureEvent).toMatchObject({event:'hafize.upstash.pressure',reason:'quota',quotaKind:'commands',source:'documents',estimatedBillableCommands:5,monthCommands:5});
 expect(JSON.stringify(log.mock.calls)).not.toContain('private-value');
});
it('shares quota pressure across encrypted journal and conversation stores without fake success',async()=>{let clock=1000,down=true;const fetchImpl=vi.fn(async()=>down?Response.json({error:'ERR max requests limit exceeded private'},{status:400}):Response.json({result:[]}));const log=vi.fn();const guard=createUpstashRestGuard({fetchImpl,now:()=>clock,log});const j=createUpstashAgentJournal({env,recoveryKey,fetchImpl:guard.transport})!;const c=createConversationSyncStore({env,recoveryKey,fetchImpl:guard.transport});await expect(j.dueJobs('owner')).rejects.toThrow('AGENT_JOURNAL_QUOTA');await expect(c.index('owner')).rejects.toThrow('CONVERSATION_SYNC_QUOTA');expect(fetchImpl).toHaveBeenCalledTimes(1);expect(guard.status()).toMatchObject({reason:'quota',blocked:1,pausedMs:3600000});expect(JSON.stringify(log.mock.calls)).not.toContain('private');clock+=3600001;down=false;expect(await j.dueJobs('owner')).toEqual([]);expect(guard.status().reason).toBeNull();});
it('observes provider errors even in HTTP 200 and gates concurrent recovery',async()=>{let clock=1000;const fetchImpl=vi.fn(async()=>Response.json({error:'quota exceeded'}));const g=createUpstashRestGuard({fetchImpl,now:()=>clock,log:vi.fn()});await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL));clock+=3600001;const first=await g.transport(env.UPSTASH_REDIS_REST_URL);expect((await g.transport(env.UPSTASH_REDIS_REST_URL)).status).toBe(402);await readUpstashReply(first);expect(fetchImpl).toHaveBeenCalledTimes(2);expect(g.status().reason).toBe('quota');});

it('does not clear the circuit on an invalid successful recovery reply',async()=>{let clock=1000,count=0;const g=createUpstashRestGuard({now:()=>clock,log:vi.fn(),fetchImpl:async()=>++count===1?Response.json({error:'quota exceeded'},{status:400}):Response.json({error:'unexpected reply'})});await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL));clock+=3600001;await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL));expect(g.status()).toMatchObject({reason:'quota',pausedMs:60000,recoveryProbe:false});});

it('expires an unread recovery body instead of permanently blocking all storage',async()=>{let clock=1000,n=0;const g=createUpstashRestGuard({now:()=>clock,log:vi.fn(),fetchImpl:async()=>++n===1?Response.json({error:'quota exceeded'}):Response.json({result:[]})});await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL));clock+=3600001;const late=await g.transport(env.UPSTASH_REDIS_REST_URL);clock+=30001;expect(g.status()).toMatchObject({recoveryProbe:false,expiredProbes:1,pausedMs:60000});await readUpstashReply(late);expect(g.status().reason).toBe('quota');clock+=60001;await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL));expect(g.status().reason).toBeNull();});
it('does not let a recovery success erase newer pressure from an older in-flight call',async()=>{let clock=1000,n=0;const g=createUpstashRestGuard({now:()=>clock,log:vi.fn(),fetchImpl:async()=>++n<=2?Response.json({error:'quota exceeded'}):Response.json({result:[]})});const old=await g.transport(env.UPSTASH_REDIS_REST_URL);await readUpstashReply(await g.transport(env.UPSTASH_REDIS_REST_URL));clock+=3600001;const recovery=await g.transport(env.UPSTASH_REDIS_REST_URL);await readUpstashReply(old);await readUpstashReply(recovery);expect(g.status()).toMatchObject({reason:'quota',pausedMs:3600000,recoveryProbe:false});});

it('meters commands per UTC day by key source and stops only background work at the budget',async()=>{
 let clock=Date.parse('2026-12-14T23:59:00Z');const log=vi.fn();
 const g=createUpstashRestGuard({now:()=>clock,log,env:{HAFIZE_UPSTASH_DAILY_BUDGET:'100'},fetchImpl:async()=>Response.json({result:'OK'})});
 const send=(body:unknown,url='https://example.upstash.io/')=>g.transport(url,{method:'POST',body:JSON.stringify(body)}).then(r=>readUpstashReply(r));
 for(let i=0;i<79;i++)await send(['GET','hafize:avatar:abc']);
 await send(['HMGET','hafize:schedules:v1:{x}','a']);await send(['EVAL','return 1',1,'hafize:schedules:v1:{x}']);
 expect(g.status().daily).toMatchObject({day:'2026-12-14',commands:81,budget:100,overBudget:false,bySource:{avatar:79,schedules:2}});
 expect(log).toHaveBeenCalledWith(expect.stringContaining('hafize.upstash.daily_budget'));
 expect(JSON.stringify(log.mock.calls)).not.toContain('abc');
 expect(g.backgroundAllowed()).toBe(true);
 for(let i=0;i<19;i++)await send(['SET','no-prefix','v']);
 expect(g.status().daily.overBudget).toBe(true);expect(g.status().daily.bySource.other).toBe(19);
 expect(g.backgroundAllowed()).toBe(false);
 expect((await send(['GET','hafize:accounts:x'])).data).toEqual({result:'OK'});
 clock=Date.parse('2026-12-15T00:00:01Z');
 expect(g.status().daily).toMatchObject({day:'2026-12-15',commands:0,overBudget:false});
 expect(g.backgroundAllowed()).toBe(true);
});
it('ignores an invalid budget and keeps the default',()=>{
 expect(createUpstashRestGuard({env:{HAFIZE_UPSTASH_DAILY_BUDGET:'5'}}).status().daily.budget).toBe(12000);
 expect(createUpstashRestGuard({env:{}}).status().daily.budget).toBe(12000);
});

it('preserves dispatch counts across process-like restart and shares same-disk ledgers without additional provider calls',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-quota-'));const path=join(dir,'usage.sqlite');
 let first=openUpstashUsageLedger(path),second:ReturnType<typeof openUpstashUsageLedger>|undefined;
 let clock=Date.parse('2026-12-30T12:00:00Z');const fetchImpl=vi.fn(async()=>Response.json({result:'OK'}));
 const make=(ledger:ReturnType<typeof openUpstashUsageLedger>)=>createUpstashRestGuard({ledger,now:()=>clock,fetchImpl,log:vi.fn(),env:{HAFIZE_UPSTASH_DAILY_BUDGET:'100'}});
 try{
   const a=make(first);first.record('2026-12-30','avatar',99);
   await a.transport(env.UPSTASH_REDIS_REST_URL,{method:'POST',body:JSON.stringify(['GET','hafize:avatar:private-id'])});
   expect(a.backgroundAllowed()).toBe(false);first.close();
   second=openUpstashUsageLedger(path);const b=make(second);
   expect(b.status().daily).toMatchObject({commands:100,persistence:'same-disk',bySource:{avatar:100}});
   expect(b.backgroundAllowed()).toBe(false);
   clock=Date.parse('2026-12-31T00:00:00Z');
   expect(b.status().daily.commands).toBe(0);expect(b.status().monthly.commands).toBe(100);
   second.record('2026-12-31','unexpected-private-prefix',379900);
   expect(b.status().monthly).toMatchObject({commands:380000,overBudget:true});expect(b.backgroundAllowed()).toBe(false);
   clock=Date.parse('2027-01-01T00:00:00Z');expect(b.status().monthly.commands).toBe(0);expect(b.backgroundAllowed()).toBe(true);
   expect(fetchImpl).toHaveBeenCalledTimes(1);
 }finally{try{first.close();}catch{}second?.close();rmSync(dir,{recursive:true,force:true});}
});
it('pauses background on a broken ledger while foreground remains subject to actual provider pressure',async()=>{
 const fetchImpl=vi.fn(async()=>Response.json({result:'OK'}));
 const g=createUpstashRestGuard({fetchImpl,ledger:{record(){throw Error('disk');},read(){return {commands:0,monthCommands:0,bySource:{}};}}});
 await g.transport(env.UPSTASH_REDIS_REST_URL,{method:'POST',body:'["GET","x"]'});
 expect(g.status().daily).toMatchObject({persistence:'unavailable',overBudget:true});
 expect(g.backgroundAllowed()).toBe(false);expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('uses one quota snapshot for both windows and one read per background decision',()=>{
 const read=vi.fn()
   .mockReturnValueOnce({commands:90,monthCommands:379999,bySource:{avatar:90}})
   .mockReturnValueOnce({commands:100,monthCommands:380000,bySource:{avatar:100}});
 const g=createUpstashRestGuard({now:()=>Date.parse('2026-12-31T23:59:59Z'),env:{HAFIZE_UPSTASH_DAILY_BUDGET:'100'},ledger:{record:vi.fn(),read}});
 expect(g.status()).toMatchObject({daily:{day:'2026-12-31',commands:90,overBudget:false},monthly:{month:'2026-12',commands:379999,overBudget:false}});
 expect(read).toHaveBeenCalledTimes(1);
 expect(g.backgroundAllowed()).toBe(false);
 expect(read).toHaveBeenCalledTimes(2);
});
it('fails closed for inconsistent or unsafe persisted totals',()=>{
 for(const totals of [{commands:100,monthCommands:99},{commands:-1,monthCommands:0},{commands:1,monthCommands:Number.MAX_SAFE_INTEGER+1}]){
   const g=createUpstashRestGuard({ledger:{record:vi.fn(),read:()=>({...totals,bySource:{}})}});
   expect(g.status()).toMatchObject({daily:{persistence:'unavailable',overBudget:true},monthly:{persistence:'unavailable',overBudget:true}});
   expect(g.backgroundAllowed()).toBe(false);
 }
});
it('keeps previous-day sources out of daily breakdown while retaining their monthly counts',()=>{
 const ledger=openUpstashUsageLedger(':memory:');
 try{
   ledger.record('2026-12-30','avatar',50);ledger.record('2026-12-31','chat',2);
   ledger.record('2027-01-01','agent',4);
   expect(ledger.read('2026-12-31')).toEqual({commands:2,monthCommands:52,bySource:{chat:2}});
   expect(ledger.read('2027-01-01')).toEqual({commands:4,monthCommands:4,bySource:{agent:4}});
 }finally{ledger.close();}
});


it('keeps the two Redis account circuits independent',async()=>{
 const primaryFetch=vi.fn(async()=>Response.json({error:'ERR max requests limit exceeded'},{status:400}));
 const secondaryFetch=vi.fn(async()=>Response.json({result:'OK'}));
 const primary=createUpstashRestGuard({fetchImpl:primaryFetch});
 const secondary=createUpstashRestGuard({fetchImpl:secondaryFetch,env:{...env,UPSTASH_REDIS_REST_URL:'https://secondary.upstash.io'}});
 await readUpstashReply(await primary.transport(env.UPSTASH_REDIS_REST_URL,{method:'POST',body:'["GET","hafize:documents:x"]'}));
 await readUpstashReply(await secondary.transport('https://secondary.upstash.io',{method:'POST',body:'["GET","hafize:documents:x"]'}));
 expect(primary.status()).toMatchObject({reason:'quota',quotaKind:'commands'});
 expect(secondary.status()).toMatchObject({reason:null});
 expect(primaryFetch).toHaveBeenCalledTimes(1);
 expect(secondaryFetch).toHaveBeenCalledTimes(1);
});
