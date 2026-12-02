import {reviewModel} from "./review-model.mjs";
const model=reviewModel();
let state=model.initial();
const el=id=>document.getElementById(id);
const labels={"normal":"Normal tamamlanma (örnek)","low-confidence":"Düşük güven","ambiguous":"Belirsiz hedef","window-changed":"Pencere değişti","mouse-moved":"Fare hareket etti","paused":"Oturum duraklatıldı","expired":"Sonuç zaman aşımına uğradı"};
const checks=model.gates.map((name,index)=>{
  const label=document.createElement("label");label.className="check";
  const input=document.createElement("input");input.type="checkbox";
  input.addEventListener("change",()=>dispatch({type:"gate",index,checked:input.checked}));
  label.append(input,document.createTextNode(name));el("gates").append(label);return input;
});
for(const key of model.scenarios){
  const option=document.createElement("option");option.value=key;option.textContent=labels[key];el("scenario").append(option);
}
for(const name of model.view(state).disabled){
  const item=document.createElement("li"), value=document.createElement("span");
  item.append(document.createTextNode(name));value.textContent="Kapalı";item.append(value);el("capabilities").append(item);
}
function render(){
  const v=model.view(state);
  checks.forEach((c,i)=>{c.checked=state.checked[i]});
  el("progress").value=v.checked;el("counter").textContent=v.checked+" / "+v.total+" örnek kontrol; yayın hâlâ beklemede.";
  el("consent").checked=state.consent;el("scenario").value=state.scenario;el("scenario").disabled=state.phase==="running";
  el("start").disabled=!v.canStart;el("stop").disabled=!v.canStop;
  el("status").textContent=state.phase==="running"?"Örnek olay işleniyor…":v.result==="simulated-success"?"Örnek tamamlandı. Gerçek fare hareketi yapılmadı.":v.result==="simulated-cancel"?"Örnek güvenli biçimde iptal edildi: "+labels[state.scenario]:state.consent?"Örnek simülasyona hazır.":"Simülasyon için açık onay gerekiyor.";
}
let timer=null;
function dispatch(action){
  state=model.transition(state,action);
  if(state.phase!=="running"&&timer!==null){clearTimeout(timer);timer=null}
  render();
}
el("consent").addEventListener("change",e=>dispatch({type:"consent",checked:e.target.checked}));
el("scenario").addEventListener("change",e=>dispatch({type:"scenario",value:e.target.value}));
el("start").addEventListener("click",()=>{
  if(!model.view(state).canStart)return;
  dispatch({type:"start"});const epoch=state.epoch;
  timer=setTimeout(()=>{timer=null;dispatch({type:"finish",epoch})},800);
});
el("stop").addEventListener("click",()=>dispatch({type:"stop"}));
el("reset").addEventListener("click",()=>dispatch({type:"reset"}));
render();
