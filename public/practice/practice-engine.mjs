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
 function initial(){return {cards:[],answers:[],index:0,phase:"edit",retry:false,round:0,firstPass:null};}
 function update(s,i,q){
   if(s.phase!=="edit"||!Number.isInteger(i)||i<0||i>=s.cards.length)throw Error("Soru düzenlenemedi.");
   const card=validate(q);
   return {...s,cards:s.cards.map((old,j)=>j===i?card:old)};
 }
 function move(s,i,direction){
   if(s.phase!=="edit"||!Number.isInteger(i)||![-1,1].includes(direction)||i<0||i>=s.cards.length||i+direction<0||i+direction>=s.cards.length)return s;
   const cards=s.cards.slice();
   [cards[i],cards[i+direction]]=[cards[i+direction],cards[i]];
   return {...s,cards};
 }
 function shuffle(s,random=Math.random){
   if(s.phase!=="edit")return s;
   const cards=s.cards.slice();
   for(let i=cards.length-1;i>0;i--){
     const value=random();
     if(!Number.isFinite(value)||value<0||value>=1)throw Error("Geçersiz karıştırma değeri.");
     const j=Math.floor(value*(i+1));
     [cards[i],cards[j]]=[cards[j],cards[i]];
   }
   return {...s,cards};
 }
 function skip(s){
   if(s.phase!=="practice"||s.answers[s.index]!==null)return s;
   const answers=s.answers.slice();answers[s.index]=-1;
   return {...s,answers,phase:"feedback"};
 }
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
   return {...s,answers:s.cards.map(()=>null),index:0,phase:"practice",retry:false,round:1,firstPass:null};
 }
 function answer(s,i){
   if(s.phase!=="practice"||s.answers[s.index]!==null||!Number.isInteger(i)||i<0||i>=s.cards[s.index].choices.length)return s;
   const answers=s.answers.slice();answers[s.index]=i;
   return {...s,answers,phase:"feedback"};
 }
 function next(s){
   if(s.phase!=="feedback")return s;
   let i=s.index+1;while(i<s.cards.length&&s.answers[i]!==null)i++;
   if(i!==s.cards.length)return {...s,index:i,phase:"practice"};
   const done={...s,phase:"summary"};
   return s.firstPass===null?{...done,firstPass:Object.freeze(stats(done))}:done;
 }
 function stats(s){
   const attempted=s.answers.filter(x=>x!==null).length;
   const correct=s.answers.filter((x,i)=>x!==null&&x===s.cards[i].key).length;
   const skipped=s.answers.filter(x=>x===-1).length;
   return {total:s.cards.length,attempted,correct,wrong:attempted-correct-skipped,skipped,percent:attempted?Math.round(100*correct/attempted):0};
 }
 function retry(s){
   if(s.phase!=="summary")return s;
   const answers=s.answers.map((x,i)=>x===s.cards[i].key?x:null),index=answers.indexOf(null);
   return index<0?s:{...s,answers,index,phase:"practice",retry:true,round:s.round+1};
 }
 function feedback(s){
   if(s.phase!=="feedback")return null;
   const q=s.cards[s.index];
   return {correct:s.answers[s.index]===q.key,skipped:s.answers[s.index]===-1,key:q.key,explanation:q.explanation||"Bu soru için kaynak açıklaması eklenmemiş."};
 }
 function back(s){return {...s,answers:[],phase:"edit",index:0,retry:false,round:0,firstPass:null};}
 return {initial,add,remove,update,move,shuffle,start,answer,skip,next,stats,retry,feedback,back,validate,MAX};
}
