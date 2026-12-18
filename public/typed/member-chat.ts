import {HafizeSseClient} from './hafize-sse.ts';
import {readTimeoutFetch} from './read-timeout.ts';
// Plain reads get a deadline so a hanging request ends in the panel's error text, not an endless spinner.
const fetch=readTimeoutFetch();
const stream=new HafizeSseClient();
const el=id=>document.getElementById(id);
let csrf='';const historyRows=[];
async function post(path,body){
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','X-Hafize-CSRF':csrf},body:JSON.stringify(body)});
  if(!res.ok)throw Error(res.status===401?'Oturum süresi doldu. Yeniden giriş yap.':'İstek tamamlanamadı ('+res.status+').');
  return res.json();
}
const deviceCard=el('device-location-card');
let deviceRequest=null,deviceBusy=false,deviceReady=false;
function paintDeviceRequest(value){
 deviceRequest=value;
 el('device-opt-in').checked=value?.enabled===true;
 el('device-opt-in').disabled=deviceBusy||!deviceReady;
 const pending=value?.enabled===true&&value.state==='pending';
 el('device-request-inbox').hidden=!pending;
 for(const id of ['device-share','device-clear','device-decline'])el(id).disabled=deviceBusy||!deviceReady;
}
async function refreshDevice(){
 if(!memberReady||deviceBusy||document.hidden)return;
 try{const response=await fetch('/api/account/device',{cache:'no-store',credentials:'same-origin'});if(!response.ok){if(response.status!==400&&response.status!==404)throw Error('DEVICE_NOT_REGISTERED');await post('/api/account/device-register',{});const retry=await fetch('/api/account/device',{cache:'no-store',credentials:'same-origin'});if(!retry.ok)throw Error('DEVICE_NOT_REGISTERED');const recovered=await retry.json();deviceReady=true;deviceCard.hidden=false;paintDeviceRequest(recovered.request);el('device-feedback').textContent='Bu cihaz kaydedildi.';return;}
 const result=await response.json();deviceReady=true;deviceCard.hidden=false;paintDeviceRequest(result.request);}
 catch{deviceReady=false;deviceCard.hidden=false;paintDeviceRequest(null);el('device-feedback').textContent='Bu tarayıcının cihaz kaydı doğrulanamadı. Google ile yeniden giriş yapabilirsin.';}
}
async function deviceAction(action){
 if(deviceBusy||!deviceReady)return;
 deviceBusy=true;paintDeviceRequest(deviceRequest);
 const feedback=el('device-feedback'),at=deviceRequest?.at||0;
 try{
  if(action==='share'){
   if(!navigator.geolocation||!window.isSecureContext)throw Error('Konum paylaşımı bu cihazda desteklenmiyor.');
   feedback.textContent='Cihazın konum izni bekleniyor…';
   const position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
   const {latitude,longitude,accuracy}=position.coords;
   // Pending request completion is atomic with the coordinate write; a stale,
   // declined or disabled request must not leave a location behind.
   const result=await post('/api/account/device',{action:'share',lat:latitude,lng:longitude,accuracy,...(deviceRequest?.state==='pending'?{at}:{})});
   paintDeviceRequest(result.request);
   feedback.textContent='Bu cihazın konumu bir kez paylaşıldı · '+(accuracy>0?'± '+Math.round(accuracy)+' m':'doğruluk bilinmiyor')+'.';
  }else{
   const result=await post('/api/account/device',{action,at});paintDeviceRequest(result.request);
   feedback.textContent=action==='clear'?'Bu cihazın konum paylaşımı kaldırıldı.':action==='decline'?'İstek reddedildi.':action==='enable'?'Bu cihazda istek bildirimleri açık.':'Bu cihazda istek bildirimleri kapalı.';
  }
 }catch(error){feedback.textContent=error?.code===1?'Konum izni verilmedi; konum gönderilmedi.':error?.code===2?'Cihaz konum sağlayamadı.':error?.code===3?'Konum isteği zaman aşımına uğradı.':error?.message||'İşlem tamamlanamadı.';}
 finally{deviceBusy=false;paintDeviceRequest(deviceRequest);}
}
el('device-opt-in').onchange=e=>void deviceAction(e.target.checked?'enable':'disable');
el('device-share').onclick=()=>void deviceAction('share');
el('device-clear').onclick=()=>void deviceAction('clear');
el('device-decline').onclick=()=>void deviceAction('decline');
let requestState=null,requestBusy=false,requestPoll=null,requestSequence=0,memberReady=false;
function renderLocationRequest(value){
  requestState=value;
  const opt=el('location-request-opt-in'),inbox=el('location-request-inbox');
  opt.checked=Boolean(value?.enabled);opt.disabled=requestBusy||!memberReady;
  const pending=value?.enabled===true&&value.state==='pending'&&Number.isFinite(value.at);
  inbox.hidden=!pending;
  el('location-request-accept').disabled=requestBusy||locationBusy||!pending;
  el('location-request-decline').disabled=requestBusy||!pending;
  el('location-request-time').textContent=pending?'İstek zamanı: '+new Date(value.at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})+' · 30 dakika geçerli':'';
}
async function refreshLocationRequest(){
  if(!memberReady||requestBusy||document.hidden)return;
  const ticket=++requestSequence;
  try{
    const response=await fetch('/api/account/location-request',{cache:'no-store',credentials:'same-origin'});
    if(!response.ok)throw Error('Bildirim durumu alınamadı.');
    const result=await response.json();
    if(ticket===requestSequence&&!requestBusy){renderLocationRequest(result.request);el('location-request-feedback').textContent='';}
  }catch{if(ticket===requestSequence){el('location-request-feedback').textContent='Bildirim durumu şu anda alınamadı.';}}
}
async function updateLocationRequest(action){
  if(requestBusy||!memberReady||((action==='decline'||action==='shared')&&requestState?.state!=='pending'))return;
  const at=requestState?.at||0;
  requestBusy=true;requestSequence++;let savedLocation=false,ownsLocationLock=false;renderLocationRequest(requestState);
  const status=el('location-request-feedback');
  try{
    if(action==='shared'){
      if(locationBusy)throw Error('Başka bir konum işlemi devam ediyor.');
      if(!window.isSecureContext||!navigator.geolocation)throw Error('Bu cihazda güvenli konum paylaşımı desteklenmiyor.');
      locationBusy=true;ownsLocationLock=true;locationAttempt++;precise=null;
      status.textContent='Tarayıcının konum izni bekleniyor…';
      const position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
      const {latitude,longitude,accuracy}=position.coords;
      // Revalidate the pending request before submitting the user's explicitly authorized location.
      const latest=await fetch('/api/account/location-request',{cache:'no-store',credentials:'same-origin'});
      if(!latest.ok)throw Error('İstek doğrulanamadı.');
      const current=(await latest.json()).request;
      if(current?.state!=='pending'||current?.at!==at||current?.enabled!==true)throw Error('İstek artık geçerli değil. Konum gönderilmedi.');
      await post('/api/account/location',{lat:latitude,lng:longitude,accuracy});
      savedLocation=true;
      status.textContent='Konumun bir kez paylaşıldı.';
    }
    const result=await post('/api/account/location-request',{action,at});
    renderLocationRequest(result.request);
    status.textContent=action==='shared'?'Konumun bir kez paylaşıldı.':action==='decline'?'İstek reddedildi.':action==='enable'?'Konum paylaşım bildirimleri etkin.':'Konum paylaşım bildirimleri kapalı.';
  }catch(error){
    status.textContent=savedLocation?'Konum paylaşıldı ancak bildirim durumu güncellenemedi. Paylaşımı konum ayarlarından kaldırabilirsin.':error?.code===1?'Konum izni verilmedi. Konum gönderilmedi.':error?.code===2?'Cihaz konumu alınamadı.':error?.code===3?'Konum isteği zaman aşımına uğradı.':error instanceof Error?error.message:'İşlem tamamlanamadı.';
  }finally{if(ownsLocationLock)locationBusy=false;requestBusy=false;renderLocationRequest(requestState);}
}
el('location-request-opt-in').onchange=e=>void updateLocationRequest(e.target.checked?'enable':'disable');
el('location-request-accept').onclick=()=>void updateLocationRequest('shared');
el('location-request-decline').onclick=()=>void updateLocationRequest('decline');
document.addEventListener('visibilitychange',()=>{if(!document.hidden){void refreshLocationRequest();void refreshDevice();}});
async function init(){
  const state=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
  // The owner belongs in the admin panel, not the member chat.
  if(state.admin){location.replace('/');return;}
  csrf=state.csrf;el('workspace').hidden=!state.member;el('logout').hidden=!state.member;
  el('login').hidden=state.member||!state.googleEnabled;
  memberReady=state.member===true;if(memberReady){await Promise.all([refreshLocationRequest(),refreshDevice()]);requestPoll=setInterval(()=>{if(document.hidden)return;void refreshLocationRequest();void refreshDevice();},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&memberReady){void refreshLocationRequest();void refreshDevice();}});}
  el('status').textContent=state.member?'Giriş ve kullanım etkinlikleri yönetici tarafından görülebilir.':state.googleEnabled?'Sohbet etmek için Gmail hesabınla giriş yap.':'Google girişi henüz yapılandırılmadı.';
}
function show(role,content){const p=document.createElement('p');const label=document.createElement('strong');label.textContent=role+' · ';p.append(label,content);el('thread').append(p);}
el('chat').onsubmit=async e=>{
  e.preventDefault();const input=el('message'),button=e.target.querySelector('button'),text=input.value.trim();
  if(button.disabled||!text)return;button.disabled=true;
  const prompt={role:'user',content:text};
  try{let content='';
    const stats=await stream.stream('/api/chat',{model:'auto',messages:[...historyRows.slice(-12),prompt]},{
      headers:{'X-Hafize-CSRF':csrf},onEvent(event){
        if(event.payload?.error)throw Error('Yanıt kesildi.');
        content+=event.payload?.choices?.[0]?.delta?.content||'';
      }
    });
    if(!stats.done||!content.trim())throw Error('Yanıt tamamlanamadı.');
    historyRows.push(prompt,{role:'assistant',content});show('Sen',text);show('Hafize',content);input.value='';
  }catch(error){el('status').textContent=error.message;}finally{button.disabled=false;}
};
let precise=null;
let locationAttempt=0,locationBusy=false;
el('city').addEventListener('input',()=>{precise=null;locationAttempt++;});
el('locate').onclick=()=>{
  if(locationBusy)return;precise=null;const attempt=++locationAttempt;
  if(!navigator.geolocation){el('status').textContent='Bu cihaz konumu desteklemiyor. Şehri elle girebilirsin.';return;}
  navigator.geolocation.getCurrentPosition(({coords})=>{
    if(attempt!==locationAttempt)return;
    precise={lat:coords.latitude,lng:coords.longitude,accuracy:coords.accuracy};
    el('city').value='';
    el('location-feedback').textContent='Kesin konumun hazır. "Konumumu paylaş" ile Gmail hesabına bağlı olarak yöneticiyle paylaşabilirsin.';
  },()=>{if(attempt!==locationAttempt)return;precise=null;el('location-feedback').textContent='Konum alınamadı. İstersen şehrini elle girebilirsin.';},{enableHighAccuracy:true,timeout:10000});
};
el('profile').onsubmit=async e=>{e.preventDefault();if(locationBusy)return;locationBusy=true;const point=precise;locationAttempt++;try{
  await post('/api/account/city',{city:el('city').value});
  if(point)await post('/api/account/location',point);
  el('location-feedback').textContent=point?'Tek seferlik kesin konumun paylaşıldı.':'Şehir bilgisi paylaşıldı.';precise=null;
}catch(error){el('location-feedback').textContent=error.message;}finally{locationBusy=false;}};
el('clear-location').onclick=async()=>{if(locationBusy)return;locationBusy=true;locationAttempt++;precise=null;try{await post('/api/account/city',{city:''});await post('/api/account/location',{clear:true});precise=null;el('city').value='';el('location-feedback').textContent='Paylaşılan konum kaldırıldı.';}catch(error){el('location-feedback').textContent=error.message;}finally{locationBusy=false;}};
el('logout').onclick=async()=>{try{await post('/api/auth/logout',{});memberReady=false;if(requestPoll!==null)clearInterval(requestPoll);location.replace('/');}catch(error){el('status').textContent=error.message;}};
init().catch(()=>{el('status').textContent='Oturum doğrulanamadı.';});
