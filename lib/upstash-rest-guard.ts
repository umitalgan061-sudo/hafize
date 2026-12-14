/** One process-local circuit for the configured Upstash REST connection.
 * Only explicit provider pressure opens the circuit. Never cache data or
 * synthesize successful writes, and never retry an ambiguous mutation. */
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
 const observe=observers.get(response);observers.delete(response);observe?.(pressure,Boolean(data&&typeof data==='object'&&!data.error&&Object.hasOwn(data,'result')));
 return {data,pressure};
}
export function createUpstashRestGuard({fetchImpl=globalThis.fetch,now=Date.now,log=console.info}={}){
 let until=0,reason:Pressure|null=null,attempts=0,blocked=0,events=0,recoveryProbe=false;
 const status=()=>({reason,pausedMs:Math.max(0,until-now()),attempts,blocked,pressureEvents:events,recoveryProbe});
 function official(input:RequestInfo|URL){try{const u=new URL(input instanceof Request?input.url:String(input));return u.protocol==='https:'&&/^[a-z0-9-]+\.upstash\.io$/i.test(u.hostname)&&!u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}}
 const denied=()=>Response.json({error:reason==='quota'?'quota exceeded':reason==='auth'?'authentication rejected':'rate limited'},{status:reason==='quota'?402:reason==='auth'?403:429});
 const transport:typeof fetch=async(input,init)=>{
  if(!official(input))return fetchImpl(input,init);
  init?.signal?.throwIfAborted();
  if(until>now()||recoveryProbe){blocked++;return denied();}
  const recovering=Boolean(reason);if(recovering)recoveryProbe=true;
  attempts++;
  try{
   const response=await fetchImpl(input,init);
   observers.set(response,(pressure,valid)=>{
    if(recovering)recoveryProbe=false;
    if(pressure){
     const old=reason;reason=pressure;events++;
     const raw=response.headers.get('retry-after')||'';const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now();
     until=Math.max(until,now()+Math.max(pressure==='quota'?3600000:pressure==='auth'?900000:60000,Number.isFinite(retry)?Math.min(retry,3600000):0));
     if(old!==pressure||recovering)log(JSON.stringify({event:'hafize.upstash.pressure',reason:pressure,retryInMs:until-now()}));
    }else if(recovering&&response.ok&&valid){reason=null;until=0;log(JSON.stringify({event:'hafize.upstash.recovered'}));}
    else if(recovering){until=now()+60000;}
   });
   return response;
  }catch(error){if(recovering){recoveryProbe=false;until=now()+60000;}throw error;}
 };
 return {transport,status};
}
