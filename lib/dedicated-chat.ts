import {isIP} from 'node:net';
import {normalizeNvidiaChatCompletion} from './model-response-contract.ts';
import {markCompletionOrigin} from './model-response-origin.ts';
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

  // Agent proposals are buffered and validated before the existing tool runtime
  // sees them. Share the two GPU slots with direct chat; one agent at most.
  const agentEnabled=amd&&env.HAFIZE_DEDICATED_AGENT_ENABLED!=='false';
  let agentActive=0,agentRetryAt=0,probeUntil=0,probePromise:Promise<boolean>|null=null;
  let agentSuccess=0,agentFailure=0,agentSkipped=0,lastAgentAt=0,probeOK=false;
  let lastAgentError='',codeActive=0,codeRetryAt=0,codeSuccess=0,codeFailure=0,lastCodeAt=0;
  const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const sensitive=/gmail|canva|secret|credential|oauth|connector|memory/i;
  const secret=/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gsk_|nvapi-|ghp_|github_pat_|sk-proj-)[A-Za-z0-9_-]{15,})/;
  function agentShape(p:Record<string,unknown>):Record<string,unknown>|null{
    if(!Array.isArray(p.messages)||!p.messages.length||p.messages.length>160||p.response_format!==undefined)return null;
    const messages:Record<string,unknown>[]=[];
    const knownCalls=new Map<string,string>();
    for(const m of p.messages){
      if(!record(m)||!['system','user','assistant','tool'].includes(String(m.role))||!(typeof m.content==='string'||(m.role==='assistant'&&m.content==null&&Array.isArray(m.tool_calls))))return null;
      if(typeof m.content==='string'&&secret.test(m.content))return null;
      const clean:Record<string,unknown>={role:m.role,content:m.content??null};
      if(m.role==='tool'){
        if(typeof m.tool_call_id!=='string'||!knownCalls.has(m.tool_call_id)||sensitive.test(String(m.name??knownCalls.get(m.tool_call_id))))return null;
        clean.tool_call_id=m.tool_call_id;
      }
      if(m.role==='assistant'&&Array.isArray(m.tool_calls)){
        const calls=[];
        for(const c of m.tool_calls){
          if(!record(c)||!record(c.function)||typeof c.id!=='string'||c.type!=='function'||typeof c.function.name!=='string'||typeof c.function.arguments!=='string'||sensitive.test(c.function.name)||secret.test(c.function.arguments)||knownCalls.has(c.id))return null;
          knownCalls.set(c.id,c.function.name);calls.push({id:c.id,type:'function',function:{name:c.function.name,arguments:c.function.arguments}});
        }
        clean.tool_calls=calls;
      }
      messages.push(clean);
    }
    const tools=p.tools;
    if(tools!==undefined&&(!Array.isArray(tools)||tools.length>100||tools.some(t=>!record(t)||t.type!=='function'||!record(t.function)||typeof t.function.name!=='string')))return null;
    if(p.tool_choice!==undefined&&!['auto','none','required'].includes(String(p.tool_choice)))return null;
    const n=Number(p.max_tokens);
    const body:Record<string,unknown>={model:MODEL,messages,stream:false,reasoning_effort:'low',max_tokens:Math.min(6144,Math.max(256,Number.isFinite(n)?Math.floor(n):2048)),...(Array.isArray(tools)&&tools.length?{tools,tool_choice:p.tool_choice??'auto',parallel_tool_calls:false}:{}),...(typeof p.temperature==='number'?{temperature:p.temperature}:{})};
    // Leave room for completion and tokenizer variance in the deployed 32K context.
    if(new TextEncoder().encode(JSON.stringify(body)).length>64_000)return null;
    return body;
  }
  async function agentRequest(body:Record<string,unknown>,signal:AbortSignal,probe=false):Promise<unknown|null>{
    signal.throwIfAborted();
    if(!agentEnabled||!available()||now()<agentRetryAt||agentActive>=1||active>=maxConcurrent){agentSkipped++;return null;}
    active++;agentActive++;
    const started=now(),deadline=AbortSignal.timeout(probe?12_000:35_000),combined=AbortSignal.any([signal,deadline]);
    let success=false,reason='transport';
    try{
      const res=await fetchImpl(base+'/chat/completions',{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
      if(!res.ok||!res.headers.get('content-type')?.includes('application/json')){reason=!res.ok?'http_'+res.status:'content_type';await res.body?.cancel().catch(()=>{});throw Error('DEDICATED_AGENT_RESPONSE');}
      reason='protocol';
      const raw:unknown=await res.json();
      combined.throwIfAborted();
      const parsed=normalizeNvidiaChatCompletion(raw);
      if(parsed.model!==MODEL)throw Error('DEDICATED_AGENT_MODEL_MISMATCH');
      const names=new Set((Array.isArray(body.tools)?body.tools:[]).map(t=>t.function.name));
      if(parsed.toolCalls.length){
        if(parsed.finishReason!=='tool_calls'||body.tool_choice==='none')throw Error('DEDICATED_AGENT_FINISH');
        for(const c of parsed.toolCalls)if(!names.has(c.name)||!record(JSON.parse(c.arguments)))throw Error('DEDICATED_AGENT_TOOL');
      }else if(parsed.finishReason!=='stop'||!parsed.content.trim()||body.tool_choice==='required')throw Error('DEDICATED_AGENT_INCOMPLETE');
      markCompletionOrigin(raw,MODEL);
      success=true;lastAgentError='';if(!probe){agentSuccess++;lastAgentAt=now();}
      return raw;
    }catch{
      signal.throwIfAborted();
      if(!probe)agentFailure++;
      lastAgentError=deadline.aborted?'timeout':reason;
      agentRetryAt=now()+(reason==='http_400'?5*60_000:30_000);probeOK=false;probeUntil=0;return null;
    }finally{
      agentActive--;active--;
      if(!signal.aborted)console.info('hafize.dedicated_agent '+JSON.stringify({model:MODEL,probe,success,...(!success?{reason:lastAgentError}:{}),ms:Math.max(0,now()-started)}));
    }
  }
  async function probeAgent(signal:AbortSignal):Promise<boolean>{
    if(!agentEnabled||!available()||now()<agentRetryAt)return false;
    if(probeOK&&now()<probeUntil)return true;
    if(probePromise)return false; // never hold user turns behind an in-flight probe
    const tool={type:'function',function:{name:'hafize_probe',description:'Synthetic verification only; no external action.',parameters:{type:'object',properties:{value:{type:'integer'}},required:['value'],additionalProperties:false}}};
    const messages=[{role:'user',content:'Call hafize_probe with integer value 42. After the tool returns, output only its verification word.'}];
    const job=async()=>{
      try{
        const first=await agentRequest({model:MODEL,messages,tools:[tool],tool_choice:'auto',parallel_tool_calls:false,stream:false,reasoning_effort:'low',max_tokens:384},signal,true);
        if(!first)return false;
        const result=normalizeNvidiaChatCompletion(first),call=result.toolCalls[0];
        if(result.toolCalls.length!==1||call?.name!=='hafize_probe'||JSON.parse(call.arguments).value!==42)return false;
        const follow=await agentRequest({model:MODEL,messages:[...messages,{role:'assistant',content:null,tool_calls:[{id:call.id,type:'function',function:{name:call.name,arguments:call.arguments}}]},{role:'tool',tool_call_id:call.id,content:'{"verification":"KEHRIBAR-739"}'}],tools:[tool],tool_choice:'none',parallel_tool_calls:false,stream:false,reasoning_effort:'low',max_tokens:384},signal,true);
        return Boolean(follow&&normalizeNvidiaChatCompletion(follow).content.trim()==='KEHRIBAR-739');
      }catch{signal.throwIfAborted();return false;}
    };
    probePromise=job();
    try{probeOK=await probePromise;probeUntil=probeOK?now()+30*60_000:0;if(!probeOK)agentRetryAt=Math.max(agentRetryAt,now()+30_000);console.info('hafize.dedicated_agent_probe '+JSON.stringify({model:MODEL,success:probeOK}));return probeOK;}
    finally{probePromise=null;}
  }
  async function openAgent(p:Record<string,unknown>,signal:AbortSignal):Promise<unknown|null>{
    signal.throwIfAborted();
    if(!agentEnabled||!available()||now()<agentRetryAt)return null;
    const body=agentShape(p);
    if(!body){agentSkipped++;return null;}
    if(!await probeAgent(signal))return null;
    return agentRequest(body,signal);
  }

  /** Text-only code generation is independent of the auto-tool parser.
   * The editor and reviewer both return DATA; no generated source is run or
   * committed here. Owner-only admission happens in the caller. A separate
   * lane shares the same GPU admission and credential/expiry restrictions.
   */
  async function openCode(p:Record<string,unknown>,signal:AbortSignal):Promise<{text:string;model:string;finishReason:string}|null>{
    signal.throwIfAborted();
    if(!amd||!available()||env.HAFIZE_DEDICATED_CODE_ENABLED==='false'||now()<codeRetryAt||codeActive>=1||active>=maxConcurrent)return null;
    if(p.tools!==undefined||p.tool_choice!==undefined||!Array.isArray(p.messages)||!p.messages.length||p.messages.length>16)return null;
    const messages:{role:string;content:string}[]=[];
    for(const row of p.messages){
      if(!record(row)||!['system','user','assistant'].includes(String(row.role))||typeof row.content!=='string'||secret.test(row.content)||row.tool_calls!==undefined)return null;
      messages.push({role:String(row.role),content:row.content});
    }
    const n=Number(p.max_tokens);
    const body={model:MODEL,messages,stream:false,reasoning_effort:'medium',max_tokens:Math.min(8192,Math.max(256,Number.isFinite(n)?Math.floor(n):4096))};
    // Do not silently truncate source or squeeze out the model's reasoning budget.
    if(new TextEncoder().encode(JSON.stringify(body)).length>60_000)return null;
    active++;codeActive++;
    const started=now(),deadline=AbortSignal.timeout(55_000);
    const combined=AbortSignal.any([signal,deadline]);
    let success=false,reason='transport';
    try{
      const res=await fetchImpl(base+'/chat/completions',{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
      if(!res.ok||!res.headers.get('content-type')?.includes('application/json')){reason=!res.ok?'http_'+res.status:'content_type';await res.body?.cancel().catch(()=>{});throw Error('CODE_RESPONSE');}
      reason='protocol';
      const parsed=normalizeNvidiaChatCompletion(await res.json());
      combined.throwIfAborted();
      if(parsed.model!==MODEL||parsed.finishReason!=='stop'||!parsed.content.trim()||parsed.toolCalls.length)throw Error('CODE_INVALID');
      success=true;codeSuccess++;lastCodeAt=now();
      return {text:parsed.content,model:MODEL,finishReason:'stop'};
    }catch{
      signal.throwIfAborted();codeFailure++;codeRetryAt=now()+(deadline.aborted?60_000:30_000);return null;
    }finally{
      active--;codeActive--;
      if(!signal.aborted)console.info('hafize.dedicated_code '+JSON.stringify({model:MODEL,success,...(!success?{reason:deadline.aborted?'timeout':reason}:{}),ms:Math.max(0,now()-started)}));
    }
  }
  return Object.freeze({open,openAgent,openCode,refreshAgent:probeAgent,status:()=>({configured:available(),configurationInvalid:requested&&!enabled,expired:enabled&&now()>=expiry,model:available()?MODEL:null,lastFirstTextAt:lastSuccessAt?new Date(lastSuccessAt).toISOString():null,coolingDown:now()<retryAt,active,maxConcurrent,verifiedFirstTextCount:successes,preOutputFailureCount:failures,busyFallbackCount:busy,agent:{configured:agentEnabled&&available(),verified:probeOK&&now()<probeUntil&&available(),active:agentActive,maxConcurrent:1,successes:agentSuccess,failures:agentFailure,skipped:agentSkipped,lastSuccessAt:lastAgentAt?new Date(lastAgentAt).toISOString():null,coolingDown:now()<agentRetryAt,lastError:lastAgentError||null},code:{configured:amd&&available()&&env.HAFIZE_DEDICATED_CODE_ENABLED!=='false',active:codeActive,successes:codeSuccess,failures:codeFailure,coolingDown:now()<codeRetryAt,lastSuccessAt:lastCodeAt?new Date(lastCodeAt).toISOString():null}})});
}
