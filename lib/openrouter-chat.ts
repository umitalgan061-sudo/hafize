import {NEMOTRON_ULTRA} from './model-ids.ts';
import {waitForFirstVoiceText} from './voice-first-text.ts';

export const OPENROUTER_FREE_MODEL = `${NEMOTRON_ULTRA}:free` as const;
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
type Env = Record<string, unknown>;
type Message = {role:string;content:string};
type Payload = {messages?:unknown;stream?:unknown;max_tokens?:unknown;temperature?:unknown;top_p?:unknown;tools?:unknown;tool_choice?:unknown};

export function createOpenRouterChat({env=process.env,fetchImpl=globalThis.fetch,now=Date.now}:{env?:Env;fetchImpl?:typeof fetch;now?:()=>number}={}) {
  const key=String(env.OPENROUTER_API_KEY??'').trim();
  const requested=String(env.OPENROUTER_MODEL??'').trim();
  const configured=Boolean(key && requested===OPENROUTER_FREE_MODEL);
  let attempts:number[]=[];
  let retryAt=0, active=0, successes=0, failures=0, lastStatus:number|null=null, lastSuccessAt:number|null=null, probeStatus='not_run';
  function prune(t:number){attempts=attempts.filter(a=>a>t-86400000);}
  function eligible(p:Payload):p is Payload & {messages:Message[]} {
    return p.stream===true && !p.tools && !p.tool_choice && Array.isArray(p.messages) && p.messages.length>0 && p.messages.length<=100 && p.messages.every(m=>m && ['system','user','assistant'].includes(m.role) && typeof m.content==='string') && p.messages.reduce((n,m)=>n+m.content.length,0)<=48000;
  }
  async function open(p:Payload,signal:AbortSignal):Promise<Response|null>{
    signal.throwIfAborted();
    const t=now();prune(t);
    if(!configured||!eligible(p)||active>=1||t<retryAt||attempts.length>=40||attempts.filter(a=>a>t-60000).length>=10)return null;
    attempts.push(t);active++;
    const first=new AbortController();
    const timer=setTimeout(()=>first.abort(),12000);
    const total=AbortSignal.timeout(90000);
    const combined=AbortSignal.any([signal,first.signal,total]);
    let transferred=false;
    try{
      const tokens=typeof p.max_tokens==='number'&&Number.isFinite(p.max_tokens)?Math.floor(p.max_tokens):1024;
      const res=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({
        model:OPENROUTER_FREE_MODEL,stream:true,messages:p.messages.map(({role,content})=>({role,content})),max_tokens:Math.min(4096,Math.max(1,tokens)),
        provider:{max_price:{prompt:0,completion:0},only:['nvidia'],data_collection:'deny'},
        ...(typeof p.temperature==='number'?{temperature:p.temperature}:{}),...(typeof p.top_p==='number'?{top_p:p.top_p}:{})
      })});
      lastStatus=res.status;
      if(!res.ok||!res.headers.get('content-type')?.includes('text/event-stream')){
        const raw=res.headers.get('retry-after');const seconds=raw===null?NaN:Number(raw);
        const delay=Number.isFinite(seconds)&&seconds>=0?seconds*1000:raw?Date.parse(raw)-now():NaN;
        retryAt=now()+Math.min(3600000,Math.max(res.status===401||res.status===403||res.status===402?300000:30000,Number.isFinite(delay)?delay:0));
        void res.body?.cancel().catch(()=>{});failures++;return null;
      }
      const verified=await waitForFirstVoiceText(res,combined,OPENROUTER_FREE_MODEL);
      const reader=verified.body!.getReader();
      let released=false;
      const release=()=>{if(released)return;released=true;active--;combined.removeEventListener('abort',onAbort);try{reader.releaseLock();}catch{}};
      const onAbort=()=>{void reader.cancel(combined.reason).catch(()=>{}).finally(release);};
      combined.addEventListener('abort',onAbort,{once:true});
      const stream=new ReadableStream<Uint8Array>({
        async pull(controller){try{const next=await reader.read();if(next.done){release();controller.close();}else controller.enqueue(next.value);}catch(e){release();controller.error(e);}},
        async cancel(reason){try{await reader.cancel(reason);}finally{release();}}
      });
      transferred=true;successes++;lastSuccessAt=now();
      console.info('hafize.openrouter_chat first_text',OPENROUTER_FREE_MODEL,Math.max(0,now()-t));
      return new Response(stream,{status:200,headers:{'Content-Type':'text/event-stream'}});
    }catch(e){if(signal.aborted)throw e;failures++;retryAt=now()+30000;console.warn('hafize.openrouter_chat no_first_text');return null;}
    finally{clearTimeout(timer);if(!transferred)active--;}
  }
  async function probe(){
    if(!configured||probeStatus!=='not_run')return;
    probeStatus='running';
    try{
      const res=await open({stream:true,messages:[{role:'user',content:'Reply with OK only.'}],max_tokens:128},AbortSignal.timeout(20000));
      if(!res){probeStatus='failed';return;}
      await res.body?.cancel();probeStatus='verified_first_text';
    }catch{probeStatus='failed';}
    console.info('hafize.openrouter_probe',probeStatus,lastStatus);
  }
  return {open,probe,status:()=>{prune(now());return {configured,configurationInvalid:Boolean(key)&&!configured,model:configured?OPENROUTER_FREE_MODEL:null,active,attemptsLast24h:attempts.length,limitLast24h:40,verifiedFirstTextCount:successes,preOutputFailureCount:failures,coolingDown:now()<retryAt,lastStatus,lastFirstTextAt:lastSuccessAt===null?null:new Date(lastSuccessAt).toISOString(),probeStatus};}};
}
