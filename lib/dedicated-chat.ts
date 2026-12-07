import {isIP} from 'node:net';
import {waitForFirstVoiceText} from './voice-first-text.ts';
const MODELS=new Set(['hafize-gemma-e4b','hafize-gemma-26b','hafize-gemma-31b','hafize-qwen-80b','openai/gpt-oss-120b']);
// Operator-configured public IPv4 only; never accept private or special-use destinations.
function publicIPv4(host:string){
  if(isIP(host)!==4)return false;
  const [a,b,c]=host.split('.').map(Number);
  return a>0&&a<224&&a!==10&&a!==127&&!(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&(b===168||b===0||b===88||b===2))&&!(a===198&&(b===18||b===19||(b===51&&c===100)))&&!(a===203&&b===0&&c===113);
}
type Env=Record<string,unknown>;
export function createDedicatedChat({env=process.env,fetchImpl=globalThis.fetch,now=Date.now}:{env?:Env;fetchImpl?:typeof fetch;now?:()=>number}={}){
  const requested=env.HAFIZE_DEDICATED_CHAT_ENABLED==='true';
  const MODEL=String(env.HAFIZE_DEDICATED_CHAT_MODEL??'hafize-gemma-26b');
  const raw=String(env.HAFIZE_DEDICATED_CHAT_URL||'').trim(),key=String(env.HAFIZE_DEDICATED_CHAT_KEY||'');
  const amd=MODEL==='openai/gpt-oss-120b';
  const expiry=amd?Date.parse(String(env.HAFIZE_DEDICATED_CHAT_EXPIRES_AT??'')):Infinity;
  const approvedIP=String(env.HAFIZE_DEDICATED_CHAT_AMD_IP??'').trim();
  let base='';
  if(requested&&MODELS.has(MODEL)){try{const url=new URL(raw);
    const approvedHost=amd?publicIPv4(approvedIP)&&url.hostname===approvedIP&&Number.isFinite(expiry):/^[a-z0-9-]+\.hf\.space$/i.test(url.hostname);
    if(url.protocol==='https:'&&approvedHost&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash&&['/','/v1','/v1/'].includes(url.pathname)&&/^[A-Za-z0-9_-]{32,256}$/.test(key))base=url.origin+'/v1';
  }catch{}}
  let retryAt=0,lastSuccessAt=0,active=0,successes=0,failures=0,busy=0;
  const enabled=Boolean(base);
  const available=()=>enabled&&now()<expiry;
  // The Qwen 80B deployment is configured with one llama-server slot.
  // Avoid queuing a second remote request that would expire before its first token.
  const maxConcurrent=MODEL==='hafize-qwen-80b'?1:2;
  function eligible(p:Record<string,unknown>){
    return p.stream===true&&!p.tools&&!p.tool_choice&&Array.isArray(p.messages)&&p.messages.length>0&&p.messages.length<=100&&p.messages.every(m=>m&&['system','user','assistant'].includes(m.role)&&typeof m.content==='string')&&p.messages.reduce((n,m)=>n+m.content.length,0)<=24000;
  }
  async function open(p:Record<string,unknown>,signal:AbortSignal,voice=false):Promise<Response|null>{
    signal.throwIfAborted();
    if(!available()||!eligible(p)||now()<retryAt)return null;
    if(active>=maxConcurrent){busy++;return null;}
    const timeout=new AbortController();
    const timer=setTimeout(()=>timeout.abort(),voice?6000:12000);
    const combined=AbortSignal.any([signal,timeout.signal]);
    const body={model:MODEL,messages:(p.messages as {role:string;content:string}[]).map(({role,content})=>({role,content})),stream:true,...(amd?{reasoning_effort:'low'}:{}),max_tokens:Math.min(voice?384:2048,Math.max(1,Number(p.max_tokens)||512)),...(typeof p.temperature==='number'?{temperature:p.temperature}:{}),...(typeof p.top_p==='number'?{top_p:p.top_p}:{})};
    active++;
    let transferred=false;
    try{
      const res=await fetchImpl(base+'/chat/completions',{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify(body)});
      if(!res.ok||!res.headers.get('content-type')?.includes('text/event-stream')){await res.body?.cancel().catch(()=>{});throw Error('DEDICATED_RESPONSE');}
      const verified=await waitForFirstVoiceText(res,combined,MODEL);
      const reader=verified.body!.getReader();
      let released=false,aborted=false;
      let onAbort=()=>{};
      const release=()=>{if(released)return;released=true;signal.removeEventListener('abort',onAbort);active--;try{reader.releaseLock();}catch{}};
      const stream=new ReadableStream<Uint8Array>({start(controller){onAbort=()=>{aborted=true;try{controller.error(signal.reason);}catch{}void reader.cancel(signal.reason).catch(()=>{}).finally(release);};signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();},async pull(controller){try{const next=await reader.read();if(aborted)return;if(next.done){release();controller.close();}else controller.enqueue(next.value);}catch(e){release();if(!aborted)controller.error(e);}},async cancel(reason){try{await reader.cancel(reason);}finally{release();}}});
      transferred=true;lastSuccessAt=now();successes++;
      return new Response(stream,{status:200,headers:{'Content-Type':'text/event-stream'}});
    }catch(e){if(signal.aborted)throw e;failures++;retryAt=now()+30000;return null;}finally{clearTimeout(timer);if(!transferred)active--;}
  }
  return Object.freeze({open,status:()=>({configured:available(),configurationInvalid:requested&&!enabled,expired:enabled&&now()>=expiry,model:available()?MODEL:null,lastFirstTextAt:lastSuccessAt?new Date(lastSuccessAt).toISOString():null,coolingDown:now()<retryAt,active,maxConcurrent,verifiedFirstTextCount:successes,preOutputFailureCount:failures,busyFallbackCount:busy})});
}
