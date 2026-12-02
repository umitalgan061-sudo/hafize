import {createStudyGeneration} from './study-generation.mjs';
import {studyBridge} from './study-bridge.mjs';
import {practiceEngine} from './practice-engine.mjs';
function verifyGeneration(g){
 let n=0;const check=(v,m)=>{if(!v)throw Error(m);n++};const rejects=(f,m)=>{let ok=false;try{f()}catch{ok=true}check(ok,m)};
 const a={topic:"geometry",level:"basic",count:3};
 check(g.config(a).topic==="Temel geometri","catalog");
 rejects(()=>g.config({...a,topic:"__proto__"}),"prototype");
 rejects(()=>g.config({...a,topic:"external question"}),"no custom text");
 rejects(()=>g.config({...a,count:6}),"count");
 rejects(()=>g.config({...a,level:"unknown"}),"level");
 const chunk=(delta,finish_reason=null)=>"data: "+JSON.stringify({choices:[{delta:{content:delta},finish_reason}]})+"\n\n";
 const end="data: [DONE]\n\n";
 check(g.parseSse(chunk("a")+chunk("b","stop")+end)==="ab","SSE");
 check(g.parseSse(chunk("ş","stop").replace(/\n/g,"\r\n")+end)==="ş","CRLF");
 rejects(()=>g.parseSse(chunk("a")),"incomplete");
 rejects(()=>g.parseSse(chunk("a","length")+end),"truncated");
 rejects(()=>g.parseSse("data: {oops}\n\n"+end),"malformed");
 rejects(()=>g.parseSse("data: {\"error\":\"error\"}\n\n"+end),"provider error");
 rejects(()=>g.parseSse(end),"empty");
 return n;
}
console.log('Passed '+verifyGeneration(createStudyGeneration({bridge:studyBridge(),engine:practiceEngine()}))+' generation assertions');

