// A transient account-store outage must never become an authenticated session.
export function sessionFailureDelay(status:number,code:unknown,retryAfter:string|null,now=Date.now()):number{
 const raw=retryAfter?.trim()||'';
 const parsed=/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:0;
 const requested=Number.isFinite(parsed)?Math.max(0,Math.min(3600000,parsed)):0;
 const accountUnavailable=code==='ACCOUNT_SESSION_UNAVAILABLE'||code==='ACCOUNT_POLICY_UNAVAILABLE';
 const minimum=accountUnavailable?60000:status===429||status===503?15000:0;
 return Math.max(minimum,requested);
}
export function createSessionFailureGate(now=Date.now){
 let until=0;
 return Object.freeze({
   fail(status:number,code:unknown,retryAfter:string|null){const delay=sessionFailureDelay(status,code,retryAfter,now());until=Math.max(until,now()+delay);},
   remaining(){return Math.max(0,until-now());},
   clear(){until=0;}
 });
}
