import {practiceEngine} from "./practice-engine.mjs";
const e=practiceEngine(),el=id=>document.getElementById(id);
let s=e.initial(),url=null,version=0;
const letters="ABCDEF";
function clearImage(){
 version++;if(url){URL.revokeObjectURL(url);url=null}el("image").removeAttribute("src");el("preview").hidden=true;el("file").value="";el("image-status").textContent="";
}
el("permission").addEventListener("change",()=>{el("file").disabled=!el("permission").checked;if(el("file").disabled)clearImage()});
el("clear-image").addEventListener("click",clearImage);
el("file").addEventListener("change",async()=>{
 const f=el("file").files[0];clearImage();const v=version;
 if(!f||!el("permission").checked)return;
 if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size>8*1024*1024||!f.size){el("image-status").textContent="Desteklenmeyen veya fazla büyük dosya.";return}
 let bitmap;
 try{
  bitmap=await createImageBitmap(f);
  if(v!==version||!el("permission").checked)return;
  if(bitmap.width*bitmap.height>24000000)throw Error("size");
  url=URL.createObjectURL(f);el("image").src=url;el("preview").hidden=false;el("image-status").textContent="Yerel önizleme hazır. Dosya gönderilmedi.";
 }catch{if(v===version)el("image-status").textContent="Görsel açılamadı veya boyut sınırını aşıyor."}
 finally{bitmap?.close()}
});
window.addEventListener("pagehide",clearImage);
function options(){return el("options").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)}
function keys(){
 const key=el("key"),prev=key.value;key.replaceChildren(new Option("Seç",""));
 options().slice(0,6).forEach((_,i)=>key.add(new Option(letters[i],String(i))));key.value=prev;
}
el("options").addEventListener("input",keys);
el("editor-form").addEventListener("submit",ev=>{
 ev.preventDefault();
 try{s=e.add(s,{prompt:el("question").value,choices:options(),key:el("key").value===""?-1:Number(el("key").value),explanation:el("explanation").value});ev.target.reset();keys();el("editor-status").textContent="Soru eklendi.";render()}
 catch(err){el("editor-status").textContent=err.message}
});
el("example").addEventListener("click",()=>{
 try{s=e.add(s,{prompt:"Bir üçgenin iç açıları toplamı kaç derecedir?",choices:["90","120","180","360"],key:2,explanation:"Öklid geometrisinde üçgenin iç açıları toplamı 180 derecedir."});render()}catch(err){el("editor-status").textContent=err.message}
});
el("begin").addEventListener("click",()=>{s=e.start(s);render(true)});
el("next").addEventListener("click",()=>{s=e.next(s);render(true)});
el("retry").addEventListener("click",()=>{s=e.retry(s);render(true)});
for(const id of ["back","edit"])el(id).addEventListener("click",()=>{s=e.back(s);render()});
function render(focus=false){
 const editing=s.phase==="edit",summary=s.phase==="summary";
 el("editor").hidden=!editing;el("practice").hidden=editing||summary;el("summary").hidden=!summary;
 el("begin").disabled=!s.cards.length;
 const bank=el("bank");bank.replaceChildren();
 s.cards.forEach((q,i)=>{const li=document.createElement("li"),b=document.createElement("button");li.textContent=q.prompt;b.textContent="Kaldır";b.setAttribute("aria-label",(i+1)+". soruyu kaldır");b.addEventListener("click",()=>{s=e.remove(s,i);render()});li.append(b);bank.append(li)});
 if(editing)return;
 const stats=e.stats(s);
 if(summary){
  el("score").textContent=stats.correct+" / "+stats.total+" doğru • "+stats.wrong+" yanlış • %"+stats.percent;
  const mistakes=el("mistakes");mistakes.replaceChildren();s.cards.forEach((q,i)=>{if(s.answers[i]!==q.key){const li=document.createElement("li");li.textContent=q.prompt+" — Kaynak cevabı: "+q.choices[q.key];mistakes.append(li)}});
  el("retry").disabled=!stats.wrong;if(focus)el("summary-title").focus();return;
 }
 const q=s.cards[s.index],f=e.feedback(s);
 el("counter").textContent=(s.index+1)+". soru / "+stats.total+(s.retry?" • Tekrar":"");el("progress").max=stats.total;el("progress").value=stats.attempted;
 el("prompt").textContent=q.prompt;el("choices").replaceChildren();
 q.choices.forEach((x,i)=>{
  const b=document.createElement("button");b.textContent=letters[i]+") "+x;b.disabled=!!f;
  if(f){if(i===q.key){b.className="right";b.textContent+=" — Kaynak cevabı"}else if(i===s.answers[s.index]){b.className="wrong";b.textContent+=" — Senin cevabın"}}
  b.addEventListener("click",()=>{s=e.answer(s,i);render();el("next").focus()});el("choices").append(b)
 });
 el("feedback").textContent=f?(f.correct?"Doğru!":"Tekrar gözden geçir.")+"\n"+f.explanation:"";
 el("next").hidden=!f;if(focus)el("prompt").focus();
}
keys();render();
