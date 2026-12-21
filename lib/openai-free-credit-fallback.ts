import {normalizeNvidiaChatCompletion} from './model-response-contract.ts';
import {markCompletionOrigin} from './model-response-origin.ts';
import {waitForFirstVoiceText} from './voice-first-text.ts';

export const OPENAI_FREE_FALLBACK_MODEL='gpt-6-luna' as const;
const ENDPOINT='https://api.openai.com/v1/chat/completions';
const DAY=86_400_000;
const MAX_INPUT_USD_PER_MILLION=1;
const MAX_OUTPUT_USD_PER_MILLION=5;
const MAX_PROMOTIONAL_CREDIT_CAP_USD=1;
type Env=Record<string,unknown>;
type Payload=Record<string,unknown>;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const SECRET=/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-proj-|sk-svcacct-|gsk_|nvapi-|ghp_|github_pat_)[A-Za-z0-9_-]{15,})/i;
const SENSITIVE=/(?:gmail|canva|secret|credential|oauth|connector|memory)/i;
function integer(value:unknown,fallback:number,min:number,max:number):number{
  const n=Number(value);
  return Number.isSafeInteger(n)?Math.min(max,Math.max(min,n)):fallback;
}
function retryMs(value:string|null,now:number):number{
  if(value&&/^\d+(?:\.\d+)?$/.test(value))return Math.max(1000,Number(value)*1000);
  const date=value?Date.parse(value):NaN;
  return Number.isFinite(date)?Math.max(1000,date-now):60_000;
}
function freeCreditConfig(env:Env,now:number){
  const key=String(env.OPENAI_API_KEY??'').trim();
  const confirmed=env.HAFIZE_OPENAI_FREE_CREDIT_CONFIRMED==='true';
  // OpenAI itself spends free credits first, then any purchased balance. To keep this
  // route zero-cost, an operator must independently verify all four billing conditions.
  const noPaymentMethod=env.HAFIZE_OPENAI_FREE_CREDIT_NO_PAYMENT_METHOD==='true';
  const noPurchasedCredits=env.HAFIZE_OPENAI_FREE_CREDIT_NO_PURCHASED_CREDITS==='true';
  const noInvoiceBilling=env.HAFIZE_OPENAI_FREE_CREDIT_NO_INVOICE_BILLING==='true';
  const autoRechargeOff=env.HAFIZE_OPENAI_FREE_CREDIT_AUTO_RECHARGE_OFF==='true';
  const rawCreditUsd=Number(env.HAFIZE_OPENAI_FREE_CREDIT_USD);
  const creditUsd=Number.isFinite(rawCreditUsd)?Math.min(MAX_PROMOTIONAL_CREDIT_CAP_USD,rawCreditUsd):rawCreditUsd;
  const expiresAt=Date.parse(String(env.HAFIZE_OPENAI_FREE_CREDIT_EXPIRES_AT??''));
  const maxDailyRequests=integer(env.HAFIZE_OPENAI_FREE_MAX_DAILY_REQUESTS,5,1,20);
  const maxOutputTokens=integer(env.HAFIZE_OPENAI_FREE_MAX_OUTPUT_TOKENS,1024,128,2048);
  const reason=!key?'key_missing':!confirmed?'free_credit_not_confirmed':
    !noPaymentMethod?'payment_method_absence_not_confirmed':
    !noPurchasedCredits?'purchased_credit_balance_not_confirmed_zero':
    !noInvoiceBilling?'pay_as_you_go_billing_not_confirmed_off':
    !autoRechargeOff?'auto_recharge_off_not_confirmed':
    !Number.isFinite(creditUsd)||creditUsd<=0?'no_promotional_credit_budget':
    !Number.isFinite(expiresAt)||expiresAt<=now?'grant_missing_or_expired':null;
  return {key,creditUsd,expiresAt,maxDailyRequests,maxOutputTokens,reason};
}
function safeMessages(value:unknown,agent:boolean):value is Record<string,unknown>[] {
  if(!Array.isArray(value)||!value.length||value.length>(agent?160:100))return false;
  const seenCalls=new Set<string>();
  for(const message of value){
    if(!record(message)||!['system','user','assistant','tool'].includes(String(message.role)))return false;
    if(message.role==='tool'&&(!agent||typeof message.tool_call_id!=='string'||SENSITIVE.test(String(message.name??''))))return false;
    if(typeof message.content==='string'&&SECRET.test(message.content))return false;
    if(typeof message.content!=='string'&&!(agent&&message.role==='assistant'&&message.content==null&&Array.isArray(message.tool_calls)))return false;
    if(message.role==='assistant'&&Array.isArray(message.tool_calls)){
      if(!agent)return false;
      for(const call of message.tool_calls){
        if(!record(call)||!record(call.function)||typeof call.id!=='string'||call.type!=='function'||typeof call.function.name!=='string'||typeof call.function.arguments!=='string'||SENSITIVE.test(call.function.name)||SECRET.test(call.function.arguments)||seenCalls.has(call.id))return false;
        seenCalls.add(call.id);
      }
    }
  }
  return true;
}
function requestBody(payload:Payload,stream:boolean,maxOutputTokens:number):{body:Payload;outputTokens:number}|null{
  if(!safeMessages(payload.messages,!stream))return null;
  if(stream&&(payload.tools!==undefined||payload.tool_choice!==undefined||payload.response_format!==undefined))return null;
  if(!stream&&payload.tools!==undefined&&(!Array.isArray(payload.tools)||payload.tools.length>100||payload.tools.some(tool=>!record(tool)||tool.type!=='function'||!record(tool.function)||typeof tool.function.name!=='string'||SENSITIVE.test(tool.function.name))))return null;
  if(!stream&&payload.tool_choice!==undefined&&!['auto','none','required'].includes(String(payload.tool_choice)))return null;
  const totalChars=payload.messages.reduce((total,message)=>total+(typeof message.content==='string'?message.content.length:0),0);
  if(totalChars>(stream?48_000:64_000))return null;
  const requested=Number(payload.max_completion_tokens??payload.max_tokens??maxOutputTokens);
  const outputTokens=Math.min(maxOutputTokens,Math.max(1,Number.isFinite(requested)?Math.floor(requested):maxOutputTokens));
  const body:Payload={model:OPENAI_FREE_FALLBACK_MODEL,messages:payload.messages,stream,max_completion_tokens:outputTokens,reasoning_effort:'none'};
  if(!stream&&Array.isArray(payload.tools)&&payload.tools.length){body.tools=payload.tools;body.tool_choice=payload.tool_choice??'auto';body.parallel_tool_calls=false;}
  if(!stream&&record(payload.response_format))body.response_format=payload.response_format;
  if(stream&&record(payload.stream_options))body.stream_options=payload.stream_options;
  return {body,outputTokens};
}

