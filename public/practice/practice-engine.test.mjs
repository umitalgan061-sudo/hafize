import {practiceEngine} from './practice-engine.mjs';
function verify(e){
 let n=0;const check=(v,msg)=>{if(!v)throw Error(msg);n++};
 const invalid=q=>{try{e.validate(q);return false}catch{return true}};
 const q={prompt:"2 + 3?",choices:["4","5","6"],key:1,explanation:"2 + 3 = 5."};
 let s=e.initial();check(e.start(s)===s,"empty start");check(invalid(null),"null");
 check(invalid({...q,prompt:" "}),"blank question");check(invalid({...q,choices:["a"]}),"few choices");check(invalid({...q,choices:["a","A"]}),"duplicate");check(invalid({...q,key:4}),"invalid key");check(invalid({...q,key:"1"}),"string key");check(invalid({...q,choices:["a"," "]}),"blank option");
 s=e.add(s,q);s=e.add(s,{...q,prompt:"3+2?"});check(s.cards.length===2,"add");check(e.remove(s,3)===s,"bad remove");check(e.remove(s,1).cards.length===1,"remove");
 s=e.start(s);check(s.phase==="practice","start");check(e.next(s)===s,"next before answer");check(e.feedback(s)===null,"no early feedback");check(e.answer(s,5)===s,"out of range");
 s=e.answer(s,0);check(!e.feedback(s).correct,"wrong");check(e.answer(s,1)===s,"locked choice");check(e.feedback(s).key===1,"key");s=e.next(s);check(s.index===1,"next");s=e.answer(s,1);check(e.feedback(s).correct,"right");s=e.next(s);check(s.phase==="summary","summary");check(e.stats(s).percent===50,"score");
 s=e.retry(s);check(s.index===0&&s.answers[1]===1,"retry wrong only");s=e.answer(s,1);s=e.next(s);check(s.phase==="summary"&&e.stats(s).percent===100,"retry completed");check(e.retry(s)===s,"no mistakes");check(e.back(s).answers.length===0,"clear attempts");check(e.initial().cards.length===0,"reset");
 const x=e.validate({...q,prompt:"x".repeat(4000)});check(x.prompt.length===3000,"bounded question");check(Object.isFrozen(x.choices),"immutable choices");let full=e.initial();for(let i=0;i<e.MAX;i++)full=e.add(full,q);try{e.add(full,q);throw Error("capacity not rejected")}catch(err){check(err.message.includes("40"),"cap")};
 return n;
}
console.log('Passed '+verify(practiceEngine())+' assertions');
