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
const realWait=(ms:number,signal?:AbortSignal|null)=>new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);const abort=()=>{clearTimeout(timer);reject(signal?.reason??new Error('aborted'));};signal?.addEventListener('abort',abort,{once:true});});
export function createNvidiaRequestGovernor({fetchImpl=globalThis.fetch,now=Date.now,rpm=DEFAULT_NVIDIA_RPM,wait=realWait}:{fetchImpl?:typeof fetch;now?:()=>number;rpm?:number;wait?:(ms:number,signal?:AbortSignal|null)=>Promise<void>}={}){
 // Sliding one-minute window of requests sent to NVIDIA with this key (timestamps only).
 const sent:number[]=[];let paced=0;
 const recent=()=>{const edge=now()-60000;while(sent.length&&sent[0]!<=edge)sent.shift();return sent.length;};
 const slotInMs=()=>recent()<rpm?0:Math.max(1,sent[0]!+60000-now());
 let foreground=0,background=0,foregroundStreams=0,backgroundStreams=0,attempts=0,throttles=0,failures=0,deferred=0,pauseUntil=0;
 function official(input:RequestInfo|URL){try{const url=new URL(input instanceof Request?input.url:String(input));return url.protocol==='https:'&&['integrate.api.nvidia.com','ai.api.nvidia.com'].includes(url.hostname)&&!url.port&&!url.username&&!url.password;}catch{return false;}}
 function observe(response:Response){if(!response.ok)failures++;if([401,402,429].includes(response.status)){throttles++;const raw=response.headers.get('retry-after')||'';const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now();const minimum=response.status===402?3600000:response.status===401?600000:60000;pauseUntil=Math.max(pauseUntil,now()+Math.max(minimum,Number.isFinite(retry)?Math.min(retry,3600000):0));}}
 const status=()=>({rpmLimit:rpm,lastMinute:recent(),paced,foreground:foreground+foregroundStreams,background:background+backgroundStreams,foregroundStreams,backgroundStreams,attempts,throttles,failures,deferred,backgroundPausedMs:Math.max(0,pauseUntil-now())});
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
  if(lane==='foreground'){
   let waitMs=slotInMs();
   if(waitMs>NVIDIA_FOREGROUND_MAX_WAIT_MS)return defer(waitMs);
   while(waitMs>0){paced++;await wait(waitMs,signal);signal?.throwIfAborted();waitMs=slotInMs();if(waitMs>NVIDIA_FOREGROUND_MAX_WAIT_MS)return defer(waitMs);}
  }
  sent.push(now());
  if(lane==='foreground')foreground++;else background++;attempts++;
  try{const response=await fetchImpl(input,init);observe(response);return trackStream(response,lane,signal);}catch(error){if(!signal?.aborted)failures++;throw error;}finally{if(lane==='foreground')foreground--;else background--;}
 };}
 return {transport,status};
}
