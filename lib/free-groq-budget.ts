import {GPT_OSS_120B,GPT_OSS_20B,QWEN_GROQ_27B} from './model-ids.ts';
// Shared admission guard for the existing Groq credential. Local caps are deliberately
// below the published free tier; they do not verify the account's actual billing plan.
const MINUTE=60_000,DAY=86_400_000;
export const FREE_GROQ_MODELS=[GPT_OSS_120B,GPT_OSS_20B,QWEN_GROQ_27B] as const;
type Entry={at:number;tokens:number};
type Bucket={entries:Entry[];active:number;pausedUntil:number;remainingTokens:number|null;remainingRequests:number|null;tokensReset:number;requestsReset:number};
type Lane='chat'|'agent'|'probe';
function resetMs(value:string|null,now:number):number{
  if(!value)return now+MINUTE;
  let total=0,matched='';
  for(const m of value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)){
    matched+=m[0];total+=Number(m[1])*(({ms:1,s:1000,m:MINUTE,h:60*MINUTE,d:DAY} as Record<string,number>)[m[2]!]??0);
  }
  if(matched===value&&Number.isFinite(total))return now+Math.max(1000,total);
  const date=Date.parse(value);return Number.isFinite(date)?Math.max(now+1000,date):now+MINUTE;
}
function retryUntil(value:string|null,now:number){
  return value&&/^\d+(?:\.\d+)?$/.test(value)?now+Math.max(1000,Number(value)*1000):resetMs(value,now);
}
export function createFreeGroqBudget({send=fetch,now=Date.now,rpm=24,tpm=7000,rpd=800,tpd=160000,maxActive=5}:{
  send?:typeof fetch;now?:()=>number;rpm?:number;tpm?:number;rpd?:number;tpd?:number;maxActive?:number
}={}){
  const buckets=new Map<string,Bucket>(FREE_GROQ_MODELS.map(m=>[m,{entries:[],active:0,pausedUntil:0,remainingTokens:null,remainingRequests:null,tokensReset:0,requestsReset:0}]));
  let totalActive=0,agentActive=0,authUntil=0;
  const prune=(b:Bucket,t:number)=>{
    b.entries=b.entries.filter(e=>e.at>t-DAY);
    if(t>=b.tokensReset)b.remainingTokens=null;
    if(t>=b.requestsReset)b.remainingRequests=null;
  };
  const used=(b:Bucket,t:number)=>{const recent=b.entries.filter(e=>e.at>t-MINUTE);return {rpm:recent.length,tpm:recent.reduce((a,e)=>a+e.tokens,0),rpd:b.entries.length,tpd:b.entries.reduce((a,e)=>a+e.tokens,0)};};
  function limited(){return new Response(JSON.stringify({error:{code:'HAFIZE_FREE_BUDGET'}}),{status:429,headers:{'content-type':'application/json','retry-after':'5'}});}
  const transport=(lane:Lane):typeof fetch=>async(input,init)=>{
    const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    if(url!=='https://api.groq.com/openai/v1/chat/completions')return send(input,init);
    init?.signal?.throwIfAborted();
    let p:Record<string,unknown>;try{p=JSON.parse(String(init?.body));}catch{return new Response(null,{status:400});}
    if(!p||typeof p!=='object'||Array.isArray(p))return new Response(null,{status:400});
    const b=buckets.get(String(p.model));if(!b)return new Response(null,{status:403});
    const t=now();prune(b,t);const u=used(b,t);
    const output=Number(p.max_completion_tokens??p.max_tokens);
    if(!Number.isSafeInteger(output)||output<1)return new Response(null,{status:400});
    const tokens=Math.ceil(new TextEncoder().encode(JSON.stringify(p)).length/3)+output;
    // Keep one transport slot and a modest token/request reserve on the two chat models.
    const reserve=lane!=='chat'&&p.model!==QWEN_GROQ_27B;
    const tokenCap=reserve?Math.max(1,tpm-1000):tpm;
    const requestCap=reserve?Math.max(1,rpm-3):rpm;
    // No paid-tier spillover.
    if(t<Math.max(authUntil,b.pausedUntil)||totalActive>=maxActive||lane!=='chat'&&agentActive>=Math.max(1,maxActive-1)||
       u.rpm>=requestCap||u.rpd>=rpd||u.tpm+tokens>tokenCap||u.tpd+tokens>tpd||
       b.remainingTokens!==null&&b.remainingTokens<tokens||b.remainingRequests!==null&&b.remainingRequests<1)return limited();
    const entry={at:t,tokens};b.entries.push(entry);
    if(b.remainingTokens!==null)b.remainingTokens=Math.max(0,b.remainingTokens-tokens);
    if(b.remainingRequests!==null)b.remainingRequests=Math.max(0,b.remainingRequests-1);
    totalActive++;b.active++;if(lane!=='chat')agentActive++;
    let released=false;
    const release=()=>{if(released)return;released=true;totalActive--;b.active--;if(lane!=='chat')agentActive--;init?.signal?.removeEventListener('abort',release);};
    init?.signal?.addEventListener('abort',release,{once:true});
    try{
      const r=await send(input,init);
      if(init?.signal?.aborted){await r.body?.cancel().catch(()=>{});init.signal.throwIfAborted();}
      const at=now();
      if(r.status===401||r.status===403)authUntil=Math.max(authUntil,at+MINUTE);
      if(r.status===429)b.pausedUntil=Math.max(b.pausedUntil,retryUntil(r.headers.get('retry-after'),at));
      for(const [kind,remaining,reset] of [['tokens','x-ratelimit-remaining-tokens','x-ratelimit-reset-tokens'],['requests','x-ratelimit-remaining-requests','x-ratelimit-reset-requests']] as const){
        const raw=r.headers.get(remaining);if(raw===null||!/^\d+$/.test(raw))continue;
        const n=Number(raw),until=resetMs(r.headers.get(reset),at);
        // Concurrent replies can arrive out of order; never increase an unexpired allowance.
        if(kind==='tokens'){b.remainingTokens=b.remainingTokens===null||at>=b.tokensReset?n:Math.min(n,b.remainingTokens);b.tokensReset=Math.max(b.tokensReset,until);}
        else{b.remainingRequests=b.remainingRequests===null||at>=b.requestsReset?n:Math.min(n,b.remainingRequests);b.requestsReset=Math.max(b.requestsReset,until);}
      }
      if(!r.body){release();return r;}
      const reader=r.body.getReader();
      const stream=new ReadableStream<Uint8Array>({
        async pull(controller){try{const v=await reader.read();if(v.done){release();controller.close();}else controller.enqueue(v.value);}catch(e){release();controller.error(e);}},
        async cancel(reason){try{await reader.cancel(reason);}finally{release();}}
      });
      return new Response(stream,{status:r.status,statusText:r.statusText,headers:r.headers});
    }catch(e){release();throw e;}
  };
  return {transport,status:()=>({active:totalActive,agentActive,maxActive,rpm,tpm,rpd,tpd,models:[...buckets].map(([model,b])=>{const t=now();prune(b,t);return {model,active:b.active,...used(b,t),remainingTokens:b.remainingTokens,remainingRequests:b.remainingRequests,retryInMs:Math.max(0,Math.max(authUntil,b.pausedUntil)-t)};})})};
}
