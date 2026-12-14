import {QWEN_GROQ_27B} from './model-ids.ts';
import {normalizeNvidiaChatCompletion} from './model-response-contract.ts';
import {markCompletionOrigin} from './model-response-origin.ts';

import {FREE_GROQ_MODELS} from './free-groq-budget.ts';
const MODELS=FREE_GROQ_MODELS.slice(0,2);
const MINUTE=60_000,DAY=86_400_000,PROBE_INTERVAL=30*MINUTE;
type State={model:string;active:number;pauseUntil:number;attempts:number;successes:number;failures:number;meanMs:number;probeAt:number;nextProbeAt:number;probeOk:boolean;probing:boolean;requests:number[];tokens:{at:number;count:number}[];dayRequests:number[];dayTokens:{at:number;count:number}[]};
type Payload=Record<string,unknown>;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function retryMs(value:string|null,now:number){
  if(value&&/^\d+(?:\.\d+)?$/.test(value))return Math.max(1000,Number(value)*1000);
  const date=value?Date.parse(value):NaN;return Number.isFinite(date)?Math.max(1000,date-now):MINUTE;
}
function durationMs(v:string|null){
  if(!v)return MINUTE;
  let total=0,used='';for(const m of v.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)){used+=m[0];total+=Number(m[1])*(({ms:1,s:1000,m:60000,h:3600000,d:DAY} as Record<string,number>)[m[2]!]??0);}
  return used===v&&Number.isFinite(total)?Math.max(1000,total):MINUTE;
}
function shape(payload:Payload):Payload|null {
  if(!Array.isArray(payload.messages)||!payload.messages.length||payload.messages.length>160)return null;
  const messages=[];
  for(const m of payload.messages){
    if(!record(m)||!['system','user','assistant','tool'].includes(String(m.role))||!(typeof m.content==='string'||(m.role==='assistant'&&m.content==null&&Array.isArray(m.tool_calls))))return null;
    // Keep mail, private connector and credential material on the existing provider path.
    if(m.role==='tool'&&/gmail|canva|secret|credential|oauth|connector|memory/i.test(String(m.name??'')))return null;
    if(typeof m.content==='string'&&/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gsk_|nvapi-|ghp_|github_pat_|sk-proj-)[A-Za-z0-9_-]{15,})/.test(m.content))return null;
    const clean:Payload={role:m.role,content:m.content??null};
    if(m.role==='tool'){if(typeof m.tool_call_id!=='string')return null;clean.tool_call_id=m.tool_call_id;}
    if(m.role==='assistant'&&Array.isArray(m.tool_calls)){
      if(m.tool_calls.some(c=>!record(c)||!record(c.function)||/gmail|canva|secret|credential|oauth|connector|memory/i.test(String(c.function.name??''))))return null;
      clean.tool_calls=m.tool_calls;
    }
    messages.push(clean);
  }
  const tools=payload.tools;
  if(tools!==undefined&&(!Array.isArray(tools)||tools.some(t=>!record(t)||t.type!=='function'||!record(t.function)||typeof t.function.name!=='string')))return null;
  if(payload.response_format!==undefined||payload.tool_choice!==undefined&&!['auto','none','required'].includes(String(payload.tool_choice)))return null;
  const requested=Number(payload.max_tokens);
  const max=Math.min(4096,Math.max(128,Number.isFinite(requested)?Math.floor(requested):2048));
  return {messages,stream:false,max_completion_tokens:max,reasoning_effort:'low',include_reasoning:false,
    ...(Array.isArray(tools)&&tools.length?{tools,tool_choice:payload.tool_choice??'auto',parallel_tool_calls:false}:{}),
    ...(typeof payload.temperature==='number'?{temperature:payload.temperature}:{})};
}
function validate(raw:unknown,model:string,payload:Payload){
  const normalized=normalizeNvidiaChatCompletion(raw);
  if(normalized.model!==model)throw Error('MODEL_MISMATCH');
  const names=new Set((Array.isArray(payload.tools)?payload.tools:[]).map(t=>t.function.name));
  if(normalized.toolCalls.length){
    if(normalized.finishReason!=='tool_calls'||payload.tool_choice==='none')throw Error('INVALID_TOOL_FINISH');
    for(const c of normalized.toolCalls){
      if(!names.has(c.name))throw Error('UNADVERTISED_TOOL');
      if(!record(JSON.parse(c.arguments)))throw Error('INVALID_TOOL_ARGUMENTS');
    }
  }else if(normalized.finishReason!=='stop'||!normalized.content.trim()||payload.tool_choice==='required')throw Error('INCOMPLETE_COMPLETION');
  markCompletionOrigin(raw,model);
  return normalized;
}
export function createGroqAgentRouter({key=process.env.GROQ_API_KEY?.trim(),enabled=process.env.HAFIZE_GROQ_AGENT_ENABLED!=='false',send=fetch,now=Date.now,maxActive=4,rpm=20,tpm=7000,rpd=800,tpd=160000,models=MODELS}:{
  key?:string;enabled?:boolean;send?:typeof fetch;now?:()=>number;maxActive?:number;rpm?:number;tpm?:number;rpd?:number;tpd?:number;models?:readonly string[]
}={}){
  const states:State[]=[...new Set(models)].filter(m=>(FREE_GROQ_MODELS as readonly string[]).includes(m)).map(model=>({model,active:0,pauseUntil:0,attempts:0,successes:0,failures:0,meanMs:0,probeAt:0,nextProbeAt:0,probeOk:false,probing:false,requests:[],tokens:[],dayRequests:[],dayTokens:[]}));
  let active=0,authPauseUntil=0;
  const skips={unsupportedShape:0,budget:0,noVerifiedModel:0,providerUnavailable:0};
  const configured=Boolean(key&&enabled);
  function prune(s:State){
    const t=now();s.requests=s.requests.filter(x=>x>t-MINUTE);s.tokens=s.tokens.filter(x=>x.at>t-MINUTE);
    s.dayRequests=s.dayRequests.filter(x=>x>t-DAY);s.dayTokens=s.dayTokens.filter(x=>x.at>t-DAY);
  }
  const cost=(p:Payload)=>Math.ceil(new TextEncoder().encode(JSON.stringify(p)).length/3)+Number(p.max_completion_tokens);
  function reserve(s:State,p:Payload){
    prune(s);const t=now(),n=cost(p);
    if(!configured||t<Math.max(s.pauseUntil,authPauseUntil)||active>=maxActive||s.active>=Math.ceil(maxActive/2)||s.requests.length>=rpm||s.dayRequests.length>=rpd||s.tokens.reduce((a,x)=>a+x.count,0)+n>tpm||s.dayTokens.reduce((a,x)=>a+x.count,0)+n>tpd)return null;
    const entry={at:t,count:n};s.requests.push(t);s.dayRequests.push(t);s.tokens.push(entry);s.dayTokens.push(entry);s.active++;active++;
    return entry;
  }
  async function request(s:State,p:Payload,signal:AbortSignal,probe=false):Promise<unknown|null>{
    signal.throwIfAborted();const reservation=reserve(s,p);if(!reservation)return null;
    const started=now();const timeout=AbortSignal.timeout(probe?8000:15000);
    const combined=AbortSignal.any([signal,timeout]);let success=false;
    try{
      const r=await send('https://api.groq.com/openai/v1/chat/completions',{method:'POST',redirect:'error',signal:combined,
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify(s.model===QWEN_GROQ_27B?{...p,model:s.model,include_reasoning:undefined,reasoning_format:'hidden',reasoning_effort:'low'}:{...p,model:s.model})});
      if(!r.ok){
        if(r.status===401||r.status===403)authPauseUntil=Math.max(authPauseUntil,now()+MINUTE);
        else if(r.status===429)s.pauseUntil=Math.max(s.pauseUntil,now()+retryMs(r.headers.get('retry-after'),now()));
        else if(r.status===404||r.status===410)s.pauseUntil=Math.max(s.pauseUntil,now()+30*MINUTE);
        else if(r.status>=500)s.pauseUntil=Math.max(s.pauseUntil,now()+MINUTE);
        await r.body?.cancel().catch(()=>{});return null;
      }
      // Rate headers are authoritative over our conservative per-process estimates.
      for(const [remaining,reset] of [['x-ratelimit-remaining-tokens','x-ratelimit-reset-tokens'],['x-ratelimit-remaining-requests','x-ratelimit-reset-requests']]){
        const v=r.headers.get(remaining!);if(v!==null&&Number(v)===0)s.pauseUntil=Math.max(s.pauseUntil,now()+durationMs(r.headers.get(reset!)));
      }
      if(!r.headers.get('content-type')?.includes('application/json')){await r.body?.cancel().catch(()=>{});throw Error('INVALID_CONTENT_TYPE');}
      const raw:unknown=await r.json();
      combined.throwIfAborted();
      const result=validate(raw,s.model,p);
      if(result.usage?.total_tokens&&Number.isFinite(result.usage.total_tokens))reservation.count=result.usage.total_tokens;
      if(probe){
        const call=result.toolCalls[0];
        if(result.toolCalls.length!==1||call?.name!=='hafize_probe'||JSON.parse(call.arguments).value!==42)throw Error('PROBE_WRONG_ANSWER');
      }
      success=true;return raw;
    }catch{
      signal.throwIfAborted();
      s.pauseUntil=Math.max(s.pauseUntil,now()+(timeout.aborted?MINUTE:15_000));return null;
    }finally{
      s.active--;active--;
      if(!signal.aborted){
        s.attempts++;if(success){s.successes++;const ms=Math.max(0,now()-started);s.meanMs=s.successes===1?ms:.8*s.meanMs+.2*ms;}else s.failures++;
        console.info('hafize.groq_agent '+JSON.stringify({model:s.model,probe,success,ms:Math.max(0,now()-started)}));
      }
    }
  }
  const probePayload:Payload={messages:[{role:'user',content:'Call hafize_probe with the integer value 42. Do not answer in prose.'}],tools:[{type:'function',function:{name:'hafize_probe',description:'Synthetic test only',parameters:{type:'object',properties:{value:{type:'integer'}},required:['value'],additionalProperties:false}}}],tool_choice:'required',parallel_tool_calls:false,stream:false,max_completion_tokens:256,reasoning_effort:'low',include_reasoning:false};
  async function probe(s:State,signal:AbortSignal){
    if(s.probing||now()<s.pauseUntil||now()<authPauseUntil||now()<s.nextProbeAt)return;
    s.probing=true;
    try{
      const raw=await request(s,probePayload,signal,true);
      let ok=Boolean(raw);
      if(raw&&s.model===QWEN_GROQ_27B){
        // Preview model must also consume a real tool result and follow the exact output contract.
        const normalized=normalizeNvidiaChatCompletion(raw);
        const call=normalized.toolCalls[0];
        if(!call)ok=false;
        else{
          const p:Payload={...probePayload,tools:undefined,tool_choice:undefined,
            messages:[{role:'user',content:'Call hafize_probe with value 42. After the tool returns, output only the returned verification word.'},
              {role:'assistant',content:null,tool_calls:[{id:call.id,type:'function',function:{name:call.name,arguments:call.arguments}}]},
              {role:'tool',tool_call_id:call.id,content:'{"verification":"KEHRIBAR-739"}'}]};
          // Keep the original tool specification for compatible tool history, but no more calls.
          p.tools=probePayload.tools;p.tool_choice='none';
          const follow=await request(s,p,signal);
          ok=Boolean(follow&&normalizeNvidiaChatCompletion(follow).content.trim()==='KEHRIBAR-739');
          console.info('hafize.groq_agent_followup '+JSON.stringify({model:s.model,success:ok}));
        }
      }
      s.probeOk=ok;s.probeAt=now()||1;s.nextProbeAt=now()+(ok?PROBE_INTERVAL:MINUTE);
    }finally{s.probing=false;}
  }
  async function open(payload:unknown,signal:AbortSignal):Promise<unknown|null>{
    if(!configured||!record(payload))return null;
    signal.throwIfAborted();
    const p=shape(payload);
    if(!p){skips.unsupportedShape++;return null;}
    // The shared budget reserves 1000 tokens for interactive chat. A smaller
    // output ceiling can admit planning rounds without removing any messages,
    // tools or safeguards. Incomplete proposals still fail validation.
    const inputCost=Math.ceil(new TextEncoder().encode(JSON.stringify(p)).length/3);
    const available=Math.min(tpm,6000)-inputCost-100;
    if(available<512){skips.budget++;return null;}
    p.max_completion_tokens=Math.min(Number(p.max_completion_tokens),available);
    if(cost(p)>tpm){skips.budget++;return null;}
    // A fixed synthetic tool call must pass before a model can propose real actions.
    await Promise.all(states.map(s=>probe(s,signal)));
    const eligible=states.filter(s=>s.probeOk&&now()-s.probeAt<2*PROBE_INTERVAL&&now()>=s.pauseUntil);
    const score=(s:State)=>s.meanMs*(1+s.active)+1000*s.failures/Math.max(1,s.attempts);
    // Prefer 120B for tool planning unless evidence/load favors its smaller peer.
    eligible.sort((a,b)=>score(a)+(a.model.endsWith('20b')?250:0)-score(b)-(b.model.endsWith('20b')?250:0));
    if(!eligible.length){skips.noVerifiedModel++;return null;}
    for(const s of eligible){const raw=await request(s,p,signal);if(raw)return raw;}
    skips.providerUnavailable++;return null;
  }
  // Exact model-only fallback for scoped editing/review. Keep the existing
  // free budget, model identity verification, credential filter and admission.
  const codeReady=()=>configured&&now()>=authPauseUntil?states.filter(s=>s.probeOk&&now()-s.probeAt<2*PROBE_INTERVAL&&now()>=s.pauseUntil&&s.active<Math.ceil(maxActive/2)).map(s=>s.model):[];
  async function openCode(payload:unknown,signal:AbortSignal,model:string){
    signal.throwIfAborted();
    if(!record(payload)||payload.tools!==undefined||payload.tool_choice!==undefined||!Array.isArray(payload.messages)||payload.messages.some(m=>!record(m)||!['system','user','assistant'].includes(String(m.role))||typeof m.content!=='string'||m.tool_calls!==undefined))return null;
    const state=states.find(s=>s.model===model);
    if(!state||!codeReady().includes(model))return null;
    const p=shape(payload);if(!p)return null;
    const inputCost=Math.ceil(new TextEncoder().encode(JSON.stringify(p)).length/3);
    const available=Math.min(tpm,6000)-inputCost-100;
    if(available<512){skips.budget++;return null;}
    p.max_completion_tokens=Math.min(Number(p.max_completion_tokens),available);
    const raw=await request(state,p,signal);
    if(!raw)return null;
    const result=normalizeNvidiaChatCompletion(raw);
    return {text:result.content,model:result.model,finishReason:result.finishReason};
  }
  async function refresh(signal:AbortSignal){if(configured)await Promise.all(states.map(s=>probe(s,signal)));}
  const status=()=>({configured,active,maxActive,skips:{...skips},models:states.map(s=>{prune(s);return {model:s.model,active:s.active,probeOk:s.probeOk,probeAt:s.probeAt||null,attempts:s.attempts,successes:s.successes,failures:s.failures,meanMs:Math.round(s.meanMs),retryInMs:Math.max(0,Math.max(authPauseUntil,s.pauseUntil)-now()),requestsLastMinute:s.requests.length,tokensLastMinute:s.tokens.reduce((a,x)=>a+x.count,0),requestsLastDay:s.dayRequests.length,tokensLastDay:s.dayTokens.reduce((a,x)=>a+x.count,0)};})});
  return {open,openCode,codeReady,refresh,status};
}


