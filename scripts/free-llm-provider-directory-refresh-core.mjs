export const FREE_LLM_DIRECTORY_SOURCE_URL='https://raw.githubusercontent.com/open-free-llm-api/awesome-freellm-apis/main/status.json';
export const FREE_LLM_DIRECTORY_MAX_AGE_DAYS=14;
export const FREE_LLM_DIRECTORY_MAX_BYTES=64*1024;
const STATUSES=new Set(['Operational','Degraded','Offline']);
function isObject(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function dateOnly(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;const time=Date.parse(value+'T00:00:00.000Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:NaN;}
export function validateFreeLlmDirectory(payload,{now=Date.now(),maxAgeDays=FREE_LLM_DIRECTORY_MAX_AGE_DAYS}={}){
 if(!isObject(payload)||!isObject(payload.summary)||!Array.isArray(payload.providers))throw new Error('FREE_LLM_DIRECTORY_SCHEMA_INVALID');
 const catalogTime=dateOnly(payload.catalog_updated_at),generatedTime=dateOnly(payload.generated_at);
 if(!Number.isFinite(catalogTime)||!Number.isFinite(generatedTime)||catalogTime>now||generatedTime>now||now-catalogTime>maxAgeDays*86_400_000)throw new Error('FREE_LLM_DIRECTORY_STALE_OR_FUTURE');
 if(typeof payload.dashboard_url!=='string'||!payload.dashboard_url.startsWith('https://'))throw new Error('FREE_LLM_DIRECTORY_DASHBOARD_INVALID');
 if(payload.providers.length<1||payload.providers.length>100)throw new Error('FREE_LLM_DIRECTORY_PROVIDER_COUNT_INVALID');
 const slugs=new Set();let freeModels=0;const statuses={Operational:0,Degraded:0,Offline:0};
 for(const provider of payload.providers){
  if(!isObject(provider)||typeof provider.provider!=='string'||!provider.provider.trim()||provider.provider.length>120||typeof provider.slug!=='string'||! /^[a-z0-9][a-z0-9()_-]{0,80}$/i.test(provider.slug)||slugs.has(provider.slug.toLowerCase()))throw new Error('FREE_LLM_DIRECTORY_PROVIDER_INVALID');
  slugs.add(provider.slug.toLowerCase());
  if(!STATUSES.has(provider.status))throw new Error('FREE_LLM_DIRECTORY_STATUS_INVALID');
  if(!Number.isSafeInteger(provider.free_models_count)||provider.free_models_count<0||!Number.isSafeInteger(provider.max_context)||provider.max_context<0)throw new Error('FREE_LLM_DIRECTORY_COUNTS_INVALID');
  if(!Array.isArray(provider.verified_protocols)||provider.verified_protocols.length<1||provider.verified_protocols.length>10||provider.verified_protocols.some(x=>typeof x!=='string'||!x.trim()||x.length>200))throw new Error('FREE_LLM_DIRECTORY_PROTOCOLS_INVALID');
  if(typeof provider.tagline!=='string'||provider.tagline.length>600)throw new Error('FREE_LLM_DIRECTORY_TAGLINE_INVALID');
  for(const field of ['base_url','api_key_url']){
   const value=provider[field];
   if(typeof value!=='string'||value.length>600)throw new Error('FREE_LLM_DIRECTORY_URL_INVALID');
   if(value){let url;try{url=new URL(value);}catch{throw new Error('FREE_LLM_DIRECTORY_URL_INVALID');}if(url.protocol!=='https:'||url.username||url.password)throw new Error('FREE_LLM_DIRECTORY_URL_INVALID');}
  }
  freeModels+=provider.free_models_count;statuses[provider.status]++;
 }
 const summary=payload.summary;
 if(!Number.isSafeInteger(summary.total_providers)||summary.total_providers!==payload.providers.length||!Number.isSafeInteger(summary.total_free_models)||summary.total_free_models!==freeModels||summary.operational!==statuses.Operational||summary.degraded!==statuses.Degraded||summary.offline!==statuses.Offline)throw new Error('FREE_LLM_DIRECTORY_SUMMARY_MISMATCH');
 return payload;
}
export async function readBoundedResponse(response){
 if(!response?.ok)throw new Error('FREE_LLM_DIRECTORY_FETCH_FAILED');
 const declared=Number(response.headers?.get?.('content-length')??0);
 if(declared>FREE_LLM_DIRECTORY_MAX_BYTES)throw new Error('FREE_LLM_DIRECTORY_TOO_LARGE');
 if(!response.body)throw new Error('FREE_LLM_DIRECTORY_EMPTY');
 const reader=response.body.getReader(),decoder=new TextDecoder();let text='',bytes=0;
 try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>FREE_LLM_DIRECTORY_MAX_BYTES){await reader.cancel();throw new Error('FREE_LLM_DIRECTORY_TOO_LARGE');}text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();}
 finally{reader.releaseLock();}
 return text;
}
export function serializeFreeLlmDirectory(payload){
 return '// Generated from open-free-llm-api/awesome-freellm-apis/status.json. Do not edit by hand.\n// Provider metadata never activates a model or changes pinned runtime endpoints.\nexport const FREE_LLM_PROVIDER_DIRECTORY_SNAPSHOT = '+JSON.stringify(payload,null,2)+' as const;\n';
}
