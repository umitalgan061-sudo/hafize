export function createStudyGeneration({fetchImpl,bridge,engine}){
 const topics=Object.freeze({geometry:"Temel geometri",arithmetic:"Temel aritmetik",grammar:"Türkçe dil bilgisi",logic:"Temel mantık",science:"Genel fen bilgisi"});
 function config(input){
  if(!input||!Object.hasOwn(topics,input.topic))throw Error("Listeden bir öğrenme konusu seç.");
  if(!Object.hasOwn(bridge.levels,input.level)||!Number.isInteger(input.count)||input.count<1||input.count>5)throw Error("Geçersiz öğrenme ayarı.");
  return {topic:topics[input.topic],level:input.level,count:input.count,mode:"practice"};
 }
 function parseSse(text){
  let content="",done=false,finish="";
  for(const block of text.split(/\r?\n\r?\n/)){
   const data=block.split(/\r?\n/).filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trimStart()).join("\n");
   if(!data)continue;
   if(data==="[DONE]"){done=true;break;}
   let event;try{event=JSON.parse(data)}catch{throw Error("Model akışı okunamadı.");}
   if(event.error)throw Error("Model isteği başarısız.");
   const c=event.choices?.[0];
   if(typeof c?.delta?.content==="string")content+=c.delta.content;
   if(typeof c?.finish_reason==="string")finish=c.finish_reason;
   if(content.length>200000)throw Error("Model yanıtı çok büyük.");
  }
  if(!done||finish==="length"||!content.trim())throw Error("Model yanıtı eksik.");
  return content;
 }
 async function read(response,signal,max=1000000){
  if(!response.body?.getReader)throw Error("Yanıt akışı kullanılamıyor.");
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let total=0,text="",complete=false;
  try{
   while(true){
    if(signal?.aborted)throw Error("İstek iptal edildi.");
    const item=await reader.read();
    if(item.done){complete=true;break;}
    total+=item.value.byteLength;
    if(total>max)throw Error("Yanıt boyut sınırını aştı.");
    text+=decoder.decode(item.value,{stream:true});
   }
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
  const res=await fetchImpl(path,{...init,signal,credentials:"same-origin",cache:"no-store",redirect:"error"});
  if(!res.ok){await res.body?.cancel().catch(()=>{});status(res);}
  return res;
 }
 async function json(path,signal){
  return JSON.parse(await read(await request(path,{headers:{Accept:"application/json"}},signal),signal,500000));
 }
 async function generate(input,{consent=false,capacity=0,signal}={}){
  if(consent!==true)throw Error("Yapay zekâ isteği için açık onay gerekli.");
  const cfg=config(input);
  if(!Number.isInteger(capacity)||capacity<cfg.count||capacity>engine.MAX)throw Error("Soru bankasında yeterli yer yok.");
  const session=await json("/api/auth/session",signal);
  if(typeof session.required!=="boolean"||typeof session.authenticated!=="boolean"||(session.required&&(!session.authenticated||typeof session.csrf!=="string"||!session.csrf)))throw Error("Hafize oturumu gerekli; ana sayfadan giriş yap.");
  const [models,agents]=await Promise.all([json("/api/models",signal),json("/api/agents",signal)]);
  const model=models.defaultModel,agentId=agents.defaultAgent;
  if(typeof model!=="string"||!model||model.length>200||typeof agentId!=="string"||!agentId||agentId.length>150)throw Error("Varsayılan model veya ajan bulunamadı.");
  const headers={"Content-Type":"application/json",Accept:"text/event-stream, application/json"};
  if(session.required)headers["X-Hafize-CSRF"]=session.csrf;
  const res=await request("/api/chat",{method:"POST",headers,body:JSON.stringify({model,agentId,provider:"nvidia",messages:[{role:"user",content:bridge.prompt(cfg)}],max_tokens:3500,temperature:0.2})},signal);
  const raw=await read(res,signal);
  const type=res.headers.get("content-type")||"";
  const content=type.includes("text/event-stream")?parseSse(raw):type.includes("application/json")?JSON.parse(raw).content:null;
  if(typeof content!=="string")throw Error("Model yanıtı okunamadı.");
  const cards=bridge.parse(content,engine,capacity);
  if(cards.length>cfg.count)throw Error("Model istenenden fazla soru üretti.");
  return {raw:content,count:cards.length};
 }
 return {topics,config,parseSse,generate};
}