// A provider fallback is still a model-only request. Never enqueue tool execution or
// retry an already executed mutation. FIFO admission is cancellation-aware.
export function createAgentFallbackQueue(limit=6,maxWaiting=64){
  let active=0;
  const waiting:{start:()=>void;cancel:()=>void}[]=[];
  function run<T>(work:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
    signal?.throwIfAborted();
    return new Promise<T>((resolve,reject)=>{
      const job={
        start(){
          signal?.removeEventListener('abort',job.cancel);
          active++;
          Promise.resolve().then(()=>{signal?.throwIfAborted();return work();}).then(resolve,reject).finally(()=>{
            active--;waiting.shift()?.start();
          });
        },
        cancel(){
          const i=waiting.indexOf(job);
          if(i>=0){waiting.splice(i,1);signal?.removeEventListener('abort',job.cancel);reject(signal?.reason??Error('AGENT_CANCELLED'));}
        }
      };
      if(active<limit){job.start();return;}
      if(waiting.length>=maxWaiting){reject(Error('AGENT_PROVIDER_QUEUE_FULL'));return;}
      waiting.push(job);signal?.addEventListener('abort',job.cancel,{once:true});
    });
  }
  return {run,status:()=>({active,waiting:waiting.length,limit,maxWaiting})};
}
