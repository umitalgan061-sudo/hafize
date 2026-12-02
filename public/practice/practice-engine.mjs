export function practiceEngine(){
 const MAX=40;
 const clean=(s,max)=>typeof s==="string"?s.trim().slice(0,max):"";
 function validate(q){
   if(!q||typeof q!=="object")throw Error("Soru geçersiz.");
   const prompt=clean(q.prompt,3000), choices=Array.isArray(q.choices)?q.choices.map(x=>clean(x,500)):[];
   if(!prompt||choices.length<2||choices.length>6||choices.some(x=>!x))throw Error("Soru ve 2–6 dolu seçenek gerekli.");
   if(new Set(choices.map(x=>x.toLocaleLowerCase("tr"))).size!==choices.length)throw Error("Seçenekler farklı olmalı.");
   if(!Number.isInteger(q.key)||q.key<0||q.key>=choices.length)throw Error("Kaynağındaki cevap anahtarını seç.");
   return Object.freeze({prompt,choices:Object.freeze(choices),key:q.key,explanation:clean(q.explanation,2000)});
 }
 function initial(){return {cards:[],answers:[],index:0,phase:"edit",retry:false};}
 function add(s,q){
   if(s.phase!=="edit"||s.cards.length>=MAX)throw Error("En fazla 40 soru eklenebilir; düzenleme modunda olmalısın.");
   return {...s,cards:[...s.cards,validate(q)]};
 }
 function remove(s,i){
   if(s.phase!=="edit"||!Number.isInteger(i)||i<0||i>=s.cards.length)return s;
   return {...s,cards:s.cards.filter((_,j)=>j!==i)};
 }
 function start(s){
   if(!s.cards.length||s.phase!=="edit")return s;
   return {...s,answers:s.cards.map(()=>null),index:0,phase:"practice",retry:false};
 }
 function answer(s,i){
   if(s.phase!=="practice"||s.answers[s.index]!==null||!Number.isInteger(i)||i<0||i>=s.cards[s.index].choices.length)return s;
   const answers=s.answers.slice();answers[s.index]=i;
   return {...s,answers,phase:"feedback"};
 }
 function next(s){
   if(s.phase!=="feedback")return s;
   let i=s.index+1;while(i<s.cards.length&&s.answers[i]!==null)i++;
   return i===s.cards.length?{...s,phase:"summary"}:{...s,index:i,phase:"practice"};
 }
 function stats(s){
   const attempted=s.answers.filter(x=>x!==null).length;
   const correct=s.answers.filter((x,i)=>x!==null&&x===s.cards[i].key).length;
   return {total:s.cards.length,attempted,correct,wrong:attempted-correct,percent:attempted?Math.round(100*correct/attempted):0};
 }
 function retry(s){
   if(s.phase!=="summary")return s;
   const answers=s.answers.map((x,i)=>x===s.cards[i].key?x:null),index=answers.indexOf(null);
   return index<0?s:{...s,answers,index,phase:"practice",retry:true};
 }
 function feedback(s){
   if(s.phase!=="feedback")return null;
   const q=s.cards[s.index];
   return {correct:s.answers[s.index]===q.key,key:q.key,explanation:q.explanation||"Bu soru için kaynak açıklaması eklenmemiş."};
 }
 function back(s){return {...s,answers:[],phase:"edit",index:0,retry:false};}
 return {initial,add,remove,start,answer,next,stats,retry,feedback,back,validate,MAX};
}