function createSingleOpenAIFreeCreditFallback({env=process.env,fetchImpl=globalThis.fetch,now=Date.now}:{env?:Env;fetchImpl?:typeof fetch;now?:()=>number}={}){
  const config=freeCreditConfig(env,now());
  const enabledAtStart=config.reason===null;
  let exhausted=false,budgetCapReached=false,active=0,spentUsd=0,retryAt=0,lastStatus:number|null=null;
  let requests:number[]=[];
  const configured=enabledAtStart;
  function prune(at:number){requests=requests.filter(time=>time>at-DAY);}
  function reserve(body:Payload,outputTokens:number){
    const at=now();prune(at);
    if(!configured||exhausted||at>=config.expiresAt||at<retryAt||active>=1||requests.length>=config.maxDailyRequests)return null;
    // UTF-8 bytes are a conservative upper bound for input tokens. The guard uses 10x
    // the published standard rates for gpt-6-luna and receives a manually confirmed promo-credit cap.
    const inputBytes=new TextEncoder().encode(JSON.stringify(body)).length;
    const estimate=(inputBytes*MAX_INPUT_USD_PER_MILLION+outputTokens*MAX_OUTPUT_USD_PER_MILLION)/1_000_000;
    const reserveUsd=Math.max(0.000001,estimate);
    if(spentUsd+reserveUsd>config.creditUsd){budgetCapReached=true;return null;}
    spentUsd+=reserveUsd;requests.push(at);active++;
    let released=false;
    return {release(){if(!released){released=true;active=Math.max(0,active-1);}}};
  }
  async function reject(response:Response,at:number){
    lastStatus=response.status;
    const detail=await response.clone().json().catch(()=>null);
    const code=String(detail?.error?.code??detail?.error?.type??'');
    if(response.status===402||code==='credit_balance_exhausted')exhausted=true;
    else if(response.status===401||response.status===403)retryAt=Math.max(retryAt,at+30*60_000);
    else if(response.status===404||response.status===410)retryAt=Math.max(retryAt,at+60*60_000);
    else if(response.status===429)retryAt=Math.max(retryAt,at+retryMs(response.headers.get('retry-after'),at));
    else if(response.status>=500)retryAt=Math.max(retryAt,at+30_000);
    await response.body?.cancel().catch(()=>{});
    return null;
  }
  async function open(payload:Payload,signal:AbortSignal):Promise<Response|null>{
    signal.throwIfAborted();
    const shaped=requestBody(payload,true,config.maxOutputTokens);
    if(!shaped)return null;
    const reservation=reserve(shaped.body,shaped.outputTokens);
    if(!reservation)return null;
    const first=new AbortController();
    const total=AbortSignal.timeout(120_000);
    const combined=AbortSignal.any([signal,first.signal,total]);
    const timer=setTimeout(()=>first.abort(),12_000);
    let transferred=false;
    try{
      const response=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify(shaped.body)});
      lastStatus=response.status;
      if(!response.ok||!response.headers.get('content-type')?.includes('text/event-stream')){await reject(response,now());return null;}
      // OpenAI may report a dated snapshot for this stable model alias.
      // The request body is pinned to the configured alias; do not reject a valid snapshot ID.
      const verified=await waitForFirstVoiceText(response,combined);
      clearTimeout(timer);
      const reader=verified.body!.getReader();
      let released=false,aborted=false;
      const release=()=>{if(released)return;released=true;reservation.release();combined.removeEventListener('abort',onAbort);try{reader.releaseLock();}catch{}};
      const onAbort=()=>{aborted=true;void reader.cancel(combined.reason).catch(()=>{}).finally(release);};
      combined.addEventListener('abort',onAbort,{once:true});
      const stream=new ReadableStream<Uint8Array>({
        start(controller){if(combined.aborted)onAbort();},
        async pull(controller){try{const next=await reader.read();if(aborted)return;if(next.done){release();controller.close();}else controller.enqueue(next.value);}catch(error){release();if(!aborted)controller.error(error);}},
        async cancel(reason){try{await reader.cancel(reason);}finally{release();}}
      });
      transferred=true;
      return new Response(stream,{status:200,headers:{'Content-Type':'text/event-stream'}});
    }catch(error){if(signal.aborted)throw error;retryAt=Math.max(retryAt,now()+30_000);return null;}
    finally{clearTimeout(timer);if(!transferred)reservation.release();}
  }
  async function complete(payload:Payload,signal?:AbortSignal):Promise<unknown|null>{
    signal?.throwIfAborted();
    const shaped=requestBody(payload,false,config.maxOutputTokens);
    if(!shaped)return null;
    const reservation=reserve(shaped.body,shaped.outputTokens);
    if(!reservation)return null;
    const deadline=AbortSignal.timeout(35_000);
    const combined=signal?AbortSignal.any([signal,deadline]):deadline;
    try{
      const response=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',cache:'no-store',signal:combined,headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(shaped.body)});
      lastStatus=response.status;
      if(!response.ok||!response.headers.get('content-type')?.includes('application/json')){await reject(response,now());return null;}
      const raw:unknown=await response.json();
      const normalized=normalizeNvidiaChatCompletion(raw);
      if(!normalized.model||!(normalized.model===OPENAI_FREE_FALLBACK_MODEL||normalized.model.startsWith(OPENAI_FREE_FALLBACK_MODEL+'-')))return null;
      const tools=Array.isArray(shaped.body.tools)?shaped.body.tools as Record<string,any>[]:[];
      const allowed=new Set(tools.map(tool=>tool.function.name));
      if(normalized.toolCalls.length){
        if(normalized.finishReason!=='tool_calls'||shaped.body.tool_choice==='none')return null;
        for(const call of normalized.toolCalls){
          if(!allowed.has(call.name)||!record(JSON.parse(call.arguments)))return null;
        }
      }else if(normalized.finishReason!=='stop'||!normalized.content.trim()||shaped.body.tool_choice==='required')return null;
      markCompletionOrigin(raw,normalized.model);
      return raw;
    }catch(error){if(signal?.aborted)throw error;retryAt=Math.max(retryAt,now()+30_000);return null;}
    finally{reservation.release();}
  }
  return Object.freeze({
    open,complete,
    status:()=>{prune(now());return Object.freeze({configured,enabled:configured&&!exhausted&&!budgetCapReached&&now()<config.expiresAt&&now()>=retryAt,model:OPENAI_FREE_FALLBACK_MODEL,freeCreditGrantUsd:configured?config.creditUsd:0,reservedUsd:spentUsd,requestsLast24h:requests.length,maxDailyRequests:config.maxDailyRequests,active,exhausted,budgetCapReached,lastStatus,retryInSeconds:Math.max(0,Math.ceil((retryAt-now())/1000)),reason:config.reason??(budgetCapReached?'promotional_budget_cap_reached':exhausted?'promotional_credit_exhausted':null)});}
  });
}