async function verifyTransport(create,bridge,engine){
 let n=0;const check=(v,m)=>{if(!v)throw Error(m);n++};const rejects=async(f,m)=>{let ok=false;try{await f()}catch{ok=true}check(ok,m)};
 const payload=JSON.stringify({version:1,questions:[{prompt:"2 + 3?",choices:["4","5"],key:1,explanation:"2 + 3 = 5."}]});
 const config={topic:"geometry",level:"basic",count:1},signal={aborted:false};
 function fixture({session={required:true,authenticated:true,csrf:"test-csrf"},chatStatus=200,chatBody=JSON.stringify({content:payload}),chatType="application/json"}={}){
  const calls=[];
  const fetchImpl=async(path,init)=>{
   calls.push({path,init});
   const data=path==="/api/auth/session"?JSON.stringify(session):path==="/api/models"?JSON.stringify({defaultModel:"test/model"}):path==="/api/agents"?JSON.stringify({defaultAgent:"test-agent"}):chatBody;
   let done=false;
   const reader={read:async()=>done?{done:true}:(done=true,{done:false,value:new TextEncoder().encode(data)}),cancel:async()=>{},releaseLock(){}};
   return {ok:path!=="/api/chat"||chatStatus===200,status:path==="/api/chat"?chatStatus:200,body:{getReader:()=>reader,cancel:async()=>{}},headers:{get:()=>path==="/api/chat"?chatType:"application/json"}};
  };
  return {calls,g:create({fetchImpl,bridge,engine})};
 }
 let f=fixture();await rejects(()=>f.g.generate(config,{consent:false,capacity:10,signal}),"consent denied");check(f.calls.length===0,"no network on denial");
 await rejects(()=>f.g.generate(config,{consent:true,capacity:0,signal}),"capacity denied");check(f.calls.length===0,"no network on capacity failure");
 const result=await f.g.generate(config,{consent:true,capacity:10,signal});check(result.count===1,"valid response");
 check(f.calls.length===4,"bounded request count");
 const chat=f.calls.find(x=>x.path==="/api/chat");check(chat.init.headers["X-Hafize-CSRF"]==="test-csrf","csrf");
 check(f.calls.every(x=>x.init.credentials==="same-origin"&&x.init.redirect==="error"),"origin policy");
 const sent=JSON.parse(chat.init.body);check(sent.messages.length===1&&sent.messages[0].content.includes("Temel geometri"),"fixed topic only");check(!("tools" in sent)&&!("memory" in sent),"no tool or memory request");
 f=fixture({session:{required:true,authenticated:false,csrf:""}});await rejects(()=>f.g.generate(config,{consent:true,capacity:10,signal}),"auth denied");check(f.calls.length===1,"no model call on auth denial");
 f=fixture({chatStatus:429});await rejects(()=>f.g.generate(config,{consent:true,capacity:10,signal}),"rate limit");check(f.calls.length===4,"no retries");
 f=fixture({chatBody:JSON.stringify({content:"invalid"})});await rejects(()=>f.g.generate(config,{consent:true,capacity:10,signal}),"invalid package");
 f=fixture({chatBody:"data: "+JSON.stringify({choices:[{delta:{content:payload},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n",chatType:"text/event-stream"});check((await f.g.generate(config,{consent:true,capacity:10,signal})).count===1,"SSE response");
 f=fixture({chatBody:"data: [DONE]\n\n",chatType:"text/event-stream"});await rejects(()=>f.g.generate(config,{consent:true,capacity:10,signal}),"empty SSE");
 return n;
}

console.log('Passed '+await verifyTransport(createStudyGeneration,studyBridge(),practiceEngine())+' transport assertions');

function verifyHardening(g){
 let n=0;
 const reject=(input,name)=>{try{g.parseSse(input)}catch{n++;return}throw Error(name);};
 const event=x=>"data: "+JSON.stringify(x)+"\n\n";
 const chunk=(content,finish_reason=null)=>event({choices:[{delta:{content},finish_reason}]});
 const done="data: [DONE]\n\n";
 reject(chunk("a")+done,"no finish");
 reject(chunk("a","content_filter")+done,"filtered");
 reject(chunk("a","tool_calls")+done,"tool finish");
 reject(event({choices:[{delta:{tool_calls:[{}]}}]})+done,"unexpected action");
 reject(event(null)+done,"null event");
 reject(chunk("a","stop")+chunk("b")+done,"late content");
 reject(chunk("a","stop")+done+chunk("b"),"late event");
 reject(chunk("a","stop")+done+done,"double done");
 reject(chunk("a","stop")+chunk("","length")+done,"conflicting finish");
 reject("x".repeat(1000001),"oversized stream");
 reject(chunk("x".repeat(200001),"stop")+done,"oversized content");
 if(g.parseSse(chunk("a","stop")+event({choices:[],usage:{total_tokens:2}})+done)!=="a")throw Error("usage frame");
 return n+1;
}
async function verifyCancellation(create,bridge,engine){
 let n=0;const assert=(v,m)=>{if(!v)throw Error(m);n++};
 const config={topic:"geometry",level:"basic",count:1};
 const input={consent:true,capacity:10,signal:{aborted:false}};
 const payload=JSON.stringify({version:1,questions:[{prompt:"2+2?",choices:["3","4"],key:1,explanation:"2+2=4."}]});
 function setup({abortAt="",badType="",nullSession=false,failJson=false}={}){
  const calls=[],signal={aborted:false};let cancelled=0;
  const fetchImpl=async(path)=>{
   calls.push(path);if(abortAt===path+":fetch")signal.aborted=true;
   const data=path==="/api/auth/session"?JSON.stringify(nullSession?null:{required:false,authenticated:true}):path==="/api/models"?JSON.stringify({defaultModel:"test"}):path==="/api/agents"?JSON.stringify({defaultAgent:"default"}):JSON.stringify({content:payload,...(failJson?{error:"failed"}:{})});
   let done=false;
   const reader={read:async()=>{if(abortAt===path+":read")signal.aborted=true;if(done)return {done:true};done=true;return {done:false,value:new TextEncoder().encode(data)}},cancel:async()=>{cancelled++},releaseLock(){}};
   return {ok:true,status:200,body:{getReader:()=>reader,cancel:async()=>{cancelled++}},headers:{get:()=>badType===path?"text/html":"application/json"}};
  };
  return {g:create({fetchImpl,bridge,engine}),calls,signal,cancelled:()=>cancelled};
 }
 async function reject(f,m){let failed=false;try{await f.g.generate(config,{...input,signal:f.signal})}catch{failed=true}assert(failed,m)}
 let f=setup();f.signal.aborted=true;await reject(f,"pre-aborted");assert(f.calls.length===0,"no fetch");
 f=setup({abortAt:"/api/auth/session:fetch"});await reject(f,"abort fetch");assert(f.calls.length===1&&f.cancelled()===1,"cancel response");
 f=setup({abortAt:"/api/auth/session:read"});await reject(f,"abort read");assert(f.calls.length===1&&f.cancelled()===1,"cancel reader");
 f=setup({badType:"/api/auth/session"});await reject(f,"bad auth mime");assert(f.calls.length===1&&f.cancelled()===1,"reject auth before reading");
 f=setup({nullSession:true});await reject(f,"null auth");assert(f.calls.length===1,"null auth no model");
 f=setup({badType:"/api/chat"});await reject(f,"bad chat mime");assert(f.cancelled()===1,"cancel bad body");
 f=setup({failJson:true});await reject(f,"error field");
 f=setup({abortAt:"/api/chat:read"});await reject(f,"abort content");assert(f.cancelled()===1,"cancel content");
 return n;
}
console.log('Passed '+verifyHardening(createStudyGeneration({bridge:studyBridge(),engine:practiceEngine()}))+' hardening assertions');
console.log('Passed '+await verifyCancellation(createStudyGeneration,studyBridge(),practiceEngine())+' cancellation assertions');
