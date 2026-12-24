import {waitForFirstVoiceText} from './voice-first-text.ts';

type ProviderSpec={
  readonly id:string;readonly label:string;readonly baseUrl:string;readonly keyEnv:string;readonly modelEnv:string;
  readonly defaultModel:string;readonly freeModels:readonly string[];readonly requestsPerMinute:number;
  readonly requestsPer24h:number;readonly maxInputChars:number;
};

// Snapshot derived from open-free-llm-api/awesome-freellm-apis (MIT), 2026-12-23.
// Exact IDs only; catalogue free status is not a lifetime guarantee.
export const FREE_LLM_PROVIDER_CATALOG:readonly ProviderSpec[]=Object.freeze([
  {id:'modelscope',label:'ModelScope',baseUrl:'https://api-inference.modelscope.cn/v1',keyEnv:'HAFIZE_FREE_LLM_MODELSCOPE_API_KEY',modelEnv:'HAFIZE_FREE_LLM_MODELSCOPE_MODEL',defaultModel:'deepseek-ai/DeepSeek-V4.1-Flash',freeModels:['deepseek-ai/DeepSeek-V4.1-Flash','nex-agi/Nex-N2.5-mini','nex-agi/Nex-N2.5-Pro','Qwen/Qwen3.8-Flash-Next','early-access/EA-29B-A4B'],requestsPerMinute:2,requestsPer24h:40,maxInputChars:20_000},
  {id:'opencode-zen',label:'OpenCode Zen',baseUrl:'https://opencode.ai/zen/v1',keyEnv:'HAFIZE_FREE_LLM_OPENCODE_ZEN_API_KEY',modelEnv:'HAFIZE_FREE_LLM_OPENCODE_ZEN_MODEL',defaultModel:'mimo-v2.6-flash-free',freeModels:['flint-v1.1-free','muse-ember-1.1-free','mimo-v2.6-flash-free','deepseek-v4.1-flash-free','iceman-free'],requestsPerMinute:1,requestsPer24h:20,maxInputChars:64_000},
  {id:'kilo-code',label:'Kilo Code',baseUrl:'https://api.kilo.ai/api/gateway',keyEnv:'HAFIZE_FREE_LLM_KILO_CODE_API_KEY',modelEnv:'HAFIZE_FREE_LLM_KILO_CODE_MODEL',defaultModel:'recursive/flint-v1.0:free',freeModels:['recursive/flint-v1.0:free','xingchen-agi/xing4.0-29b-a4b:free','nvidia/nemotron-3.5-super-vl:free','dots-studio/dots-3-note-preview:free'],requestsPerMinute:2,requestsPer24h:30,maxInputChars:64_000},
  {id:'llm7',label:'LLM7.io',baseUrl:'https://api.llm7.io/v1',keyEnv:'HAFIZE_FREE_LLM_LLM7_API_KEY',modelEnv:'HAFIZE_FREE_LLM_LLM7_MODEL',defaultModel:'DeepSeek-V4-Flash-0731',freeModels:['glm-5.3-flash','deepseek-v4-pro','DeepSeek-V4-Flash-0731','glm-5.2','minimax-m3'],requestsPerMinute:3,requestsPer24h:40,maxInputChars:64_000},
  {id:'ovhcloud',label:'OVHcloud AI Endpoints',baseUrl:'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1',keyEnv:'HAFIZE_FREE_LLM_OVHCLOUD_API_KEY',modelEnv:'HAFIZE_FREE_LLM_OVHCLOUD_MODEL',defaultModel:'qwen3.8-27b',freeModels:['qwen3.8-27b','qwen3.6-27b','qwen3.5-9b','qwen3.5-397b-a17b','gpt-oss-120b'],requestsPerMinute:1,requestsPer24h:30,maxInputChars:48_000},
  {id:'agnes-ai',label:'Agnes AI',baseUrl:'https://apihub.agnes-ai.com/v1',keyEnv:'HAFIZE_FREE_LLM_AGNES_AI_API_KEY',modelEnv:'HAFIZE_FREE_LLM_AGNES_AI_MODEL',defaultModel:'agnes-3.0-flash',freeModels:['agnes-3.0-flash','agnes-2.5-flash'],requestsPerMinute:2,requestsPer24h:20,maxInputChars:48_000},
  {id:'gonka-broker',label:'Gonka Broker',baseUrl:'https://proxy.gonkabroker.com/v1',keyEnv:'HAFIZE_FREE_LLM_GONKA_BROKER_API_KEY',modelEnv:'HAFIZE_FREE_LLM_GONKA_BROKER_MODEL',defaultModel:'MiniMaxAI/MiniMax-M2.7',freeModels:['zai-org/GLM-5.3-Flash','deepseek-ai/DeepSeek-V4-Flash-0731','MiniMaxAI/MiniMax-M2.7'],requestsPerMinute:1,requestsPer24h:15,maxInputChars:48_000},
  {id:'z-ai',label:'Z AI (Zhipu AI)',baseUrl:'https://open.bigmodel.cn/api/paas/v4',keyEnv:'HAFIZE_FREE_LLM_Z_AI_API_KEY',modelEnv:'HAFIZE_FREE_LLM_Z_AI_MODEL',defaultModel:'glm-4.7-flash',freeModels:['glm-4.7-flash','glm-4.5-flash'],requestsPerMinute:1,requestsPer24h:20,maxInputChars:48_000},
  {id:'chutes-ai',label:'Chutes.ai',baseUrl:'https://llm.chutes.ai/v1',keyEnv:'HAFIZE_FREE_LLM_CHUTES_AI_API_KEY',modelEnv:'HAFIZE_FREE_LLM_CHUTES_AI_MODEL',defaultModel:'meta-llama/Meta-Llama-3.1-70B-Instruct',freeModels:['deepseek-ai/DeepSeek-R1','meta-llama/Meta-Llama-3.1-70B-Instruct'],requestsPerMinute:2,requestsPer24h:25,maxInputChars:48_000},
  {id:'glhf-chat',label:'Glhf.chat',baseUrl:'https://glhf.chat/api/openai/v1',keyEnv:'HAFIZE_FREE_LLM_GLHF_CHAT_API_KEY',modelEnv:'HAFIZE_FREE_LLM_GLHF_CHAT_MODEL',defaultModel:'meta-llama/Meta-Llama-3.1-70B-Instruct',freeModels:['meta-llama/Meta-Llama-3.1-70B-Instruct','mistralai/Mixtral-8x7B-Instruct-v0.1'],requestsPerMinute:2,requestsPer24h:25,maxInputChars:48_000},
  {id:'siliconflow',label:'SiliconFlow',baseUrl:'https://api.siliconflow.cn/v1',keyEnv:'HAFIZE_FREE_LLM_SILICONFLOW_API_KEY',modelEnv:'HAFIZE_FREE_LLM_SILICONFLOW_MODEL',defaultModel:'tencent/Hunyuan-MT-7B',freeModels:['tencent/Hunyuan-MT-7B','XingChenAGI/Xing4.0-29B'],requestsPerMinute:2,requestsPer24h:20,maxInputChars:24_000},
  {id:'ollama-cloud',label:'Ollama Cloud',baseUrl:'https://ollama.com/v1',keyEnv:'HAFIZE_FREE_LLM_OLLAMA_CLOUD_API_KEY',modelEnv:'HAFIZE_FREE_LLM_OLLAMA_CLOUD_MODEL',defaultModel:'minimax-m3',freeModels:['deepseek-v4-pro:0813','minimax-m3'],requestsPerMinute:1,requestsPer24h:10,maxInputChars:48_000},
  {id:'google-gemini',label:'Google Gemini',baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',keyEnv:'HAFIZE_FREE_LLM_GOOGLE_GEMINI_API_KEY',modelEnv:'HAFIZE_FREE_LLM_GOOGLE_GEMINI_MODEL',defaultModel:'gemini-3.8-flash',freeModels:['gemini-helium','gemini-4-hydrogen','gemini-3.8-flash','gemini-3.7-flash','gemini-3.6-flash'],requestsPerMinute:2,requestsPer24h:30,maxInputChars:64_000}
]);

type FailureKind='auth'|'quota'|'rate'|'missing'|'provider'|'slow'|'request';
type ProviderState={times:number[];active:number;successes:number;failures:number;lastStatus:number|null;lastFailure:FailureKind|null;cooldownUntil:number;lastSuccessAt:number|null};
type ConfiguredProvider={spec:ProviderSpec;key:string;model:string;state:ProviderState;modelValid:boolean};
type ChatMessage={role:'system'|'user'|'assistant';content:string};
const DAY=86_400_000,MAX_PROVIDER_ATTEMPTS=3,FIRST_TEXT_TIMEOUT_MS=10_000,TOTAL_TIMEOUT_MS=90_000,MAX_OUTPUT_TOKENS=768;

function retryAfterMs(value:string|null,now:number,fallback:number):number{
  if(!value)return fallback;
  const seconds=Number(value);
  if(Number.isFinite(seconds)&&seconds>=0)return Math.min(3_600_000,Math.max(1000,seconds*1000));
  const date=Date.parse(value);
  return Number.isFinite(date)?Math.min(3_600_000,Math.max(1000,date-now)):fallback;
}
function parseMessages(payload:Record<string,unknown>,maxChars:number):ChatMessage[]|null{
  if(payload.stream!==true||(Array.isArray(payload.tools)&&payload.tools.length>0)||payload.tool_choice!=null)return null;
  if(!Array.isArray(payload.messages)||payload.messages.length<1||payload.messages.length>30)return null;
  const messages:ChatMessage[]=[];let chars=0;
  for(const raw of payload.messages){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
    const row=raw as Record<string,unknown>;
    if(!['system','user','assistant'].includes(String(row.role))||typeof row.content!=='string'||row.tool_calls!=null)return null;
    chars+=row.content.length;if(chars>maxChars)return null;
    messages.push({role:row.role as ChatMessage['role'],content:row.content});
  }
  return messages;
}
function responseFailure(status:number):{kind:FailureKind;cooldown:number;retry:boolean}{
  if(status===401||status===403)return{kind:'auth',cooldown:6*60*60_000,retry:true};
  if(status===402)return{kind:'quota',cooldown:60*60_000,retry:true};
  if(status===429)return{kind:'rate',cooldown:60_000,retry:true};
  if(status===404||status===410)return{kind:'missing',cooldown:6*60*60_000,retry:true};
  if(status===408||status>=500)return{kind:'provider',cooldown:30_000,retry:true};
  return{kind:'request',cooldown:0,retry:false};
}
export function createFreeLlmProviderPool({env=process.env,fetchImpl=globalThis.fetch,now=Date.now,log=(event:string,...parts:unknown[])=>console.info(event,...parts)}:{
  readonly env?:Record<string,unknown>;readonly fetchImpl?:typeof fetch;readonly now?:()=>number;
  readonly log?:(event:string,...parts:unknown[])=>void;
}={}){
  const selected=String(env.HAFIZE_FREE_LLM_PROVIDERS??'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
  const seen=new Set<string>(),invalidProviderIds:string[]=[];
  const configured:ConfiguredProvider[]=[];
  for(const id of selected){
    if(seen.has(id))continue;seen.add(id);
    const spec=FREE_LLM_PROVIDER_CATALOG.find(p=>p.id===id);
    if(!spec){invalidProviderIds.push(id.slice(0,48));continue;}
    const key=String(env[spec.keyEnv]??'').trim(),requested=String(env[spec.modelEnv]??spec.defaultModel).trim();
    configured.push({spec,key,model:requested,state:{times:[],active:0,successes:0,failures:0,lastStatus:null,lastFailure:null,cooldownUntil:0,lastSuccessAt:null},modelValid:spec.freeModels.includes(requested)});
  }
  const lastSelected:{provider:string|null;model:string|null}={provider:null,model:null};
  function prune(state:ProviderState,t=now()){state.times=state.times.filter(value=>value>t-DAY);}
  function eligible(payload:Record<string,unknown>):boolean{return configured.some(p=>p.key&&p.modelValid&&p.state.cooldownUntil<=now()&&p.state.active===0&&parseMessages(payload,p.spec.maxInputChars)!==null);}
  async function open(payload:Record<string,unknown>,signal:AbortSignal):Promise<Response|null>{
    signal.throwIfAborted();if(!payload||typeof payload!=='object'||Array.isArray(payload))return null;
    let attempts=0;
    for(const provider of configured){
      if(attempts>=MAX_PROVIDER_ATTEMPTS)break;
      signal.throwIfAborted();
      const {spec,key,model,state}=provider;prune(state);
      if(!key||!provider.modelValid||state.active>0||state.cooldownUntil>now()||state.times.length>=spec.requestsPer24h||state.times.filter(t=>t>now()-60_000).length>=spec.requestsPerMinute)continue;
      const messages=parseMessages(payload,spec.maxInputChars);if(!messages)continue;
      attempts++;state.times.push(now());state.active++;
      const started=now(),firstTextController=new AbortController(),totalSignal=AbortSignal.timeout(TOTAL_TIMEOUT_MS);
      const combined=AbortSignal.any([signal,firstTextController.signal,totalSignal]);
      const timer=setTimeout(()=>firstTextController.abort(),FIRST_TEXT_TIMEOUT_MS);
      let transferred=false;
      try{
        const tokens=typeof payload.max_tokens==='number'&&Number.isFinite(payload.max_tokens)?Math.floor(payload.max_tokens):512;
        const body={model,messages,stream:true,max_tokens:Math.max(1,Math.min(MAX_OUTPUT_TOKENS,tokens)),...(typeof payload.temperature==='number'&&Number.isFinite(payload.temperature)?{temperature:payload.temperature}:{}),...(typeof payload.top_p==='number'&&Number.isFinite(payload.top_p)?{top_p:payload.top_p}:{})};
        const response=await fetchImpl(spec.baseUrl+'/chat/completions',{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify(body)});
        state.lastStatus=response.status;
        if(!response.ok||!(response.headers.get('content-type')??'').toLowerCase().includes('text/event-stream')){
          const failure=responseFailure(response.status);state.failures++;state.lastFailure=failure.kind;
          state.cooldownUntil=now()+(response.status===429?retryAfterMs(response.headers.get('retry-after'),now(),failure.cooldown):failure.cooldown);
          await response.body?.cancel().catch(()=>{});
          log('hafize.free_llm_provider.failure',spec.id,response.status,failure.kind);
          if(!failure.retry)return null;
          continue;
        }
        const verified=await waitForFirstVoiceText(response,combined);
        const reader=verified.body?.getReader();if(!reader)throw Error('FREE_LLM_EMPTY_STREAM');
        let released=false;
        const release=()=>{if(released)return;released=true;state.active=Math.max(0,state.active-1);combined.removeEventListener('abort',onAbort);try{reader.releaseLock();}catch{}};
        const onAbort=()=>{void reader.cancel(combined.reason).catch(()=>{}).finally(release);};
        combined.addEventListener('abort',onAbort,{once:true});
        const stream=new ReadableStream<Uint8Array>({
          async pull(controller){try{const next=await reader.read();if(next.done){release();controller.close();}else controller.enqueue(next.value);}catch(error){release();controller.error(error);}},
          async cancel(reason){try{await reader.cancel(reason);}finally{release();}}
        });
        transferred=true;state.successes++;state.lastFailure=null;state.cooldownUntil=0;state.lastSuccessAt=now();
        lastSelected.provider=spec.id;lastSelected.model=model;
        log('hafize.free_llm_provider.first_text',spec.id,model,Math.max(0,now()-started));
        return new Response(stream,{status:verified.status,statusText:verified.statusText,headers:verified.headers});
      }catch(error){
        if(signal.aborted)throw error;
        state.failures++;state.lastFailure=firstTextController.signal.aborted?'slow':'provider';state.lastStatus=null;
        state.cooldownUntil=now()+(firstTextController.signal.aborted?60_000:30_000);
        log('hafize.free_llm_provider.failure',spec.id,firstTextController.signal.aborted?'timeout':'network');
      }finally{
        clearTimeout(timer);
        if(!transferred)state.active=Math.max(0,state.active-1);
      }
    }
    return null;
  }
  function status(){
    const t=now();
    return Object.freeze({enabled:configured.some(p=>Boolean(p.key&&p.modelValid)),catalogProviders:FREE_LLM_PROVIDER_CATALOG.length,maxAttemptsPerRequest:MAX_PROVIDER_ATTEMPTS,firstTextTimeoutMs:FIRST_TEXT_TIMEOUT_MS,totalTimeoutMs:TOTAL_TIMEOUT_MS,invalidProviderIds:[...invalidProviderIds],lastSelectedProvider:lastSelected.provider,lastSelectedModel:lastSelected.model,providers:configured.map(({spec,key,model,state,modelValid})=>{prune(state,t);return{id:spec.id,label:spec.label,selected:true,configured:Boolean(key),model,modelValid,freeOnly:true,active:state.active,requestsLast24h:state.times.length,requestsPer24h:spec.requestsPer24h,requestsLastMinute:state.times.filter(v=>v>t-60_000).length,requestsPerMinute:spec.requestsPerMinute,successes:state.successes,failures:state.failures,lastStatus:state.lastStatus,lastFailure:state.lastFailure,retryInSeconds:Math.max(0,Math.ceil((state.cooldownUntil-t)/1000)),lastSuccessAt:state.lastSuccessAt===null?null:new Date(state.lastSuccessAt).toISOString()};})});
  }
  return Object.freeze({open,status,eligible});
}
