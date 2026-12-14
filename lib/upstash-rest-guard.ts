/** One process-local circuit for the configured Upstash REST connection.
 * Explicit provider pressure opens the circuit. Never synthesize successful writes. */
type Pressure='quota'|'auth'|'rate_limit';
const observers=new WeakMap<Response,(pressure:Pressure|null,valid:boolean)=>void>();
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
 const pressure=upstashPressure(response.status,data);
 const observe=observers.get(response);observers.delete(response);observe?.(pressure,Boolean(response.ok&&data&&typeof data==='object'&&!data.error&&Object.hasOwn(data,'result')));
 return {data,pressure};
}
const PROBE_LEASE_MS=30000,RECOVERY_RETRY_MS=60000;
const severity:Record<Pressure,number>={rate_limit:1,auth:2,quota:3};
export function createUpstashRestGuard({fetchImpl=globalThis.fetch,now=Date.now,log=console.info}={}){
 let until=0,reason:Pressure|null=null,attempts=0,blocked=0,events=0,epoch=0;
 let probe:{id:number;expires:number}|null=null,expiredProbes=0;
 function expireProbe(){if(probe&&probe.expires<=now()){probe=null;epoch++;expiredProbes++;until=Math.max(until,now()+RECOVERY_RETRY_MS);}}
 const status=()=>{expireProbe();return {reason,pausedMs:Math.max(0,until-now()),attempts,blocked,pressureEvents:events,recoveryProbe:Boolean(probe),expiredProbes};};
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
  try{
   // The recovery request is bounded even if a caller omitted a timeout.
   const signal=recovering?(callerSignal?AbortSignal.any([callerSignal,AbortSignal.timeout(PROBE_LEASE_MS)]):AbortSignal.timeout(PROBE_LEASE_MS)):callerSignal;
   const response=await fetchImpl(input,{...init,signal});
   observers.set(response,(pressure,valid)=>{
    expireProbe();
    const ownsProbe=recovering&&probe?.id===id;
    if(ownsProbe)probe=null;
    // Do not allow a stale successful response to clear more recent pressure.
    if(pressure){
     const old=reason;events++;epoch++;
     if(!reason||severity[pressure]>=severity[reason])reason=pressure;
     const raw=response.headers.get('retry-after')||'';const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now();
     until=Math.max(until,now()+Math.max(pressure==='quota'?3600000:pressure==='auth'?900000:60000,Number.isFinite(retry)?Math.min(retry,3600000):0));
     if(old!==reason||ownsProbe)log(JSON.stringify({event:'hafize.upstash.pressure',reason,retryInMs:until-now()}));
    }else if(ownsProbe&&id===epoch&&valid){reason=null;until=0;log(JSON.stringify({event:'hafize.upstash.recovered'}));}
    else if(ownsProbe){until=Math.max(until,now()+RECOVERY_RETRY_MS);}
   });
   return response;
  }catch(error){if(recovering&&probe?.id===id){probe=null;until=Math.max(until,now()+RECOVERY_RETRY_MS);}throw error;}
 };
 return {transport,status};
}

declare global { var __HAFIZE_UPSTASH_GUARD__: ReturnType<typeof createUpstashRestGuard> | undefined; }
/** One circuit per process, shared by the production guard (loaded with --import before
 * server.ts) and the server. Without it account audit writes bypassed quota pauses. */
export function sharedUpstashRestGuard(){
 return globalThis.__HAFIZE_UPSTASH_GUARD__??=createUpstashRestGuard({fetchImpl:(input,init)=>globalThis.fetch(input,init)});
}
