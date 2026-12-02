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