type OpenAIAccountSpec={keyName:'OPENAI_API_KEY2'|'OPENAI_API_KEY';gateSuffix:'_KEY2'|''};
const OPENAI_ACCOUNT_SPECS:OpenAIAccountSpec[]=[
  {keyName:'OPENAI_API_KEY2',gateSuffix:'_KEY2'},
  {keyName:'OPENAI_API_KEY',gateSuffix:''}
];

function openAIAccountEnv(env:Env,spec:OpenAIAccountSpec,budgetShareUsd:number):Env{
  const read=(name:string)=>env['HAFIZE_OPENAI_FREE_CREDIT_'+name+spec.gateSuffix];
  const rawCredit=Number(read('USD')??0);
  const credit=Number.isFinite(rawCredit)?Math.max(0,Math.min(MAX_PROMOTIONAL_CREDIT_CAP_USD,rawCredit,budgetShareUsd)):0;
  return {
    ...env,
    OPENAI_API_KEY:env[spec.keyName],
    HAFIZE_OPENAI_FREE_CREDIT_CONFIRMED:read('CONFIRMED'),
    HAFIZE_OPENAI_FREE_CREDIT_NO_PAYMENT_METHOD:read('NO_PAYMENT_METHOD'),
    HAFIZE_OPENAI_FREE_CREDIT_NO_PURCHASED_CREDITS:read('NO_PURCHASED_CREDITS'),
    HAFIZE_OPENAI_FREE_CREDIT_NO_INVOICE_BILLING:read('NO_INVOICE_BILLING'),
    HAFIZE_OPENAI_FREE_CREDIT_AUTO_RECHARGE_OFF:read('AUTO_RECHARGE_OFF'),
    HAFIZE_OPENAI_FREE_CREDIT_USD:String(credit),
    HAFIZE_OPENAI_FREE_CREDIT_EXPIRES_AT:read('EXPIRES_AT')
  };
}

