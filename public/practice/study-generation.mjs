export function createStudyGeneration({fetchImpl,bridge,engine}){
 const topics=Object.freeze({geometry:"Temel geometri",arithmetic:"Temel aritmetik",grammar:"Türkçe dil bilgisi",logic:"Temel mantık",science:"Genel fen bilgisi"});
 function config(input){
  if(!input||!Object.hasOwn(topics,input.topic))throw Error("Listeden bir öğrenme konusu seç.");
  if(!Object.hasOwn(bridge.levels,input.level)||!Number.isInteger(input.count)||input.count<1||input.count>5)throw Error("Geçersiz öğrenme ayarı.");
  return {topic:topics[input.topic],level:input.level,count:input.count,mode:"practice"};
 }
 function ensureActive(signal){
  if(signal?.aborted)throw Error("İstek iptal edildi.");
 }
 function parseSse(text){
  if(typeof text!=="string"||text.length>1000000)throw Error("Model akışı geçersiz.");
  let content="",done=false,finish="";
  for(const block of text.split(/\r?\n\r?\n/)){
   const data=block.split(/\r?\n/).filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trimStart()).join("\n");
   if(!data)continue;
   if(done)throw Error("Model akışında bitişten sonra veri var.");
   if(data==="[DONE]"){done=true;continue;}
   let event;try{event=JSON.parse(data)}catch{throw Error("Model akışı okunamadı.");}
   if(!event||typeof event!=="object"||Array.isArray(event)||event.error)throw Error("Model isteği başarısız.");
   const c=event.choices?.[0];
   if(c?.delta?.tool_calls||c?.delta?.function_call)throw Error("Beklenmeyen model eylemi.");
   if(typeof c?.delta?.content==="string"&&c.delta.content){
    if(finish)throw Error("Model akışında sonlandırmadan sonra içerik var.");
    content+=c.delta.content;
   }
   if(typeof c?.finish_reason==="string"){
    if(finish&&finish!==c.finish_reason)throw Error("Model akışı tutarsız.");
    finish=c.finish_reason;
   }
   if(content.length>200000)throw Error("Model yanıtı çok büyük.");
  }
  if(!done||finish!=="stop"||!content.trim())throw Error("Model yanıtı eksik.");
  return content;
 }
 async function read(response,signal,max=1000000){
  if(!response.body?.getReader)throw Error("Yanıt akışı kullanılamıyor.");
  const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let total=0,text="",complete=false;
  try{
   while(true){
    ensureActive(signal);
    const item=await reader.read();
    ensureActive(signal);
    if(item.done){complete=true;break;}
    total+=item.value.byteLength;
    if(total>max)throw Error("Yanıt boyut sınırını aştı.");
    text+=decoder.decode(item.value,{stream:true});
   }
   ensureActive(signal);
   return text+decoder.decode();
  }finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 function status(response){
  if(response.ok)return;
  if(response.status===401||response.status===403)throw Error("Hafize oturumu gerekli; ana sayfadan giriş yap.");
  if(response.status===429)throw Error("İstek sınırı doldu. Daha sonra yeniden dene.");
  throw Error("Hafize isteği başarısız ("+response.status+").");
 }
 async function request(path,init,signal){
  ensureActive(signal);
  const res=await fetchImpl(path,{...init,signal,credentials:"same-origin",cache:"no-store",redirect:"error"});
  if(signal?.aborted){await res.body?.cancel().catch(()=>{});ensureActive(signal);}
  if(!res.ok){await res.body?.cancel().catch(()=>{});status(res);}
  return res;
 }
 async function json(path,signal){
  const res=await request(path,{headers:{Accept:"application/json"}},signal);
  if(!(res.headers.get("content-type")||"").toLowerCase().includes("application/json")){
   await res.body?.cancel().catch(()=>{});throw Error("Hafize sunucu yanıtı beklenen biçimde değil.");
  }
  const obj=JSON.parse(await read(res,signal,500000));
  if(!obj||typeof obj!=="object"||Array.isArray(obj))throw Error("Hafize sunucu yanıtı geçersiz.");
  return obj;
 }
 async function generate(input,{consent=false,capacity=0,signal}={}){
  if(consent!==true)throw Error("Yapay zekâ isteği için açık onay gerekli.");
  const cfg=config(input);
  if(!Number.isInteger(capacity)||capacity<cfg.count||capacity>engine.MAX)throw Error("Soru bankasında yeterli yer yok.");
  ensureActive(signal);
  const session=await json("/api/auth/session",signal);
  if(typeof session.required!=="boolean"||typeof session.authenticated!=="boolean"||(session.required&&(!session.authenticated||typeof session.csrf!=="string"||!session.csrf)))throw Error("Hafize oturumu gerekli; ana sayfadan giriş yap.");
  const [models,agents]=await Promise.all([json("/api/models",signal),json("/api/agents",signal)]);
  const model=models.defaultModel,agentId=agents.defaultAgent;
  if(typeof model!=="string"||!model||model.length>200||typeof agentId!=="string"||!agentId||agentId.length>150)throw Error("Varsayılan model veya ajan bulunamadı.");
  const headers={"Content-Type":"application/json",Accept:"text/event-stream, application/json"};
  if(session.required)headers["X-Hafize-CSRF"]=session.csrf;
  const res=await request("/api/chat",{method:"POST",headers,body:JSON.stringify({model,agentId,provider:"nvidia",messages:[{role:"user",content:bridge.prompt(cfg)}],max_tokens:3500,temperature:0.2})},signal);
  const type=(res.headers.get("content-type")||"").toLowerCase();
  if(!type.includes("text/event-stream")&&!type.includes("application/json")){
   await res.body?.cancel().catch(()=>{});throw Error("Model yanıt biçimi desteklenmiyor.");
  }
  const raw=await read(res,signal);
  const payload=type.includes("application/json")?JSON.parse(raw):null;
  if(payload?.error)throw Error("Model isteği başarısız.");
  const content=type.includes("text/event-stream")?parseSse(raw):payload?.content;
  if(typeof content!=="string")throw Error("Model yanıtı okunamadı.");
  const cards=bridge.parse(content,engine,capacity);
  if(cards.length>cfg.count)throw Error("Model istenenden fazla soru üretti.");
  ensureActive(signal);
  return {raw:content,count:cards.length};
 }
 return {topics,config,parseSse,generate};
}
