import {resolve} from 'node:path';
import {openUpstashUsageLedger,type UpstashUsageLedger} from './upstash-usage-ledger.ts';
/** One process-local circuit for the configured Upstash REST connection.
 * Explicit provider pressure opens the circuit. Never synthesize successful writes. */
type Pressure='quota'|'auth'|'rate_limit';
type QuotaKind='commands'|'storage'|'unknown';
const observers=new WeakMap<Response,(pressure:Pressure|null,valid:boolean,quotaKind:QuotaKind|null)=>void>();
export function upstashQuotaKind(status:number,data:unknown):QuotaKind|null{
 const msg=typeof (data as {error?:unknown}|null)?.error==='string'?String((data as {error:string}).error).slice(0,512).toLowerCase():'';
 if(/max (?:daily )?requests? limit exceeded|monthly (?:request|command) limit|monthly.*commands?/i.test(msg))return 'commands';
 if(/(?:db|database|storage|capacity).*(?:quota|capacity) exceeded|(?:storage|data size).*quota exceeded/i.test(msg))return 'storage';
 if(status===402||/quota exceeded/i.test(msg))return 'unknown';
 return null;
}
export function upstashPressure(status:number,data:unknown):Pressure|null{
 const msg=typeof (data as {error?:unknown}|null)?.error==='string'?String((data as {error:string}).error).slice(0,512):'';
 if(status===402||/max (?:daily )?requests? limit exceeded|quota exceeded|monthly (?:request|command) limit/i.test(msg))return 'quota';
 if(status===401||status===403)return 'auth';
 if(status===429)return 'rate_limit';
 return null;
}
export async function readUpstashReply(response:Response){
 let data=null;
 try{data=await response.json();}catch{}
 const pressure=upstashPressure(response.status,data),quotaKind=pressure==='quota'?upstashQuotaKind(response.status,data):null;
 const observe=observers.get(response);observers.delete(response);observe?.(pressure,Boolean(response.ok&&data&&typeof data==='object'&&!data.error&&Object.hasOwn(data,'result')),quotaKind);
 return {data,pressure,quotaKind};
}
const PROBE_LEASE_MS=30000,RECOVERY_RETRY_MS=60000;
/** Upstash Free allows a finite monthly command allowance. The meter includes EVAL internals,
 * so budget decisions are based on estimated billable commands, not REST HTTP dispatches. */
