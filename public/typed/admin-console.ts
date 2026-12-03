const el=id=>document.getElementById(id);
let view='users', offset=0, user='', selected='', sequence=0;
let pages=[],nextOffset=null;
const date=n=>new Date(n).toLocaleString('tr-TR');
function resetFilters(){el('query').value='';el('days').value='30';el('event').value='';el('http-status').value='';}
function change(next,sub='',email=''){view=next;user=sub;selected=email;offset=0;pages=[];resetFilters();load();}
async function overview(ticket){
  try{
    const response=await fetch('/api/admin/directory?view=summary',{cache:'no-store'});
    if(!response.ok)throw Error('summary unavailable');
    const data=await response.json();if(ticket!==sequence)return;
    for(const key of ['users','active24h','active7d','events24h','events30d']){
      el('metric-'+key).textContent=Number.isFinite(data[key])?Number(data[key]).toLocaleString('tr-TR'):'—';
    }
    el('storage').textContent=data.storage==='redis'?'Depolama: kalıcı Redis · Son 30 gün, en fazla 50.000 etkinlik.':'Depolama: yerel SQLite · Sunucu yeniden başlatıldığında kayıtlar kaybolabilir.';
  }catch{if(ticket===sequence){for(const key of ['users','active24h','active7d','events24h','events30d'])el('metric-'+key).textContent='—';el('storage').textContent='Özet istatistikler alınamadı.';}}
}
const labels={login:'Giriş',logout:'Çıkış',chat:'Sohbet',agent:'Ajan',workspace:'Çalışma alanı',api:'API','location.update':'Konum güncelleme','admin.suspend':'Yönetici · askıya alma','admin.restore':'Yönetici · etkinleştirme','admin.revoke':'Yönetici · oturum iptali','admin.labels':'Yönetici · etiket düzenleme','admin.quota':'Yönetici · kota düzenleme','admin.delete':'Yönetici · hesap kaydı silme',other:'Diğer'};
async function analytics(ticket){
  try{
    const res=await fetch('/api/admin/directory?view=analytics',{cache:'no-store'});
    if(!res.ok)throw Error('analytics');
    const d=await res.json();if(ticket!==sequence)return;
    const trend=el('trend');trend.replaceChildren();
    const max=Math.max(1,...d.trend.map(r=>r.count));
    for(const r of d.trend){
      const col=document.createElement('div');col.className='trend-col';
      const value=document.createElement('span');value.textContent=String(r.count);
      const bar=document.createElement('progress');bar.max=max;bar.value=r.count;bar.setAttribute('aria-label',new Date(r.start).toISOString().slice(0,10)+': '+r.count);
      const day=document.createElement('small');day.textContent=new Date(r.start).toISOString().slice(5,10);
      col.append(value,bar,day);trend.append(col);
    }
    el('analytics-status').textContent='Son 14 gün · Bugün henüz tamamlanmadı.';
    for(const key of ['success','clientErrors','serverErrors','medianMs','p95Ms']){
      const v=d[key];el('sample-'+key).textContent=Number.isFinite(v)?Number(v).toLocaleString('tr-TR')+(key.endsWith('Ms')?' ms':''):'—';
    }
    el('sample-info').textContent='Son '+d.sampleSize+' etkinlik · '+d.measured+' süre ölçümü (en fazla 1.000 kayıt)';
    const list=el('event-types');list.replaceChildren();
    for(const [key,value] of Object.entries(d.types).sort((a,b)=>Number(b[1])-Number(a[1]))){
      const row=document.createElement('div');row.className='event-row';
      const name=document.createElement('span');name.textContent=labels[key]||'Diğer';
      const bar=document.createElement('progress');bar.max=Math.max(1,d.sampleSize);bar.value=Number(value);
      const n=document.createElement('strong');n.textContent=String(value);row.append(name,bar,n);list.append(row);
    }
    if(!list.children.length)list.textContent='Henüz etkinlik yok.';
  }catch{if(ticket===sequence){el('trend').replaceChildren();el('event-types').textContent='Veri alınamadı.';el('analytics-status').textContent='Analitik veriler alınamadı.';el('sample-info').textContent='Örneklem alınamadı.';for(const key of ['success','clientErrors','serverErrors','medianMs','p95Ms'])el('sample-'+key).textContent='—';}}
}
async function health(ticket){
  const start=performance.now();
  try{
    const r=await fetch('/api/health/live',{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(ticket!==sequence)return;
    el('system-health').textContent=r.ok?'Sunucu erişilebilir · '+Math.round(performance.now()-start)+' ms tarayıcı gecikmesi':'Sunucu kontrolü başarısız · HTTP '+r.status;
  }catch{if(ticket===sequence)el('system-health').textContent='Sunucu sağlık kontrolü alınamadı.';}
}
async function signout(){
  const button=el('signout');button.disabled=true;
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.admin||!session.csrf)throw Error('session');
    const response=await fetch('/api/auth/logout',{method:'POST',headers:{'X-Hafize-CSRF':session.csrf,'Content-Type':'application/json'},body:'{}'});
    if(!response.ok)throw Error('logout');
    location.replace('/admin.html');
  }catch{el('status').textContent='Çıkış tamamlanamadı. Yeniden dene.';button.disabled=false;}
}
let pendingControl=null;
const controlNames={suspend:'Hesabı askıya al',restore:'Hesabı etkinleştir',revoke:'Tüm oturumları iptal et'};
function showControl(row,action){
  pendingControl={sub:row.sub,action};
  el('control-title').textContent=controlNames[action];
  el('control-description').textContent=row.email+' · '+(action==='suspend'?'Yeni girişler ve mevcut oturumlar engellenecek.':action==='restore'?'Kullanıcı yeniden giriş yapabilecek.':'Kullanıcı yeniden giriş yapmak zorunda kalacak.');
  el('control-dialog').showModal();
}
el('control-cancel').onclick=()=>el('control-dialog').close();
el('control-dialog').addEventListener('close',()=>{pendingControl=null;});
el('control-form').onsubmit=async e=>{
  e.preventDefault();if(!pendingControl)return;
  const payload={...pendingControl},button=el('control-confirm');if(button.disabled)return;button.disabled=true;
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.admin||!session.csrf)throw Error('Yetki doğrulanamadı.');
    const res=await fetch('/api/admin/account-control',{method:'POST',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify(payload)});
    if(!res.ok)throw Error('İşlem tamamlanamadı (HTTP '+res.status+').');
    el('control-dialog').close();el('control-status').textContent='Yönetici işlemi kaydedildi.';offset=0;pages=[];await load();
  }catch(error){el('control-dialog').close();el('control-status').textContent=error.message||'İşlem tamamlanamadı.';}finally{button.disabled=false;}
};
function applyAdminTheme(){
  const dark=document.documentElement.dataset.theme==='dark';
  el('admin-theme').textContent=dark?'☀ Gündüz':'☾ Gece';
  el('admin-theme').setAttribute('aria-pressed',String(dark));
}
el('admin-theme').onclick=()=>{
  const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=theme;
  try{localStorage.setItem('hafize.theme.v1',theme);}catch{}
  applyAdminTheme();
};
window.addEventListener('storage',e=>{if(e.key==='hafize.theme.v1'&&['light','dark'].includes(e.newValue)){document.documentElement.dataset.theme=e.newValue;applyAdminTheme();}});
applyAdminTheme();
let labelTarget='';
function showLabels(row){
  labelTarget=row.sub;el('labels-target').textContent=row.email;
  el('labels-input').value=(Array.isArray(row.labels)?row.labels:[]).join(', ');
  el('labels-dialog').showModal();
}
el('labels-cancel').onclick=()=>el('labels-dialog').close();
el('labels-dialog').addEventListener('close',()=>{labelTarget='';});
el('labels-form').onsubmit=async e=>{
  e.preventDefault();if(!labelTarget)return;
  const button=el('labels-save');if(button.disabled)return;button.disabled=true;
  const sub=labelTarget,labels=el('labels-input').value.split(',').map(v=>v.trim()).filter(Boolean);
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.admin||!session.csrf)throw Error('Yetki doğrulanamadı.');
    const res=await fetch('/api/admin/account-labels',{method:'POST',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify({sub,labels})});
    if(!res.ok)throw Error('Etiket kaydedilemedi (HTTP '+res.status+').');
    el('labels-dialog').close();el('control-status').textContent='Etiketler kaydedildi.';await load();
  }catch(error){el('control-status').textContent=error.message;el('labels-dialog').close();}finally{button.disabled=false;}
};
async function runtimeStats(ticket){
  try{
    const r=await fetch('/api/admin/system',{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error('system');
    const d=await r.json();if(ticket!==sequence)return;
    const mb=n=>Math.round(n/1048576)+' MB';
    el('sys-uptime').textContent=Math.floor(d.uptimeSeconds/3600)+' sa '+Math.floor(d.uptimeSeconds%3600/60)+' dk';
    el('sys-ram').textContent=mb(d.rssBytes);
    el('sys-heap').textContent=mb(d.heapUsedBytes)+' / '+mb(d.heapTotalBytes);
    el('sys-cpu').textContent=Math.round(d.cpuSeconds)+' sn';
  }catch{if(ticket===sequence)for(const id of ['sys-uptime','sys-ram','sys-heap','sys-cpu'])el(id).textContent='—';}
}
let quotaTarget='';
function showQuota(row){
  quotaTarget=row.sub;el('quota-target').textContent=row.email;el('quota-input').value=String(row.dailyLimit??100);el('quota-dialog').showModal();
}
el('quota-cancel').onclick=()=>el('quota-dialog').close();
el('quota-dialog').addEventListener('close',()=>{quotaTarget='';});
el('quota-form').onsubmit=async e=>{
  e.preventDefault();if(!quotaTarget)return;
  const button=el('quota-save');if(button.disabled)return;button.disabled=true;
  const sub=quotaTarget,limit=Number(el('quota-input').value);
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.admin||!session.csrf)throw Error('Yetki doğrulanamadı.');
    const res=await fetch('/api/admin/account-quota',{method:'POST',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify({sub,limit})});
    if(!res.ok)throw Error('Kota kaydedilemedi (HTTP '+res.status+').');
    el('quota-dialog').close();el('control-status').textContent='Kota güncellendi.';await load();
  }catch(error){el('control-status').textContent=error.message;el('quota-dialog').close();}finally{button.disabled=false;}
};
async function modelStats(ticket){
  try{
    const r=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error('health');
    const d=await r.json();if(ticket!==sequence)return;
    const rows=el('model-rows');rows.replaceChildren();
    el('provider-status').textContent='NVIDIA: '+(d.nvidiaConfigured?'yapılandırıldı':'kapalı')+' · Groq: '+(d.groqAgent?.configured?'yapılandırıldı':'kapalı')+' · Ajan sayısı: '+String(d.agents??'—');
    for(const model of (Array.isArray(d.groqAgent?.models)?d.groqAgent.models:[])){
      const row=rows.insertRow();
      for(const value of [model.model,model.active,model.successes,model.failures,model.successes>0?model.meanMs+' ms':'—',model.requestsLastDay,model.tokensLastDay,model.retryInMs>0?'Beklemede':model.probeOk?'Kontrol başarılı':'Doğrulanmadı'])row.insertCell().textContent=String(value??'—');
    }
    if(!rows.children.length){const cell=rows.insertRow().insertCell();cell.colSpan=8;cell.textContent='Model ölçümü bulunamadı.';}
  }catch{if(ticket===sequence){el('provider-status').textContent='Model ölçümleri alınamadı.';el('model-rows').replaceChildren();}}
}
let deleteTarget=null;
function showDelete(row){
  deleteTarget={sub:row.sub,email:row.email};el('delete-target').textContent=row.email;el('delete-input').value='';el('delete-dialog').showModal();
}
el('delete-cancel').onclick=()=>el('delete-dialog').close();
el('delete-dialog').addEventListener('close',()=>{deleteTarget=null;});
el('delete-form').onsubmit=async e=>{
  e.preventDefault();if(!deleteTarget)return;
  const button=el('delete-confirm');if(button.disabled)return;
  const target={...deleteTarget};
  if(el('delete-input').value!==target.email){el('delete-input').setCustomValidity('E-posta adresi eşleşmiyor.');el('delete-input').reportValidity();return;}
  button.disabled=true;
  try{
    const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
    if(!session.admin||!session.csrf)throw Error('Yetki doğrulanamadı.');
    const res=await fetch('/api/admin/account-delete',{method:'POST',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify(target)});
    if(!res.ok)throw Error('Silme tamamlanamadı (HTTP '+res.status+'). Kayıtları yeniden kontrol edin.');
    el('delete-dialog').close();el('control-status').textContent='Hesap dizini kaydı silindi.';offset=0;pages=[];await load();
  }catch(error){el('control-status').textContent=error.message;el('delete-dialog').close();}finally{button.disabled=false;}
};
el('delete-input').oninput=()=>el('delete-input').setCustomValidity('');
async function load(){
  const ticket=++sequence;
  const params=new URLSearchParams({view,offset:String(offset),q:el('query').value,user,days:el('days').value,event:el('event').value,status:el('http-status').value});
  try{
    const response=await fetch('/api/admin/directory?'+params,{cache:'no-store'});
    if(ticket!==sequence)return;
    if(!response.ok){
      el('panel').hidden=true;
      el('login').hidden=response.status!==401;
      if(response.status===401){
        const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
        if(ticket!==sequence)return;
        el('login').hidden=!session.googleEnabled;
        el('status').textContent=session.googleEnabled?'Yönetici Gmail hesabınla giriş yap.':'Google girişi sunucuda henüz yapılandırılmadı.';
      }else el('status').textContent=response.status===403?'Bu hesabın yönetim yetkisi yok.':'Kayıtlara ulaşılamadı.';
      return;
    }
    const data=await response.json();if(ticket!==sequence)return;
    el('login').hidden=true;el('panel').hidden=false;void overview(ticket);void analytics(ticket);void health(ticket);void runtimeStats(ticket);void modelStats(ticket);el('last-refresh').textContent='Son yenileme: '+date(Date.now());
    const users=view==='users';el('event-filters').hidden=users;
    el('users').setAttribute('aria-pressed',String(users));el('events').setAttribute('aria-pressed',String(!users));
    el('title').textContent=users?'Kullanıcılar':selected||'Etkinlik günlüğü';
    el('status').textContent=users?'Konum alanı kullanıcının paylaştığı şehri veya yaklaşık koordinatı gösterir.':'Son 30 gün içindeki en son 50.000 etkinlik.';
    el('head').replaceChildren();const tr=el('head').insertRow();
    for(const h of users?['Gmail','Rol / durum','Etiketler','Günlük kota','Paylaşılan konum','İlk giriş','Son etkinlik','İşlemler']:['Gmail','Zaman','Olay','HTTP','Süre']){
      const th=document.createElement('th');th.textContent=h;tr.append(th);
    }
    el('rows').replaceChildren();if(!data.rows.length){const cell=el('rows').insertRow().insertCell();cell.colSpan=users?8:5;cell.textContent='Bu sayfada eşleşen kayıt bulunamadı.';}
    for(const r of data.rows){const row=el('rows').insertRow();
      const cells=users?[r.email,r.owner?'Yönetici':r.suspended?'Askıda':'Etkin',null,r.owner?'Muaf':String(r.dailyUsed??0)+' / '+String(r.dailyLimit??100),r.city||'Paylaşılmadı',date(r.created),date(r.seen)]:[r.email,date(r.time),r.event,r.status,r.ms+' ms'];cells.forEach((v,i)=>{const cell=row.insertCell();if(i===2&&users){const labels=Array.isArray(r.labels)?r.labels:[];if(!labels.length){cell.textContent='—';return;}for(const label of labels){const badge=document.createElement('span');badge.className='label-badge';badge.textContent=String(label);cell.append(badge);}}else cell.textContent=String(v);});
      if(users){const button=document.createElement('button');button.textContent='Etkinlik';button.onclick=()=>change('events',r.sub,r.email);const cell=row.insertCell();cell.className='account-actions';cell.append(button);const labelButton=document.createElement('button');labelButton.type='button';labelButton.textContent='Etiketle';labelButton.onclick=()=>showLabels(r);cell.append(labelButton);if(!r.owner){const quotaButton=document.createElement('button');quotaButton.type='button';quotaButton.textContent='Kota';quotaButton.onclick=()=>showQuota(r);cell.append(quotaButton);const deleteButton=document.createElement('button');deleteButton.type='button';deleteButton.className='danger';deleteButton.textContent='Kaydı sil';deleteButton.onclick=()=>showDelete(r);cell.append(deleteButton);for(const action of [r.suspended?'restore':'suspend','revoke']){const control=document.createElement('button');control.type='button';control.textContent=controlNames[action];control.onclick=()=>showControl(r,action);cell.append(control);}}}
    }
    nextOffset=Object.hasOwn(data,'nextOffset')?data.nextOffset:(offset+50<data.total?offset+50:null);
    el('page').textContent=data.storage==='redis'?('Sayfa '+(pages.length+1)+' · '+data.rows.length+' sonuç · '+data.total+' toplam kayıt'):data.total?(offset+1)+'–'+(offset+data.rows.length)+' / '+data.total:'Kayıt bulunamadı';
    el('prev').disabled=offset===0;el('next').disabled=nextOffset===null;
  }catch{if(ticket===sequence){el('panel').hidden=true;el('status').textContent='Kayıtlar yüklenemedi. Sayfayı yenileyerek tekrar deneyebilirsin.';}}
}
el('signout').onclick=signout;
el('reset').onclick=()=>{resetFilters();pages=[];offset=0;load();};
let timer=null;el('auto-refresh').onchange=()=>{if(timer!==null){clearInterval(timer);timer=null;}if(el('auto-refresh').checked)timer=setInterval(()=>{if(!document.hidden&&!el('panel').hidden&&offset===0&&!el('control-dialog').open&&!el('labels-dialog').open&&!el('quota-dialog').open&&!el('delete-dialog').open&&!el('filters').contains(document.activeElement))load();},60000);};
el('users').onclick=()=>change('users');el('events').onclick=()=>change('events');
el('filters').onsubmit=e=>{e.preventDefault();pages=[];offset=0;load();};el('refresh').onclick=load;
el('prev').onclick=()=>{offset=pages.pop()??0;load();};el('next').onclick=()=>{if(nextOffset===null)return;pages.push(offset);offset=nextOffset;load();};
load();
