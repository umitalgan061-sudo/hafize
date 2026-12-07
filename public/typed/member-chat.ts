import {HafizeSseClient} from './hafize-sse.ts';
const stream=new HafizeSseClient();
const el=id=>document.getElementById(id);
let csrf='';const historyRows=[];
async function post(path,body){
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','X-Hafize-CSRF':csrf},body:JSON.stringify(body)});
  if(!res.ok)throw Error(res.status===401?'Oturum süresi doldu. Yeniden giriş yap.':'İstek tamamlanamadı ('+res.status+').');
  return res.json();
}
async function init(){
  const state=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
  // The owner belongs in the admin panel, not the member chat.
  if(state.admin){location.replace('/admin.html');return;}
  csrf=state.csrf;el('workspace').hidden=!state.member;el('logout').hidden=!state.member;
  el('login').hidden=state.member||!state.googleEnabled;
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
el('logout').onclick=async()=>{try{await post('/api/auth/logout',{});location.replace('/');}catch(error){el('status').textContent=error.message;}};
init().catch(()=>{el('status').textContent='Oturum doğrulanamadı.';});