export const DEFAULT_DAILY_COMMAND_BUDGET=12000;
export const DEFAULT_MONTHLY_BACKGROUND_BUDGET=380000;
const MAX_SOURCES=16;
/** Fixed, bounded labels from the key prefix (\`hafize:<source>:...\`). Never logs keys or values. */
function luaBillableCommands(script:string,keyCount:number):number{
 const calls=[...script.matchAll(/\bredis\.(?:call|pcall)\s*\(/g)];
 if(!calls.length)return 1;
 let commands=1+calls.length; // EVAL itself plus each explicit Redis call.
 const loop=/\bfor\s+[A-Za-z_]\w*\s*=\s*(\d+)\s*,\s*#KEYS\s+do([\s\S]*?)\bend\b/g;
 for(const match of script.matchAll(loop)){
  const first=Number(match[1]);
  const repeated=[...match[2]!.matchAll(/\bredis\.(?:call|pcall)\s*\(/g)].length;
  if(Number.isInteger(first)&&repeated>0){
   commands+=repeated*Math.max(0,keyCount-first);
  }
 }
 return commands;
}
function commandBillableCount(command:unknown[]):number{
 const name=String(command[0]??'').toUpperCase();
 if(!['EVAL','EVALSHA','EVAL_RO','EVALSHA_RO'].includes(name))return 1;
 const script=typeof command[1]==='string'?command[1]:'';
 const rawKeys=Number(command[2]),keyCount=Number.isSafeInteger(rawKeys)&&rawKeys>=0?rawKeys:0;
 return luaBillableCommands(script,keyCount);
}
export function upstashCommandSource(body:unknown):{source:string;commands:number}{
 let args:unknown=null;
 if(typeof body==='string'&&body.length<=1_000_000){try{args=JSON.parse(body);}catch{}}
 const list=Array.isArray(args)&&args.length&&args.every(Array.isArray)?args as unknown[][]:Array.isArray(args)?[args]:[];
 let source='other',commands=0;
 for(const command of list){
  commands+=commandBillableCount(command);
  for(const part of command){if(typeof part!=='string')continue;const m=/^hafize:([a-z][a-z-]{0,23}):/.exec(part);if(m){source=m[1]!;break;}}
  if(source!=='other')continue;
 }
 return {source,commands:Math.max(1,commands)};
}
function dailyBudget(env:Record<string,string|undefined>){const n=Number(env.HAFIZE_UPSTASH_DAILY_BUDGET);return Number.isInteger(n)&&n>=100&&n<=1_000_000?n:DEFAULT_DAILY_COMMAND_BUDGET;}
const severity:Record<Pressure,number>={rate_limit:1,auth:2,quota:3};
export function createUpstashRestGuard({fetchImpl=globalThis.fetch,now=Date.now,log=console.info,env=process.env as Record<string,string|undefined>,ledger}:{fetchImpl?:typeof fetch;now?:()=>number;log?:(line:string)=>void;env?:Record<string,string|undefined>;ledger?:UpstashUsageLedger|null}={}){
 const budget=dailyBudget(env),monthlyBudget=DEFAULT_MONTHLY_BACKGROUND_BUDGET;
 let day='',month='',dayCommands=0,monthCommands=0,warned=false,bySource=new Map<string,number>();
 let ledgerFailed=ledger===null;
 function rollDay(){const today=new Date(now()).toISOString().slice(0,10);if(today.slice(0,7)!==month){month=today.slice(0,7);monthCommands=0;}if(today!==day){day=today;dayCommands=0;warned=false;bySource=new Map();}}
 function meter(body:unknown){
  rollDay();const usage=upstashCommandSource(body);dayCommands+=usage.commands;monthCommands+=usage.commands;
  if(ledger){try{ledger.record(day,usage.source,usage.commands);}catch{ledgerFailed=true;}}
  // Failure stays latched for this process: a later write cannot restore a lost count.
  const label=bySource.has(usage.source)||bySource.size<MAX_SOURCES?usage.source:'other';bySource.set(label,(bySource.get(label)??0)+usage.commands);
  if(!warned){const snapshot=daily(measured());if(snapshot.commands>=budget*0.8){warned=true;log(JSON.stringify({event:'hafize.upstash.daily_budget',used:snapshot.commands,budget,unit:'estimated_billable_commands'}));}}
  return usage;
 }
 const measured=()=>{
  rollDay();const window={day,month};
  if(ledger&&!ledgerFailed){try{
   const reading=ledger.read(window.day);
   if(!Number.isSafeInteger(reading.commands)||!Number.isSafeInteger(reading.monthCommands)||reading.commands<0||reading.monthCommands<reading.commands)throw Error('UPSTASH_LEDGER_TOTAL');
   return {...reading,...window,persistence:'same-disk' as const};
  }catch{ledgerFailed=true;}}
  return {...window,commands:dayCommands,monthCommands,bySource:Object.fromEntries([...bySource].sort((a,b)=>b[1]-a[1])),persistence:ledgerFailed?'unavailable' as const:'process' as const};
 };
 const daily=(m:ReturnType<typeof measured>)=>({day:m.day,commands:m.commands,budget,overBudget:m.commands>=budget||m.persistence==='unavailable',bySource:m.bySource,persistence:m.persistence});
 const monthly=(m:ReturnType<typeof measured>)=>({month:m.month,commands:m.monthCommands,budget:monthlyBudget,overBudget:m.monthCommands>=monthlyBudget||m.persistence==='unavailable',persistence:m.persistence});
 /** Background ticks (schedules, watches) may run only while not paused and under today's budget.
  * Interactive requests are never refused by the budget: they fail only on real provider pressure. */
 const backgroundAllowed=()=>{expireProbe();if(until>now()||probe)return false;const m=measured();return !daily(m).overBudget&&!monthly(m).overBudget;};
 let until=0,reason:Pressure|null=null,quotaKind:QuotaKind|null=null,attempts=0,blocked=0,events=0,epoch=0;
 let probe:{id:number;expires:number}|null=null,expiredProbes=0;
 function expireProbe(){if(probe&&probe.expires<=now()){probe=null;epoch++;expiredProbes++;until=Math.max(until,now()+RECOVERY_RETRY_MS);}}
 const status=()=>{expireProbe();const m=measured();return {reason,quotaKind,pausedMs:Math.max(0,until-now()),attempts,blocked,pressureEvents:events,recoveryProbe:Boolean(probe),expiredProbes,daily:daily(m),monthly:monthly(m)};};
 function official(input:RequestInfo|URL){try{const u=new URL(input instanceof Request?input.url:String(input));return u.protocol==='https:'&&/^[a-z0-9-]+\.upstash\.io$/i.test(u.hostname)&&!u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}}
 const denied=()=>Response.json({error:reason==='quota'?'quota exceeded':reason==='auth'?'authentication rejected':'rate limited'},{status:reason==='quota'?402:reason==='auth'?403:429,headers:{'retry-after':String(Math.max(1,Math.ceil(Math.max(until-now(),probe?probe.expires-now():0)/1000)))}});
 const transport:typeof fetch=async(input,init)=>{
  if(!official(input))return fetchImpl(input,init);
  const callerSignal=init?.signal??(input instanceof Request?input.signal:undefined);callerSignal?.throwIfAborted();
  expireProbe();
  if(until>now()||probe){blocked++;return denied();}
  const recovering=Boolean(reason),id=recovering?++epoch:epoch;
  if(recovering)probe={id,expires:now()+PROBE_LEASE_MS};
  attempts++;
  const commandInfo=meter(init?.body);
  try{
   // The recovery request is bounded even if a caller omitted a timeout.
   const signal=recovering?(callerSignal?AbortSignal.any([callerSignal,AbortSignal.timeout(PROBE_LEASE_MS)]):AbortSignal.timeout(PROBE_LEASE_MS)):callerSignal;
   const response=await fetchImpl(input,{...init,signal});
   observers.set(response,(pressure,valid,observedQuotaKind)=>{
    expireProbe();
    const ownsProbe=recovering&&probe?.id===id;
    if(ownsProbe)probe=null;
    // Do not allow a stale successful response to clear more recent pressure.
    if(pressure){
     const old=reason;events++;epoch++;
     if(!reason||severity[pressure]>=severity[reason])reason=pressure;
     if(pressure==='quota')quotaKind=observedQuotaKind??'unknown';else quotaKind=null;
     const raw=response.headers.get('retry-after')||'';const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now();
     until=Math.max(until,now()+Math.max(pressure==='quota'?3600000:pressure==='auth'?900000:60000,Number.isFinite(retry)?Math.min(retry,3600000):0));
     if(old!==reason||ownsProbe)log(JSON.stringify({event:'hafize.upstash.pressure',reason,quotaKind,source:commandInfo.source,estimatedBillableCommands:commandInfo.commands,monthCommands:measured().monthCommands,retryInMs:until-now()}));
    }else if(ownsProbe&&id===epoch&&valid){reason=null;quotaKind=null;until=0;log(JSON.stringify({event:'hafize.upstash.recovered'}));}
    else if(ownsProbe){until=Math.max(until,now()+RECOVERY_RETRY_MS);}
   });
   return response;
  }catch(error){if(recovering&&probe?.id===id){probe=null;until=Math.max(until,now()+RECOVERY_RETRY_MS);}throw error;}
 };
 return {transport,status,backgroundAllowed};
}

declare global { var __HAFIZE_UPSTASH_GUARD__: ReturnType<typeof createUpstashRestGuard> | undefined; var __HAFIZE_UPSTASH_SECONDARY_GUARD__: ReturnType<typeof createUpstashRestGuard> | undefined; }
/** One circuit per process, shared by the production guard (loaded with --import before
 * server.ts) and the server. Without it account audit writes bypassed quota pauses. */
export function sharedUpstashRestGuard(){
 if(globalThis.__HAFIZE_UPSTASH_GUARD__)return globalThis.__HAFIZE_UPSTASH_GUARD__;
 let ledger:UpstashUsageLedger|null|undefined;
 if(process.env.UPSTASH_REDIS_REST_URL&&process.env.UPSTASH_REDIS_REST_TOKEN){
   try{ledger=openUpstashUsageLedger(resolve(process.env.HAFIZE_DATA_DIR||'data','upstash-usage.sqlite'));}catch{ledger=null;}
 }
 return globalThis.__HAFIZE_UPSTASH_GUARD__=createUpstashRestGuard({fetchImpl:(input,init)=>globalThis.fetch(input,init),ledger});
}


/** An independent circuit and usage ledger for the second Upstash account.
 * Provider pressure on Redis #1 must never pause Redis #2 (or vice versa). */
export function sharedSecondaryUpstashRestGuard(){
 if(globalThis.__HAFIZE_UPSTASH_SECONDARY_GUARD__)return globalThis.__HAFIZE_UPSTASH_SECONDARY_GUARD__;
 const env={
  ...process.env,
  UPSTASH_REDIS_REST_URL:process.env.UPSTASH_REDIS_REST_URL_2,
  UPSTASH_REDIS_REST_TOKEN:process.env.UPSTASH_REDIS_REST_TOKEN_2,
  HAFIZE_UPSTASH_DAILY_BUDGET:process.env.HAFIZE_UPSTASH_SECONDARY_DAILY_BUDGET||process.env.HAFIZE_UPSTASH_DAILY_BUDGET
 };
 let ledger:UpstashUsageLedger|null|undefined;
 if(env.UPSTASH_REDIS_REST_URL&&env.UPSTASH_REDIS_REST_TOKEN){
  try{ledger=openUpstashUsageLedger(resolve(process.env.HAFIZE_DATA_DIR||'data','upstash-usage-secondary.sqlite'));}catch{ledger=null;}
 }
 return globalThis.__HAFIZE_UPSTASH_SECONDARY_GUARD__=createUpstashRestGuard({fetchImpl:(input,init)=>globalThis.fetch(input,init),ledger,env});
}
