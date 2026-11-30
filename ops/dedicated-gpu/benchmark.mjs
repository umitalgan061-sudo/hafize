// Run only on an approved GPU Space with a server-side key. No calls by default.
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
export const MODEL=process.env.HAFIZE_DEDICATED_CHAT_MODEL??'hafize-gemma-26b';
const MODELS=new Set(['hafize-gemma-e4b','hafize-gemma-26b','hafize-gemma-31b','hafize-qwen-80b']);
export const CASES=[
 {id:'tr-short',messages:[{role:'user',content:'Sadece şu kelimeyi yaz: Merhaba'}],expected:'merhaba'},
 {id:'math',messages:[{role:'user',content:'17 ile 19 çarpımını yalnızca sayı olarak yaz.'}],expected:'323'},
 {id:'memory',messages:[{role:'user',content:'Proje kodumuz TURUNCU-42.'},{role:'assistant',content:'Not aldım.'},{role:'user',content:'Proje kodunu aynen yaz.'}],expected:'turuncu-42'},
 {id:'tr-voice',messages:[{role:'user',content:'Bugün biraz yoruldum, bana Türkçe ve kısa bir öneri ver.'}]},
 {id:'coding',messages:[{role:'user',content:'JavaScript dizisinin uzunluğunu veren özelliğin adını yaz.'}],expected:'length'}
];
export async function measure(base,key,test,fetchImpl=fetch){
 const start=performance.now();const r=await fetchImpl(base+'/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({model:MODEL,messages:test.messages,temperature:0,stream:true,max_tokens:128,stream_options:{include_usage:true}})});
 if(!r.ok||!r.body||!r.headers.get('content-type')?.includes('text/event-stream'))throw Error('INFERENCE_HTTP_'+r.status);
 let first=null,content='',buffer='',done=false,tokens=null,identity=false;
 const decoder=new TextDecoder();
 const event=line=>{
  if(!line.startsWith('data:'))return;
  const data=line.slice(5).trim();if(data==='[DONE]'){done=true;return;}if(!data)return;
  const j=JSON.parse(data);if(j.error)throw Error('INFERENCE_EVENT_ERROR');
  if(j.model){if(j.model!==MODEL)throw Error('MODEL_MISMATCH');identity=true;}
  const c=j.choices?.[0]?.delta?.content;if(typeof c==='string'){if(first===null&&c.trim())first=performance.now()-start;content+=c;}
  if(Number.isInteger(j.usage?.completion_tokens)&&j.usage.completion_tokens>0)tokens=j.usage.completion_tokens;
 };
 for await(const chunk of r.body){buffer+=decoder.decode(chunk,{stream:true});if(buffer.length>256000)throw Error('SSE_BUFFER_LIMIT');let at;while((at=buffer.indexOf('\n'))>=0){event(buffer.slice(0,at).trimEnd());buffer=buffer.slice(at+1);}}
 buffer+=decoder.decode();if(buffer.trim())event(buffer);
 if(!done||first===null||!identity)throw Error('INCOMPLETE_OR_UNVERIFIED_STREAM');
 const total=performance.now()-start;
 return {id:test.id,firstMs:Math.round(first),totalMs:Math.round(total),tokens,overallTokensPerSecond:tokens?+(tokens/(total/1000)).toFixed(2):null,passed:test.expected?content.toLocaleLowerCase('tr-TR').includes(test.expected):null};
}
export async function run(){
 if(!MODELS.has(MODEL))throw Error('INVALID_MODEL_PROFILE');
 const raw=process.env.HAFIZE_DEDICATED_CHAT_URL||'',key=process.env.HAFIZE_DEDICATED_CHAT_KEY||'';
 const url=new URL(raw);if(url.protocol!=='https:'||!/^[-a-z0-9]+\.hf\.space$/i.test(url.hostname)||url.port||url.username||url.password||url.search||url.hash||!['/','/v1','/v1/'].includes(url.pathname)||!/^[-A-Za-z0-9_]{32,256}$/.test(key))throw Error('INVALID_CONFIG');
 const base=url.origin+'/v1';
 const unauthorized=await fetch(base+'/models',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer invalid-key'}});await unauthorized.body?.cancel();if(![401,403].includes(unauthorized.status))throw Error('AUTH_GATE_FAILED');
 const models=await fetch(base+'/models',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+key}});if(!models.ok||!(await models.json()).data?.some(x=>x.id===MODEL))throw Error('MODEL_DISCOVERY_FAILED');
 const rows=[];for(let repeat=0;repeat<3;repeat++)for(const test of CASES)rows.push({repeat,...await measure(base,key,test)});
 console.log(JSON.stringify({model:MODEL,measuredAt:new Date().toISOString(),profile:process.env.HAFIZE_BENCH_PROFILE||'unspecified',rows},null,2));
 if(rows.some(r=>r.passed===false))process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run().catch(e=>{console.error(e.message);process.exitCode=1;});
