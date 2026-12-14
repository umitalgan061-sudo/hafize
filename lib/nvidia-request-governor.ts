/** Process-local, credential-scoped provider observation. No content, keys or URLs retained.
 * Foreground requests keep existing circuit-breaker semantics; only lab traffic
 * yields to observed provider pressure. Provider trial limits are not inferred. */
export function createNvidiaRequestGovernor({fetchImpl=globalThis.fetch,now=Date.now}={}){
 let foreground=0,background=0,attempts=0,throttles=0,failures=0,pauseUntil=0;
 function official(input:RequestInfo|URL){try{const url=new URL(input instanceof Request?input.url:String(input));return url.protocol==='https:'&&['integrate.api.nvidia.com','ai.api.nvidia.com'].includes(url.hostname)&&!url.port&&!url.username&&!url.password;}catch{return false;}}
 function observe(response:Response){if(!response.ok)failures++;if([401,402,429].includes(response.status)){throttles++;const raw=response.headers.get('retry-after')||'';const retry=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now();const minimum=response.status===402?3600000:response.status===401?600000:60000;pauseUntil=Math.max(pauseUntil,now()+Math.max(minimum,Number.isFinite(retry)?Math.min(retry,3600000):0));}}
 const status=()=>({foreground,background,attempts,throttles,failures,backgroundPausedMs:Math.max(0,pauseUntil-now())});
 function transport(lane:'foreground'|'background'):typeof fetch{return async(input,init)=>{
  if(!official(input))return fetchImpl(input,init);
  init?.signal?.throwIfAborted();
  if(lane==='background'&&(foreground>0||background>0||pauseUntil>now()))return new Response(null,{status:429,headers:{'retry-after':String(Math.ceil(Math.max(60000,pauseUntil-now())/1000))}});
  if(lane==='foreground')foreground++;else background++;attempts++;
  try{const response=await fetchImpl(input,init);observe(response);return response;}catch(error){if(!init?.signal?.aborted)failures++;throw error;}finally{if(lane==='foreground')foreground--;else background--;}
 };}
 return {transport,status};
}