/**
 * Two independent API organizations may be configured. The second account is tried
 * first; the original account is a failover. Each account has its own billing
 * attestations and circuit breaker. If both are eligible, each receives at most
 * half of the existing USD 1 combined local reserve cap.
 */
export function createOpenAIFreeCreditFallback({env=process.env,fetchImpl=globalThis.fetch,now=Date.now}:{env?:Env;fetchImpl?:typeof fetch;now?:()=>number}={}){
  const probes=OPENAI_ACCOUNT_SPECS.map(spec=>{
    const probe=createSingleOpenAIFreeCreditFallback({env:openAIAccountEnv(env,spec,MAX_PROMOTIONAL_CREDIT_CAP_USD),fetchImpl,now});
    return {spec,configured:probe.status().configured};
  });
  const eligibleCount=probes.filter(item=>item.configured).length;
  const budgetShare=eligibleCount>1?MAX_PROMOTIONAL_CREDIT_CAP_USD/eligibleCount:MAX_PROMOTIONAL_CREDIT_CAP_USD;
  const accounts=OPENAI_ACCOUNT_SPECS.map(spec=>({
    keyName:spec.keyName,
    engine:createSingleOpenAIFreeCreditFallback({env:openAIAccountEnv(env,spec,budgetShare),fetchImpl,now})
  }));
  const maxDailyRequests=integer(env.HAFIZE_OPENAI_FREE_MAX_DAILY_REQUESTS,5,1,20);
  let requests:number[]=[];
  function prune(at:number){requests=requests.filter(time=>time>at-DAY);}
  async function open(payload:Payload,signal:AbortSignal):Promise<Response|null>{
    signal.throwIfAborted();
    for(const account of accounts){
      signal.throwIfAborted();
      if(!account.engine.status().enabled)continue;
      const at=now();prune(at);
      if(requests.length>=maxDailyRequests)return null;
      requests.push(at);
      const response=await account.engine.open(payload,signal);
      if(response)return response;
    }
    return null;
  }
  async function complete(payload:Payload,signal?:AbortSignal):Promise<unknown|null>{
    signal?.throwIfAborted();
    for(const account of accounts){
      signal?.throwIfAborted();
      if(!account.engine.status().enabled)continue;
      const at=now();prune(at);
      if(requests.length>=maxDailyRequests)return null;
      requests.push(at);
      const response=await account.engine.complete(payload,signal);
      if(response)return response;
    }
    return null;
  }
  function status(){
    const at=now();prune(at);
    const snapshots=accounts.map(account=>({keyName:account.keyName,...account.engine.status()}));
    const configured=snapshots.filter(account=>account.configured);
    const enabled=snapshots.some(account=>account.enabled)&&requests.length<maxDailyRequests;
    const reason=enabled?null:
      requests.length>=maxDailyRequests?'daily_request_limit_reached':
      snapshots.find(account=>account.reason&&account.reason!=='key_missing')?.reason??
      (configured.length?'provider_temporarily_unavailable':snapshots[0]?.reason??'key_missing');
    return Object.freeze({
      configured:configured.length>0,
      enabled,
      model:OPENAI_FREE_FALLBACK_MODEL,
      freeCreditGrantUsd:configured.reduce((sum,account)=>sum+account.freeCreditGrantUsd,0),
      reservedUsd:snapshots.reduce((sum,account)=>sum+account.reservedUsd,0),
      requestsLast24h:requests.length,
      maxDailyRequests,
      active:snapshots.reduce((sum,account)=>sum+account.active,0),
      exhausted:configured.length>0&&configured.every(account=>account.exhausted),
      budgetCapReached:configured.length>0&&configured.every(account=>account.budgetCapReached),
      lastStatus:[...snapshots].reverse().find(account=>account.lastStatus!==null)?.lastStatus??null,
      retryInSeconds:enabled?0:(()=>{const pending=snapshots.filter(account=>account.configured&&!account.exhausted).map(account=>account.retryInSeconds).filter(seconds=>seconds>0);return pending.length?Math.min(...pending):0;})(),
      reason,
      accounts:snapshots.map(account=>Object.freeze({
        keyName:account.keyName,
        configured:account.configured,
        enabled:account.enabled,
        freeCreditGrantUsd:account.freeCreditGrantUsd,
        reservedUsd:account.reservedUsd,
        requestsLast24h:account.requestsLast24h,
        exhausted:account.exhausted,
        budgetCapReached:account.budgetCapReached,
        lastStatus:account.lastStatus,
        retryInSeconds:account.retryInSeconds,
        reason:account.reason
      }))
    });
  }
  return Object.freeze({open,complete,status});
}
