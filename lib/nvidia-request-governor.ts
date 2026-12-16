/** Credential-scoped process-local NVIDIA pressure. No prompts, credentials or URLs retained.
 * A locally deferred call is NOT a provider failure or a billed request. */
const deferredResponses=new WeakSet<Response>();
export const isLocallyDeferredNvidiaResponse=(response:Response)=>deferredResponses.has(response);
export const NVIDIA_LAB_DEFERRED='MODEL_LAB_FOREGROUND_BUSY';
export const isNvidiaLabDeferred=(error:unknown)=>error instanceof Error&&error.message===NVIDIA_LAB_DEFERRED;
/** NVIDIA's hosted API is not unlimited: requests per minute are capped per key. The default stays
 * under the commonly published free limit; HAFIZE_NVIDIA_RPM can lower or raise it (5..600). */
export const DEFAULT_NVIDIA_RPM=36;
export const NVIDIA_FOREGROUND_MAX_WAIT_MS=8000;
export function nvidiaRpmFromEnv(value:unknown):number{const n=Number(value);return Number.isInteger(n)&&n>=5&&n<=600?n:DEFAULT_NVIDIA_RPM;}
/** The free hosted API may also have daily or credit limits that are not published per key, so
 * background work (model lab, nightly checks, self-improvement) gets a daily allowance per UTC day.
 * A person's own requests are only counted, never stopped by it. Counters live in this process
 * and start again after a restart. HAFIZE_NVIDIA_BACKGROUND_DAILY sets the allowance (100..20000). */
export const DEFAULT_NVIDIA_BACKGROUND_DAILY=2000;
export function nvidiaBackgroundDailyFromEnv(value:unknown):number{const n=Number(value);return Number.isInteger(n)&&n>=100&&n<=20000?n:DEFAULT_NVIDIA_BACKGROUND_DAILY;}
const utcDay=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const msToNextUtcDay=(ms:number)=>{const d=new Date(ms);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+1)-ms;};
const realWait=(ms:number,signal?:AbortSignal|null)=>new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);const abort=()=>{clearTimeout(timer);reject(signal?.reason??new Error('aborted'));};signal?.addEventListener('abort',abort,{once:true});});
export function createNvidiaRequestGovernor({fetchImpl=globalThis.fetch,now=Date.now,rpm=DEFAULT_NVIDIA_RPM,backgroundDaily=DEFAULT_NVIDIA_BACKGROUND_DAILY,wait=realWait}:{fetchImpl?:typeof fetch;now?:()=>number;rpm?:number;backgroundDaily?:number;wait?:(ms:number,signal?:AbortSignal|null)=>Promise<void>}={}){
 let day={date:utcDay(now()),foreground:0,background:0,throttles:0,capped:0};
 const today=()=>{const date=utcDay(now());if(date!==day.date)day={date,foreground:0,background:0,throttles:0,capped:0};return day;};
 // Sliding one-minute window of requests sent to NVIDIA with this key (timestamps only).
 const sent:number[]=[];let paced=0;
 const recent=()=>{const edge=now()-60000;while(sent.length&&sent[0]!<=edge)sent.shift();return sent.length;};
 const slotInMs=()=>recent()<rpm?0:Math.max(1,sent[0]!+60000-now());
 let foreground=0,background=0,foregroundStreams=0,backgroundStreams=0,attempts=0,throttles=0,failures=0,deferred=0,pauseUntil=0;
 function official(input:RequestInfo|URL){try{const url=new URL(input instanceof Request?input.url:String(input));return url.protocol==='https:'&&['integrate.api.nvidia.com','ai.api.nvidia.com'].includes(url.hostname)&&!url.port&&!url.username&&!url.password;}catch{return false;}}
 function observe(response:Response){if(!response.ok)failures++;if([401,402,429].includes(response.status)){throttles++;today().throttles++;const raw=response.headers.get('retry-after')||'';const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now();const minimum=response.status===402?3600000:response.status===401?600000:60000;pauseUntil=Math.max(pauseUntil,now()+Math.max(minimum,Number.isFinite(retry)?Math.min(retry,3600000):0));}}
 const status=()=>({rpmLimit:rpm,lastMinute:recent(),paced,foreground:foreground+foregroundStreams,background:background+backgroundStreams,foregroundStreams,backgroundStreams,attempts,throttles,failures,deferred,backgroundPausedMs:Math.max(0,pauseUntil-now()),daily:(({date,foreground:fg,background:bg,throttles:th,capped})=>({date,foreground:fg,background:bg,throttles:th,backgroundLimit:backgroundDaily,backgroundCapped:capped}))(today())});
 function trackStream(response:Response,lane:'foreground'|'background',signal?:AbortSignal|null){
  if(!response.ok||!response.body||!response.headers.get('content-type')?.toLowerCase().includes('text/event-stream'))return response;
  const reader=response.body.getReader();let released=false;
  if(lane==='foreground')foregroundStreams++;else backgroundStreams++;
  const release=()=>{if(released)return;released=true;signal?.removeEventListener('abort',release);clearTimeout(expiry);if(lane==='foreground')foregroundStreams--;else backgroundStreams--;};
  // Tracking only: expiration never cancels the user's response.
  const expiry=setTimeout(release,300000);expiry.unref?.();
  signal?.addEventListener('abort',release,{once:true});if(signal?.aborted)release();
  const body=new ReadableStream<Uint8Array>({
   async pull(controller){try{const part=await reader.read();if(part.done){release();controller.close();reader.releaseLock();}else controller.enqueue(part.value);}catch(error){release();controller.error(error);try{reader.releaseLock();}catch{}}},
   async cancel(reason){release();try{await reader.cancel(reason);}finally{try{reader.releaseLock();}catch{}}}
  },{highWaterMark:0});
  return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
 }
 function transport(lane:'foreground'|'background'):typeof fetch{return async(input,init)=>{
  if(!official(input))return fetchImpl(input,init);
  const signal=init?.signal??(input instanceof Request?input.signal:undefined);signal?.throwIfAborted();
  const s=status();
  const defer=(retryMs:number)=>{deferred++;const response=new Response(null,{status:429,headers:{'retry-after':String(Math.ceil(retryMs/1000))}});deferredResponses.add(response);return response;};
  // Background work only uses the first half of the minute's budget, so a person never waits on it.
  if(lane==='background'&&(s.foreground>0||s.background>0||pauseUntil>now()||recent()>=Math.floor(rpm/2)))return defer(Math.max(60000,pauseUntil-now()));
  if(lane==='background'&&today().background>=backgroundDaily){day.capped++;return defer(Math.max(60000,msToNextUtcDay(now())));}
  if(lane==='foreground'){
   const deadline=now()+NVIDIA_FOREGROUND_MAX_WAIT_MS;
   let waitMs=slotInMs();
   if(waitMs>NVIDIA_FOREGROUND_MAX_WAIT_MS)return defer(waitMs);
   while(waitMs>0){paced++;await wait(waitMs,signal);signal?.throwIfAborted();waitMs=slotInMs();
    // Concurrent agents may take the available slot before this waiter resumes.
    if(now()+waitMs>deadline)return defer(Math.max(1,waitMs));
   }
  }
  sent.push(now());
  if(lane==='foreground'){foreground++;today().foreground++;}else{background++;today().background++;}attempts++;
  try{const response=await fetchImpl(input,init);observe(response);return trackStream(response,lane,signal);}catch(error){if(!signal?.aborted)failures++;throw error;}finally{if(lane==='foreground')foreground--;else background--;}
 };}
 return {transport,status};
}
