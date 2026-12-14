/** Re-tries a failed list load (models, agents) after a Render cold start or a short outage
 * (audit finding 5). Backs off 5/15/30/60 s, waits while the tab is hidden and tries again as
 * soon as it becomes visible. A success resets the back-off. Never retries a successful load. */
export const LIST_RETRY_DELAYS_MS=[5_000,15_000,30_000,60_000] as const;
type Timer=ReturnType<typeof setTimeout>;
export function createListRetry(load:(retry:boolean)=>Promise<boolean>,{
 delays=LIST_RETRY_DELAYS_MS as readonly number[],
 schedule=(fn:()=>void,ms:number)=>setTimeout(fn,ms) as Timer,
 cancel=(t:Timer)=>clearTimeout(t),
 hidden=()=>typeof document!=='undefined'&&document.hidden
}:{delays?:readonly number[];schedule?:(fn:()=>void,ms:number)=>Timer;cancel?:(t:Timer)=>void;hidden?:()=>boolean}={}){
 let failures=0,timer:Timer|null=null,running=false,again=false,waitingForVisible=false;
 async function attempt(retry:boolean){
  // A new request during a load (for example a provider switch) runs once more afterwards.
  if(running){again=true;return;}running=true;
  if(timer){cancel(timer);timer=null;}
  let ok=false;
  try{ok=await load(retry);}catch{ok=false;}finally{running=false;}
  if(again){again=false;return attempt(retry);}
  if(ok){failures=0;waitingForVisible=false;return;}
  const delay=delays[Math.min(failures,delays.length-1)]!;failures++;
  if(hidden()){waitingForVisible=true;return;}
  timer=schedule(()=>{timer=null;if(hidden()){waitingForVisible=true;return;}void attempt(true);},delay);
 }
 return Object.freeze({
  run:()=>attempt(false),
  visible:()=>{if(waitingForVisible&&!hidden()){waitingForVisible=false;void attempt(true);}},
  failures:()=>failures
 });
}
