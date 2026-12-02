import {practiceEngine} from "./practice-engine.mjs";
import {studyBridge} from "./study-bridge.mjs";
import {createStudyGeneration} from "./study-generation.mjs";
const e=practiceEngine(),bridge=studyBridge(),el=id=>document.getElementById(id);
const generator=createStudyGeneration({fetchImpl:(...args)=>fetch(...args),bridge,engine:e});
let generation=null;
let s=e.initial(),url=null,version=0,editingIndex=null;
const letters="ABCDEF";
let pendingPack=null;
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
function resetEditor(){
 editingIndex=null;el("editor-form").reset();keys();el("save-question").textContent="Soruyu ekle";el("cancel-edit").hidden=true;
}
function openEditor(i){
 const q=s.cards[i];if(!q)return;
 cancelGeneration();
 editingIndex=i;el("question").value=q.prompt;el("options").value=q.choices.join("\n");keys();el("key").value=String(q.key);el("explanation").value=q.explanation;
 el("save-question").textContent="Değişiklikleri kaydet";el("cancel-edit").hidden=false;render();el("question").focus();
}
el("cancel-edit").addEventListener("click",()=>{resetEditor();render()});
el("search-bank").addEventListener("input",()=>render());
el("shuffle").addEventListener("click",()=>{if(editingIndex!==null)return;s=e.shuffle(s);render()});
el("skip").addEventListener("click",()=>{s=e.skip(s);render();el("next").focus()});
el("editor-form").addEventListener("submit",ev=>{
 ev.preventDefault();
 try{const card={prompt:el("question").value,choices:options(),key:el("key").value===""?-1:Number(el("key").value),explanation:el("explanation").value};const wasEdit=editingIndex!==null;s=wasEdit?e.update(s,editingIndex,card):e.add(s,card);resetEditor();el("editor-status").textContent=wasEdit?"Soru güncellendi.":"Soru eklendi.";render()}
 catch(err){el("editor-status").textContent=err.message}
});
el("example").addEventListener("click",()=>{
 try{s=e.add(s,{prompt:"Bir üçgenin iç açıları toplamı kaç derecedir?",choices:["90","120","180","360"],key:2,explanation:"Öklid geometrisinde üçgenin iç açıları toplamı 180 derecedir."});render()}catch(err){el("editor-status").textContent=err.message}
});
el("begin").addEventListener("click",()=>{cancelGeneration();clearPack(false);s=e.start(s);render(true)});
el("next").addEventListener("click",()=>{s=e.next(s);render(true)});
el("retry").addEventListener("click",()=>{s=e.retry(s);render(true)});
for(const id of ["back","edit"])el(id).addEventListener("click",()=>{s=e.back(s);render()});
function render(focus=false){
 const editing=s.phase==="edit",summary=s.phase==="summary";
 el("generation-section").hidden=!editing;syncGeneration();
 el("import-section").hidden=!editing;el("accept-pack").disabled=!pendingPack||!el("review-pack").checked||editingIndex!==null;el("editor").hidden=!editing;el("practice").hidden=editing||summary;el("summary").hidden=!summary;
 el("begin").disabled=!s.cards.length||editingIndex!==null;el("shuffle").disabled=s.cards.length<2||editingIndex!==null;el("example").disabled=editingIndex!==null;
 const bank=el("bank");bank.replaceChildren();
 const needle=el("search-bank").value.trim().toLocaleLowerCase("tr");
 let shown=0;
 s.cards.forEach((q,i)=>{
  if(needle&&!([q.prompt,...q.choices].join(" ").toLocaleLowerCase("tr").includes(needle)))return;
  shown++;
  const li=document.createElement("li"),title=document.createElement("span"),actions=document.createElement("div");
  title.textContent=q.prompt;actions.className="actions";
  const btn=(label,action,disabled=false)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.disabled=disabled||editingIndex!==null;b.setAttribute("aria-label",(i+1)+". soru: "+label);b.addEventListener("click",action);actions.append(b)};
  btn("Düzenle",()=>openEditor(i));btn("Yukarı",()=>{s=e.move(s,i,-1);render()},i===0);btn("Aşağı",()=>{s=e.move(s,i,1);render()},i===s.cards.length-1);btn("Kaldır",()=>{s=e.remove(s,i);render()});
  li.append(title,actions);bank.append(li);
 });
 el("bank-count").textContent=shown+" / "+s.cards.length+" soru";
 if(editing)return;
 const stats=e.stats(s);
 if(summary){
  el("score").textContent=stats.correct+" / "+stats.total+" doğru • "+stats.wrong+" yanlış • "+stats.skipped+" atlanan • %"+stats.percent;
  el("first-score").textContent=s.firstPass?"İlk deneme: %"+s.firstPass.percent+" ("+s.firstPass.correct+"/"+s.firstPass.total+" doğru)":"";el("round").textContent="Tur: "+s.round;
  const mistakes=el("mistakes");mistakes.replaceChildren();s.cards.forEach((q,i)=>{if(s.answers[i]!==q.key){const li=document.createElement("li");li.textContent=q.prompt+" — Kaynak cevabı: "+q.choices[q.key];mistakes.append(li)}});
  el("retry").disabled=!(stats.wrong+stats.skipped);if(focus)el("summary-title").focus();return;
 }
 const q=s.cards[s.index],f=e.feedback(s);
 el("counter").textContent=(s.index+1)+". soru / "+stats.total+(s.retry?" • Tekrar":"");el("progress").max=stats.total;el("progress").value=stats.attempted;
 el("prompt").textContent=q.prompt;el("choices").replaceChildren();
 q.choices.forEach((x,i)=>{
  const b=document.createElement("button");b.textContent=letters[i]+") "+x;b.disabled=!!f;
  if(f){if(i===q.key){b.className="right";b.textContent+=" — Kaynak cevabı"}else if(i===s.answers[s.index]){b.className="wrong";b.textContent+=" — Senin cevabın"}}
  b.addEventListener("click",()=>{s=e.answer(s,i);render();el("next").focus()});el("choices").append(b)
 });
 el("feedback").textContent=f?(f.correct?"Doğru!":f.skipped?"Atlandı.":"Tekrar gözden geçir.")+"\n"+f.explanation:"";
 el("skip").hidden=!!f;el("next").hidden=!f;if(focus)el("prompt").focus();
}
function clearPack(clearInput=true){
 pendingPack=null;
 if(clearInput)el("import-json").value="";
 el("pack-preview").replaceChildren();el("review-pack").checked=false;el("review-pack").disabled=true;
 el("accept-pack").disabled=true;el("import-status").textContent="";syncGeneration();
}
for(const id of ["study-topic","study-level","study-mode","study-count"])el(id).addEventListener("input",()=>{el("guide").value="";el("study-status").textContent="Ayar değişti; yeni istem hazırla.";});
el("build-guide").addEventListener("click",()=>{
 try{el("guide").value=bridge.prompt({topic:el("study-topic").value,level:el("study-level").value,mode:el("study-mode").value,count:Number(el("study-count").value)});el("study-status").textContent="İstem hazır. Otomatik gönderilmedi.";el("guide").focus()}
 catch(err){el("guide").value="";el("study-status").textContent=err.message}
});
el("import-json").addEventListener("input",()=>{cancelGeneration();clearPack(false);syncGeneration()});
el("clear-pack").addEventListener("click",()=>{cancelGeneration();clearPack();syncGeneration()});
el("preview-pack").addEventListener("click",()=>{
 clearPack(false);
 try{
  if(s.phase!=="edit"||editingIndex!==null)throw Error("Önce soru düzenlemeyi bitir.");
  pendingPack=bridge.parse(el("import-json").value,e,e.MAX-s.cards.length);
  for(const card of pendingPack){
   const li=document.createElement("li"),heading=document.createElement("strong"),list=document.createElement("ul"),explanation=document.createElement("p");
   heading.textContent=card.prompt;
   card.choices.forEach((choice,i)=>{const row=document.createElement("li");row.textContent=letters[i]+") "+choice+(i===card.key?" — Paketin cevap anahtarı":"");list.append(row)});
   explanation.textContent=card.explanation;li.append(heading,list,explanation);el("pack-preview").append(li);
  }
  el("review-pack").disabled=false;el("import-status").textContent=pendingPack.length+" soru yapısal kontrolden geçti. İçerik doğruluğunu kontrol et.";
 }catch(err){clearPack(false);el("import-status").textContent=err.message}
});
el("review-pack").addEventListener("change",()=>{el("accept-pack").disabled=!pendingPack||!el("review-pack").checked||editingIndex!==null});
el("accept-pack").addEventListener("click",()=>{
 try{
  if(editingIndex!==null)throw Error("Önce soru düzenlemeyi bitir.");
  s=bridge.accept(s,pendingPack,e,el("review-pack").checked);const count=pendingPack.length;clearPack();el("import-status").textContent=count+" soru eklendi.";render();
 }catch(err){el("import-status").textContent=err.message}
});
function syncGeneration(){
 const busy=generation!==null;
 const count=Number(el("gen-count").value);
 const validCount=Number.isInteger(count)&&count>=1&&count<=5&&count<=e.MAX-s.cards.length;
 el("gen-start").disabled=busy||!el("gen-consent").checked||editingIndex!==null||s.phase!=="edit"||!validCount||Boolean(el("import-json").value.trim());
 el("gen-cancel").disabled=!busy;
 el("generation-section").setAttribute("aria-busy",String(busy));
 for(const id of ["gen-topic","gen-level","gen-count"])el(id).disabled=busy;
}
function cancelGeneration(){
 if(!generation)return;
 const active=generation;generation=null;active.abort();el("gen-consent").checked=false;el("gen-status").textContent="İstek iptal edildi.";syncGeneration();
}
el("gen-consent").addEventListener("change",()=>{if(!el("gen-consent").checked)cancelGeneration();syncGeneration()});
el("gen-cancel").addEventListener("click",cancelGeneration);
for(const id of ["gen-topic","gen-level","gen-count"])el(id).addEventListener("input",syncGeneration);
window.addEventListener("pagehide",cancelGeneration);
el("gen-start").addEventListener("click",async()=>{
 syncGeneration();if(el("gen-start").disabled)return;
 const controller=new AbortController();generation=controller;syncGeneration();
 const timer=setTimeout(()=>controller.abort(),60000);
 el("gen-status").textContent="Özgün çalışma paketi hazırlanıyor…";
 try{
  const result=await generator.generate({topic:el("gen-topic").value,level:el("gen-level").value,count:Number(el("gen-count").value)},{consent:el("gen-consent").checked,capacity:e.MAX-s.cards.length,signal:controller.signal});
  if(generation!==controller||controller.signal.aborted||!el("gen-consent").checked||s.phase!=="edit"||editingIndex!==null)return;
  if(result.count>e.MAX-s.cards.length){el("gen-status").textContent="Soru bankasında artık yeterli yer yok.";return;}
  if(el("import-json").value.trim()){el("gen-status").textContent="Mevcut paket korunuyor. Yeni paketi almak için önce inceleme alanını boşalt.";return;}
  clearPack();el("import-json").value=result.raw;
  el("gen-status").textContent=result.count+" özgün soru geldi. Paketi önizle ve cevapları kaynağından doğrula.";
  el("preview-pack").focus();
 }catch(err){if(generation===controller)el("gen-status").textContent=controller.signal.aborted?"İstek zaman aşımına uğradı veya iptal edildi.":err.message}
 finally{clearTimeout(timer);if(generation===controller){generation=null;el("gen-consent").checked=false;syncGeneration()}}
});
keys();render();
