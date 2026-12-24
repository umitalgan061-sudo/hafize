// OpenAI-compatible local inference for LM Studio, llama.cpp and vLLM.
// Only loopback endpoints are accepted; the browser never receives local credentials.
const ID=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const MAX_BYTES=2*1024*1024;
function invalid(field:string):never{throw Error('INVALID_LOCAL_PROVIDER:'+field);}
function object(value:unknown):Record<string,unknown>|null{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function validModel(value:unknown):value is string{return typeof value==='string'&&ID.test(value)&&value.split('/').every(part=>part!=='.'&&part!=='..'&&part.length>0);}
function normalizeBase(value:unknown):string{
 if(typeof value!=='string')return invalid('baseUrl');
 let url:URL;try{url=new URL(value);}catch{return invalid('baseUrl');}
 const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 if(!['http:','https:'].includes(url.protocol)||!loopback||url.username||url.password||url.search||url.hash||!['/','/v1','/v1/'].includes(url.pathname))return invalid('baseUrl');
 return url.origin+'/v1';
}
function normalizeKey(value:unknown):string{
 if(value===undefined||value===null||value==='')return '';
 if(typeof value!=='string')return invalid('apiKey');
 const key=value.trim();if(!key||key.length>512||/[\\r\\n]/.test(key))return invalid('apiKey');return key;
}
function normalizePayload(value:unknown):Record<string,unknown>{
 const p=object(value);
 if(!p||Object.keys(p).some(k=>!['model','messages','stream','temperature','top_p','max_tokens'].includes(k)))return invalid('payload.field');
 if(!validModel(p.model))return invalid('model');
 if(p.stream!==undefined&&p.stream!==false)return invalid('stream');
 if(!Array.isArray(p.messages)||p.messages.length<1||p.messages.length>100)return invalid('messages');
 let total=0;
 const messages=p.messages.map(raw=>{
  const m=object(raw);
  if(!m||!['system','user','assistant'].includes(String(m.role))||typeof m.content!=='string'||!m.content||m.content.length>50000)return invalid('messages.content');
  total+=m.content.length;return{role:m.role,content:m.content};
 });
 if(total>400000)return invalid('messages.size');
 const body:Record<string,unknown>={model:p.model,messages,stream:false};
 for(const [key,min,max] of [['temperature',0,2],['top_p',0,1],['max_tokens',1,8192]] as const){
  const n=p[key];if(n===undefined)continue;
  if(typeof n!=='number'||!Number.isFinite(n)||(key==='max_tokens'&&!Number.isInteger(n)))return invalid(key);
  body[key]=Math.max(min,Math.min(max,n));
 }
 return body;
}
async function boundedJson(response:Response):Promise<Record<string,unknown>>{
 if(!response.body)throw Error('INVALID_LOCAL_PROVIDER_RESPONSE');
 const reader=response.body.getReader(),decoder=new TextDecoder();let text='',bytes=0;
 try{while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>MAX_BYTES){await reader.cancel();throw Error('INVALID_LOCAL_PROVIDER_RESPONSE');}text+=decoder.decode(next.value,{stream:true});}text+=decoder.decode();}
 finally{reader.releaseLock();}
 try{const result=object(JSON.parse(text));if(result)return result;}catch{}
 throw Error('INVALID_LOCAL_PROVIDER_RESPONSE');
}
export function createLocalOpenAICompatibleProvider({baseUrl='http://127.0.0.1:1234/v1',apiKey,fetchImpl=globalThis.fetch}:{baseUrl?:unknown;apiKey?:unknown;fetchImpl?:typeof fetch}={}){
 const base=normalizeBase(baseUrl),key=normalizeKey(apiKey);
 async function send(path:'/models'|'/chat/completions',body?:Record<string,unknown>,signal?:AbortSignal){
  const timeout=AbortSignal.timeout(body?120000:8000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  const headers:Record<string,string>={Accept:'application/json'};
  if(body)headers['Content-Type']='application/json';if(key)headers.Authorization='Bearer '+key;
  let response:Response;
  try{response=await fetchImpl(base+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{}),signal:requestSignal,redirect:'error',cache:'no-store'});}
  catch(error){if(signal?.aborted)throw error;if(timeout.aborted)throw Error('LOCAL_PROVIDER_TIMEOUT');throw Error('LOCAL_PROVIDER_UNAVAILABLE');}
  if(!response.ok){await response.body?.cancel().catch(()=>{});if([401,403].includes(response.status))throw Error('LOCAL_PROVIDER_AUTH_REJECTED');if(response.status===429)throw Error('LOCAL_PROVIDER_BUSY');throw Error('LOCAL_PROVIDER_ERROR');}
  return boundedJson(response);
 }
 async function models(signal?:AbortSignal):Promise<readonly string[]>{
  const result=await send('/models',undefined,signal);if(!Array.isArray(result.data))throw Error('INVALID_LOCAL_PROVIDER_RESPONSE');
  const ids=result.data.flatMap(raw=>{const id=object(raw)?.id;return validModel(id)?[id]:[];});
  return Object.freeze([...new Set(ids)].slice(0,200));
 }
 async function complete(value:unknown,signal?:AbortSignal){
  const body=normalizePayload(value),data=await send('/chat/completions',body,signal);
  const choice=Array.isArray(data.choices)?object(data.choices[0]):null,message=object(choice?.message);
  if(!message||message.role!=='assistant'||typeof message.content!=='string'||!message.content.trim())throw Error('INVALID_LOCAL_PROVIDER_RESPONSE');
  return{id:typeof data.id==='string'?data.id:'local-openai-compatible',object:'chat.completion',model:typeof data.model==='string'?data.model:body.model,choices:[{index:0,message:{role:'assistant',content:message.content},finish_reason:typeof choice?.finish_reason==='string'?choice.finish_reason:'stop'}]};
 }
 return Object.freeze({kind:'local' as const,baseUrl:base,models,complete});
}
