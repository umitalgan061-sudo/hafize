import {directoryOutageMessage} from './admin-directory-state.ts';
import {runtimeIntelligenceRows,modelAccessRows,modelAccessError,browserWorkerRows} from './runtime-intelligence-display.ts';
import {startOwnerDevicePanel,refreshOwnerDevice,currentOwnerDeviceRef,openOwnerDevicePanel} from './owner-device-panel.ts';
import {isFreshSharedPoint,isDisplayableSharedPoint} from './admin-map-selection.ts';
import {renderStreetMap,disposeStreetMap} from './street-map.ts';
import {readTimeoutFetch} from './read-timeout.ts';
// Plain reads get a deadline so a hanging request ends in the panel's error text, not an endless spinner.
const fetch=readTimeoutFetch();
const el=id=>document.getElementById(id);
let view='users', offset=0, user='', selected='', sequence=0;
let pages=[],nextOffset=null;
const date=n=>{const d=new Date(n);return Number.isFinite(d.getTime())?d.toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'—';};
const deviceLabel=value=>{const raw=String(value||'').trim();if(!raw)return 'Bilinmiyor';const v=raw.toLowerCase();const kind=/ipad|tablet/.test(v)?'Tablet':/mobile|telefon|iphone|android|phone/.test(v)?'Telefon':/desktop|bilgisayar|windows|macintosh|linux|macos|pc\b/.test(v)?'Bilgisayar':'Bilinmiyor';return raw.toLowerCase().split(' · ')[0]===kind.toLowerCase()?raw:kind+' · '+raw;};
let focusSubject='',geoScrollPending=false,focusMapPending=false,fitMapPending=false;
let ownStreetPoint=null,ownStreetExpiry=null,displayExpiry=null;
function devicePoint(row,record){return {...record,sub:row.sub+':'+record.ref,email:row.email,device:(record.tag?record.tag+' · ':'')+record.label};}
function sharedDevicePoints(rows){return rows.flatMap(row=>(row.deviceSummary?.recent||[]).filter(record=>isDisplayableSharedPoint(record)).map(record=>devicePoint(row,record)));}
function scheduleDisplayExpiry(rows){
  if(displayExpiry!==null)clearTimeout(displayExpiry);displayExpiry=null;
  const points=[...rows.filter(r=>isFreshSharedPoint(r)),...sharedDevicePoints(rows)];
  const expiries=points.flatMap(r=>[...(isFreshSharedPoint(r)?[Number(r.loc_at)+15*60*1000]:[]),...(r.loc_persistent===true?[Math.min(Number(r.loc_at)+30*86400000,Number(r.seen||r.loc_at)+30*86400000)]:[])]).filter(t=>Number.isFinite(t)&&t>=Date.now());
  if(expiries.length)displayExpiry=setTimeout(()=>{displayExpiry=null;disposeStreetMap();el('geo-map').replaceChildren();el('geo-points').replaceChildren();el('geo-selection').replaceChildren();el('rows').replaceChildren();void load();},Math.min(2147483647,Math.max(1,Math.min(...expiries)-Date.now()+1)));
}
function openSharedMap(row){focusSubject=String(row.sub||'');geoScrollPending=true;focusMapPending=true;change('map',String(row.sub||'').split(':')[0]);}
function locationButton(row,onMissing?:(()=>void)){const b=document.createElement('button');b.type='button';b.className='geo-open-button';const shared=isDisplayableSharedPoint(row);b.textContent='Konumu göster';b.title=shared?'İzinle paylaşılan son konumu aç':'Konum durumunu incele';b.onclick=()=>{if(!isDisplayableSharedPoint(row)&&onMissing){onMissing();return;}openSharedMap(row);};return b;}

const requestStatusLabels={idle:'İstek alabilir',pending:'Yanıt bekleniyor',declined:'Reddedildi',shared:'Paylaşıldı',expired:'Süresi doldu',disabled:'Bildirim izni kapalı'};
function locationRequestControls(row){
  const group=document.createElement('div');group.className='location-request-admin';
  if(row.owner||row.suspended)return group;
  const request=row.locationRequest;
  const label=document.createElement('span');label.className='location-request-state';label.textContent=requestStatusLabels[request?.state]||'Bildirim izni kapalı';group.append(label);
  if(isFreshSharedPoint(row))return group;
  if(request?.enabled!==true||request.state==='pending'){const unavailable=document.createElement('button');unavailable.type='button';unavailable.className='location-request-button';unavailable.textContent='Konum paylaşımı iste';unavailable.disabled=true;unavailable.title=request?.state==='pending'?'Kullanıcının yanıtı bekleniyor.':'Kullanıcı önce konum isteği bildirimlerini etkinleştirmeli.';group.append(unavailable);return group;}
  const cooldown=Number(request.at||0)>0&&Date.now()-Number(request.at)<86400000;
  const button=document.createElement('button');button.type='button';button.className='location-request-button';button.textContent='Konum paylaşımı iste';button.disabled=cooldown;
  if(cooldown)button.title='Aynı hesaba 24 saatte en fazla bir istek gönderilebilir.';
  button.onclick=async()=>{
    button.disabled=true;
    try{
      const sessionResponse=await fetch('/api/auth/session',{cache:'no-store'});
      if(!sessionResponse.ok)throw Error('Oturum doğrulanamadı.');
      const session=await sessionResponse.json();
      if(session.admin!==true||!session.csrf)throw Error('Yönetici yetkisi doğrulanamadı.');
      const response=await fetch('/api/admin/location-request',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify({sub:row.sub})});
      const result=await response.json();
      if(!response.ok)throw Error({REQUESTS_DISABLED:'Kullanıcı istek almayı kapattı.',ALREADY_PENDING:'Zaten bekleyen bir istek var.',REQUEST_COOLDOWN:'24 saatlik istek sınırı dolmadı.',LOCATION_ALREADY_SHARED:'Kullanıcının güncel paylaşımı var.'}[result.code]||'İstek gönderilemedi.');
      label.textContent='Yanıt bekleniyor';button.remove();
      el('control-status').textContent='İstek kaydedildi. Kullanıcı Hafize açıkken bildirimi görebilir.';
    }catch(error){el('control-status').textContent=error instanceof Error?error.message:'İstek gönderilemedi.';button.disabled=false;}
  };
  group.append(button);return group;
}
function renderMap(data){
  const rows=Array.isArray(data.rows)?data.rows:[];
  const pts=[...rows.filter(r=>isFreshSharedPoint(r)),...sharedDevicePoints(rows)];
  const focused=pts.find(r=>String(r.sub)===focusSubject);const detail=el('geo-selection');detail.replaceChildren();
  if(focused){detail.textContent=(isFreshSharedPoint(focused)?'Güncel izinli paylaşım · ':'Son bilinen konum (güncel değil) · ')+date(focused.loc_at)+' · '+deviceLabel(focused.device)+(Number.isFinite(focused.loc_acc)&&focused.loc_acc>0?' · ± '+Math.round(focused.loc_acc)+' m':'');}else if(focusSubject){detail.textContent='Seçilen cihazın güncel izinli konumu yok. Hedef cihazda konum paylaşılmalı; tahmini nokta gösterilmez.';}else{detail.textContent=pts.length+' izinli cihaz / hesap konumu · İlk görünüm tüm alınan noktaları kapsar. Tümü düğmesiyle yeniden sığdırabilirsin.';}
  if(!focused&&focusSubject){const back=document.createElement('button');back.type='button';back.textContent='Cihazlara dön';back.onclick=()=>change('users');detail.append(document.createElement('br'),back);}
  const pEl=el('geo-points');pEl.replaceChildren();
  if(!pts.length)pEl.textContent='Görüntülenebilir izinli konum paylaşımı yok. Haritada tahmini nokta gösterilmez.';
  else{
    const table=document.createElement('table'),head=table.createTHead().insertRow();
    for(const h of ['Gmail','Koordinat','Doğruluk','Cihaz','Konum paylaşım zamanı','Harita']){const th=document.createElement('th');th.textContent=h;head.append(th);}
    const body=table.createTBody();
    for(const r of pts){const tr=body.insertRow();
      tr.insertCell().textContent=r.email;
      const coord=tr.insertCell();coord.textContent=r.lat.toFixed(5)+', '+r.lng.toFixed(5);
      tr.insertCell().textContent=Number.isFinite(r.loc_acc)&&r.loc_acc>0?'± '+Math.round(r.loc_acc)+' m':'—';
      tr.insertCell().textContent=deviceLabel(r.device);
      tr.insertCell().textContent=date(r.loc_at)+(isFreshSharedPoint(r)?' · Güncel':' · Son bilinen (eski)');
      const choose=document.createElement('button');choose.type='button';choose.textContent=String(r.sub)===focusSubject?'Seçili':'Konumu göster';choose.setAttribute('aria-pressed',String(String(r.sub)===focusSubject));choose.onclick=()=>{focusSubject=String(r.sub);focusMapPending=true;geoScrollPending=true;renderMap(data);};tr.insertCell().append(choose);
    }
    pEl.append(table);
  }
  const ownRef=currentOwnerDeviceRef();const ownSelected=Boolean(ownRef&&focused&&rows.some(row=>String(focused.sub).startsWith(String(row.sub)+':')&&row.deviceSummary?.recent?.some(record=>record.ref===ownRef)));
  renderStreetMap(el('geo-map'),pts,focusSubject,p=>{focusSubject=String(p.sub);renderMap(data);},ownStreetPoint,focusMapPending,ownSelected,fitMapPending);focusMapPending=false;fitMapPending=false;if(geoScrollPending){geoScrollPending=false;el('geo-map').scrollIntoView({block:'center',behavior:'smooth'});}
}
async function sendDeviceAction(row,record,action,tag=''){
 const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
 if(session.admin!==true||!session.csrf)throw Error('Yönetici oturumu doğrulanamadı.');
 const res=await fetch('/api/admin/device',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify({sub:row.sub,ref:record.ref,action,tag})});
 const data=await res.json();if(!res.ok)throw Error({REQUESTS_DISABLED:'Bu cihaz bildirim almayı kabul etmedi.',ALREADY_PENDING:'Yanıt bekleniyor.',REQUEST_COOLDOWN:'24 saatlik sınır dolmadı.',LOCATION_ALREADY_SHARED:'Bu cihazın güncel paylaşımı var.'}[data.code]||'Cihaz işlemi tamamlanamadı.');return data;
}
function deviceControls(row,record){
 const item=document.createElement('li');item.className='account-device-item';
 const current=row.owner&&record.ref===currentOwnerDeviceRef();
 item.dataset.current=String(current);
 const kindNames={phone:'Telefon',computer:'Bilgisayar',tablet:'Tablet',unknown:'Diğer cihaz'};
 const kind=Object.hasOwn(kindNames,record.kind)?record.kind:'unknown';
 item.dataset.kind=kind;
 const deviceHead=document.createElement('div');deviceHead.className='device-card-header';
 const icon=document.createElement('span');icon.className='device-kind-icon';icon.setAttribute('aria-hidden','true');
 icon.textContent=({phone:'📱',computer:'💻',tablet:'▣',unknown:'◈'})[kind];
 const names=document.createElement('div');names.className='device-card-names';
 const category=document.createElement('small');category.className='device-kind-name';category.textContent=kindNames[kind];
 const title=document.createElement('strong');title.textContent=record.tag||kindNames[kind];
 const platform=document.createElement('small');platform.textContent=deviceLabel(record.label);
 names.append(category,title,platform);deviceHead.append(icon,names);
 if(current){const badge=document.createElement('span');badge.className='device-current-tag';badge.textContent='Bu cihaz';deviceHead.append(badge);}
 const time=document.createElement('small');time.className='device-last-seen';time.textContent='Son cihaz kaydı: '+date(record.seen);
 const input=document.createElement('input');input.type='text';input.maxLength=60;input.value=record.tag||'';input.placeholder='Cihaz etiketi';input.setAttribute('aria-label','Cihaz etiketi');
 const save=document.createElement('button');save.type='button';save.textContent='Etiketi kaydet';
 const status=document.createElement('small');status.className='device-action-status';status.setAttribute('role','status');
 save.onclick=async()=>{save.disabled=true;try{await sendDeviceAction(row,record,'tag',input.value);title.textContent=input.value.trim()||kindNames[kind];status.textContent='Etiket kaydedildi.';}catch(e){status.textContent=e.message;}finally{save.disabled=false;}};
 item.append(deviceHead,time);const labelForm=document.createElement('div');labelForm.className='device-label-form';labelForm.append(input,save);
 const shared=isDisplayableSharedPoint(record),request=record.locationRequest;
 item.dataset.locationState=shared?(isFreshSharedPoint(record)?'fresh':'retained'):request?.state==='pending'?'pending':'unavailable';
 const locationState=document.createElement('div');locationState.className='device-location-state';
 const locationLabel=document.createElement('strong');locationLabel.textContent=shared?(isFreshSharedPoint(record)?'Güncel paylaşılan konum':'Son bilinen konum'):request?.state==='pending'?'Paylaşım isteği bekliyor':'Konum paylaşılmamış';
 const locationMeta=document.createElement('small');locationMeta.textContent=shared?(record.loc_persistent?'Kalıcı paylaşım':'Tek seferlik paylaşım')+' · '+date(record.loc_at)+(Number.isFinite(record.loc_acc)&&record.loc_acc>0?' · ± '+Math.round(record.loc_acc)+' m':''):'Cihaz sahibinin konum izni gerekir.';
 locationState.append(locationLabel,locationMeta);item.append(locationState);
 const controls=document.createElement('div');controls.className='device-location-actions';
 controls.append(locationButton(devicePoint(row,record),current?()=>void openOwnerDevicePanel():undefined));
 const button=document.createElement('button');button.type='button';button.className='location-request-button';button.textContent='Konum isteği gönder';
 const cooldown=Number(request?.at)>0&&Date.now()-Number(request.at)<86400000;
 const reason=current?'Bu cihaz: paylaşım ve izin ayarlarını aç.':shared&&isFreshSharedPoint(record)?'Güncel paylaşım var.':row.suspended?'Hesap askıda.':request?.enabled!==true?(row.owner?'Hedef cihazda Hafize konum paylaşımı durumundan bildirimleri etkinleştir.':'Hedef cihazda konum isteği bildirimleri kapalı.'):request.state==='pending'?'Cihazın yanıtı bekleniyor.':cooldown?'24 saatlik istek aralığı henüz dolmadı.':'';
 button.title=reason||'Sadece bu kayıtlı tarayıcıya izinli konum paylaşma isteği gönder.';
 button.onclick=async()=>{
   if(current){await openOwnerDevicePanel();return;}
   if(reason){status.textContent=reason;el('control-status').textContent=reason;return;}
   button.disabled=true;button.setAttribute('aria-busy','true');
   try{await sendDeviceAction(row,record,'request');el('control-status').textContent='İstek kaydedildi. Hedef cihazda Hafize açıkken gösterilecek; henüz konum alınmadı.';await load();}
   catch(e){status.textContent=e instanceof Error?e.message:'İstek gönderilemedi.';}
   finally{button.disabled=false;button.removeAttribute('aria-busy');}
 };
 controls.append(button);item.append(controls);
 status.textContent=shared?(record.loc_persistent?(isFreshSharedPoint(record)?'Kalıcı paylaşım · Güncel konum · ':'Kalıcı paylaşım · Son bilinen konum (güncel değil) · '):'Güncel izinli konum · ')+(Number.isFinite(record.loc_acc)&&record.loc_acc>0?'± '+Math.round(record.loc_acc)+' m':'Doğruluk bilinmiyor')+' · '+date(record.loc_at):'Güncel konum yok · '+(reason||requestStatusLabels[request?.state]||'İstek gönderilebilir');
 item.append(labelForm,status);return item;
}
function accountDeviceSummary(row){
  const wrap=document.createElement('div');wrap.className='account-device-summary';
  const data=row.deviceSummary||{};
  const counts=[['phone','Telefon'],['computer','Bilgisayar'],['tablet','Tablet'],['unknown','Bilinmiyor']];
  const total=Number(data.total)||0;
  const title=document.createElement('strong');title.className='device-section-heading';title.textContent=total?'Bu hesaba bağlı '+total+' cihaz kaydı':'Henüz cihaz kaydı yok';wrap.append(title);
  const chips=document.createElement('div');chips.className='device-counts';
  for(const [key,name] of counts){const count=Math.max(0,Number(data[key])||0);if(!count)continue;const chip=document.createElement('span');chip.className='device-count';const n=document.createElement('strong');n.textContent=String(count);const label=document.createElement('span');label.textContent=name;chip.append(n,label);chips.append(chip);}
  if(chips.children.length)wrap.append(chips);
  const explanation=document.createElement('small');explanation.className='device-count-explanation';explanation.textContent='Her kart bu Gmail hesabına bağlı ayrı bir tarayıcı veya uygulama kaydıdır; aynı fiziksel cihazda birden fazla kayıt olabilir.';wrap.append(explanation);
  if(total&&Array.isArray(data.recent)&&data.recent.length){const details=document.createElement('details');details.className='device-details';details.open=true;const summary=document.createElement('summary');summary.textContent='Bağlı cihazları ve konum durumlarını göster';details.append(summary);const list=document.createElement('ul');for(const record of data.recent){list.append(deviceControls(row,record));}details.append(list);wrap.append(details);}
  else if(row.device){const note=document.createElement('small');note.textContent='Önceki son giriş: '+deviceLabel(row.device)+' · sayıya dahil değil';wrap.append(note);}
  return wrap;
}
function deviceFilterKinds(row){const data=row.deviceSummary||{};const kinds=[['phone','Telefon'],['computer','Bilgisayar'],['tablet','Tablet'],['unknown','Bilinmiyor']].filter(([key])=>Number(data[key])>0).map(([,name])=>name);return kinds.length?kinds.join('|'):deviceLabel(row.device).split(' · ')[0];}
function filterCurrentDevicePage(){const selected=el('device-filter').value;const rows=[...el('rows').querySelectorAll('tr[data-device-kind]')];let visible=0;for(const row of rows){row.hidden=!!selected&&!String(row.dataset.deviceKind||'').split('|').includes(selected);if(!row.hidden)visible++;}el('device-filter-count').textContent=rows.length?'Bu sayfada '+visible+' / '+rows.length+' kayıt':'Bu sayfada kayıt yok';}
function resetFilters(){el('device-filter').value='';el('query').value='';el('days').value='30';el('event').value='';el('http-status').value='';}
function change(next,sub='',email=''){if(next==='map'&&view!=='map'&&!sub)fitMapPending=true;view=next;user=sub;selected=email;offset=0;pages=[];resetFilters();load();}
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
    location.replace('/');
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
let nightlyRequest=0;
async function nightlyStats(ticket){
 const request=++nightlyRequest;
 const current=()=>ticket===sequence&&request===nightlyRequest&&!el('panel').hidden;
 const display=(key,item,previous=null)=>{
  const stale=!item?.available&&!!previous?.value?.run;
  const run=stale?previous.value.run:item?.run;
  const states={success:'Başarılı',failure:'Başarısız',cancelled:'İptal',skipped:'Atlandı',timed_out:'Zaman aşımı'};
  el('nightly-'+key).textContent=stale?'Son kayıt · güncel veri alınamadı':!item?.available?'Veri alınamadı':!run?'Henüz kayıt yok':run.status!=='completed'?'Devam ediyor / sırada':states[run.conclusion]||'Sonuç belirsiz';
  el('nightly-'+key+'-date').textContent=run?date(run.startedAt)+' · '+String(run.sha).slice(0,12)+(stale?' · Son kanıt: '+date(previous.observedAt):''):'';
  const link=el('nightly-'+key+'-link');
  if(run&&Number.isSafeInteger(run.id)&&run.id>0)link.href='https://github.com/umitalgan061-sudo/hafize/actions/runs/'+run.id;
  else link.href='https://github.com/umitalgan061-sudo/hafize/actions/workflows/'+'quality.yml';
 };
 try{
  const r=await fetch('/api/admin/nightly-maintenance',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('nightly');const d=await r.json();if(!current())return;
  el('nightly-next').textContent='Sonraki planlanan denetim: '+date(d.nextRunAt)+' · Kanıt zamanı: '+date(d.observedAt);
  display('audit',d.audit,d.lastVerified?.audit);display('release',d.release,d.lastVerified?.release);display('postAudit',d.postAudit,d.lastVerified?.postAudit);
  const stalePull=!d.repair?.available&&!!d.lastVerified?.repair?.value?.pull;
  const pull=stalePull?d.lastVerified.repair.value.pull:d.repair?.pull;
  el('nightly-pr').textContent=stalePull?'Son kayıt · PR #'+pull.number+' · güncel veri alınamadı':!d.repair?.available?'Veri alınamadı':!pull?'Son 50 PR içinde bakım kaydı yok':pull.merged?'PR #'+pull.number+' · Birleştirildi':pull.state==='open'?'PR #'+pull.number+' · Açık':'PR #'+pull.number+' · Kapalı';
  el('nightly-pr-date').textContent=pull?date(pull.updatedAt)+' · '+String(pull.sha).slice(0,12)+(stalePull?' · Son kanıt: '+date(d.lastVerified.repair.observedAt):''):'';
  el('nightly-pr-link').href=pull&&Number.isSafeInteger(pull.number)&&pull.number>0?'https://github.com/umitalgan061-sudo/hafize/pull/'+pull.number:'https://github.com/umitalgan061-sudo/hafize/pulls';
 }catch{if(current()){el('nightly-next').textContent='Bakım kaydı alınamadı; işlem başarısı doğrulanmadı.';display('audit',null);display('release',null);display('postAudit',null);el('nightly-pr').textContent='Veri alınamadı';el('nightly-pr-date').textContent='';el('nightly-pr-link').href='https://github.com/umitalgan061-sudo/hafize/pulls';}}
}
el('nightly-refresh').onclick=()=>void nightlyStats(sequence);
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
let intelligenceRequest=0;
async function intelligenceStats(ticket){const id=++intelligenceRequest;const current=()=>ticket===sequence&&id===intelligenceRequest&&!el('panel').hidden;const output=el('runtime-intelligence-metrics'),status=el('runtime-intelligence-status');if(!current())return;status.textContent='Kontrol ediliyor…';output.replaceChildren();try{const r=await fetch('/api/models/status/lab',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(r.status===403?'owner':'unavailable');const labStatus=await r.json();const rows=runtimeIntelligenceRows(labStatus);if(!current())return;renderModelAccess(labStatus);for(const entry of rows){const item=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong');label.textContent=entry.label;value.textContent=entry.value;item.append(label,value);output.append(item);}status.textContent='Son kontrol: '+date(Date.now())+' · Süreç içi gözlem';}catch(error){if(current()){output.replaceChildren();status.textContent=error instanceof Error&&error.message==='owner'?'Model laboratuvarı için yapılandırılmış sahip erişimi gerekli.':'Güncel ölçüm alınamadı; çalışma durumu doğrulanmadı.';}}}
el('runtime-intelligence-refresh').onclick=()=>void intelligenceStats(sequence);
function renderModelAccess(body){const output=el('model-access-rows');output.replaceChildren();for(const entry of modelAccessRows(body)){const item=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong');label.textContent=entry.label;value.textContent=entry.value;item.append(label,value);output.append(item);}}
/** Owner-started, bounded check on the live server: at most two models per press, inside the lab's 12-request / 10-minute budget. The NVIDIA key never leaves the server. */
el('model-access-run').onclick=async()=>{const button=el('model-access-run'),status=el('model-access-status');button.disabled=true;status.textContent='Ölçülüyor… (en fazla 2 model)';
 try{const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());if(!session.admin||!session.csrf)throw Error('MODEL_LAB_OWNER_REQUIRED');
  const response=await fetch('/api/models/status/lab',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify({action:'batch'}),signal:AbortSignal.timeout(170000)});
  const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(typeof body?.error==='string'?body.error:'failed');
  renderModelAccess(body);status.textContent='Son ölçüm: '+date(Date.now())+' · canlı sunucuda, sentetik kısa test';
 }catch(error){status.textContent=modelAccessError(error instanceof Error?error.message:'');}
 finally{button.disabled=false;}};
/** Owner-started real-model check of the live-tab step chooser (4 model calls, once per 10 minutes). */
el('browser-check-run').onclick=async()=>{const button=el('browser-check-run'),status=el('browser-check-status'),rows=el('browser-check-rows');button.disabled=true;status.textContent='Sınanıyor… (4 model isteği)';
 try{const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());if(!session.admin||!session.csrf)throw Error('MODEL_LAB_OWNER_REQUIRED');
  const response=await fetch('/api/models/status/browser-agent',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:'{}',signal:AbortSignal.timeout(130000)});
  const body=await response.json().catch(()=>({}));
  if(response.status===429){status.textContent='Son sınamanın üzerinden 10 dakika geçmedi; '+Math.ceil((Number(body?.retryAfterSeconds)||60)/60)+' dk sonra tekrar dene.';return;}
  if(!response.ok)throw Error(typeof body?.error==='string'?body.error:'failed');
  rows.replaceChildren();
  for(const r of Array.isArray(body.results)?body.results:[]){const item=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong');label.textContent=String(r.label||'');value.textContent=(r.ok?'Geçti':'Geçmedi')+' · '+String(r.note||'')+(r.modelMs?' · '+r.modelMs+' ms':'');item.append(label,value);rows.append(item);}
  status.textContent='Son sınama: '+date(Date.now())+' · '+body.passed+'/'+body.total+' geçti · model '+String(body.model||'bilinmiyor')+' · gerçek model, tarayıcı yok';
 }catch(error){status.textContent=error instanceof Error&&error.message==='MODEL_LAB_OWNER_REQUIRED'?'Bu sınama yalnız yönetici oturumunda çalışır.':'Sınama şu an yapılamadı. Model erişimini ölçüp tekrar dene.';}
 finally{button.disabled=false;}};
/** Owner-started real-model + real-Chromium task on the server's offline test form (about 4 model calls, once per 30 minutes). */
el('browser-e2e-run').onclick=async()=>{const button=el('browser-e2e-run'),status=el('browser-e2e-status'),rows=el('browser-e2e-rows');button.disabled=true;status.textContent='Sınanıyor… (gerçek model, gerçek Chromium)';
 try{const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());if(!session.admin||!session.csrf)throw Error('MODEL_LAB_OWNER_REQUIRED');
  const response=await fetch('/api/models/status/browser-e2e',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:'{}',signal:AbortSignal.timeout(160000)});
  const body=await response.json().catch(()=>({}));
  if(response.status===429){status.textContent='Son sınamanın üzerinden 30 dakika geçmedi; '+Math.ceil((Number(body?.retryAfterSeconds)||60)/60)+' dk sonra tekrar dene.';return;}
  if(!response.ok)throw Error(typeof body?.error==='string'?body.error:'failed');
  rows.replaceChildren();
  const add=(label,value)=>{const item=document.createElement('div'),l=document.createElement('span'),v=document.createElement('strong');l.textContent=label;v.textContent=value;item.append(l,v);rows.append(item);};
  add('Görev',String(body.goal||''));
  for(const c of Array.isArray(body.checks)?body.checks:[])add(String(c.label||''),(c.ok?'Geçti':'Geçmedi')+' · '+String(c.note||''));
  for(const s of Array.isArray(body.steps)?body.steps:[])add('Adım '+Number(s.step),String(s.kind||'')+' · '+String(s.result||'')+' · model '+Number(s.modelMs)+' ms');
  status.textContent='Son sınama: '+date(Date.now())+' · '+body.passed+'/'+body.total+' denetim geçti · model '+String(body.model||'bilinmiyor')+' · '+Math.round(Number(body.totalMs)/1000)+' sn · '+String(body.kind||'');
 }catch(error){const m=error instanceof Error?error.message:'';status.textContent=m==='MODEL_LAB_OWNER_REQUIRED'?'Bu sınama yalnız yönetici oturumunda çalışır.':m==='BROWSER_UNAVAILABLE'?'Sunucuda Chromium bulunamadı.':/MEMORY|HEADROOM/.test(m)?'Sunucuda yeterli bellek yok; sınama yapılmadı.':'Sınama şu an yapılamadı. Model erişimini ölçüp tekrar dene.';}
 finally{button.disabled=false;}};
/** Owner-started check of the separate cloud browser worker (public health only; may wake a sleeping free worker). */
el('worker-check-run').onclick=async()=>{const button=el('worker-check-run'),status=el('worker-check-status'),rows=el('worker-check-rows');button.disabled=true;status.textContent='Denetleniyor… (uyuyan işçinin uyanması bir dakikayı bulabilir)';
 try{const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());if(!session.admin||!session.csrf)throw Error('MODEL_LAB_OWNER_REQUIRED');
  const response=await fetch('/api/models/status/browser-worker',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:'{}',signal:AbortSignal.timeout(90000)});
  const body=await response.json().catch(()=>({}));
  if(response.status===429){status.textContent='Son denetimin üzerinden bir dakika geçmedi.';return;}
  if(!response.ok)throw Error(typeof body?.error==='string'?body.error:'failed');
  rows.replaceChildren();
  for(const r of browserWorkerRows(body)){const item=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong');label.textContent=r.label;value.textContent=r.value;item.append(label,value);rows.append(item);}
  status.textContent='Son denetim: '+date(Date.now());
 }catch(error){status.textContent=error instanceof Error&&error.message==='MODEL_LAB_OWNER_REQUIRED'?'Bu denetim yalnız yönetici oturumunda çalışır.':'Denetim şu an yapılamadı.';}
 finally{button.disabled=false;}};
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
async function registerCurrentDevice(){return Boolean(await refreshOwnerDevice());}
async function load(){
  const ticket=++sequence;
  el('refresh').disabled=true;el('refresh').textContent='Yenileniyor…';el('retry-directory').hidden=true;
  // Keep the old expiration timer armed while the network request is pending.
  const params=new URLSearchParams({view,offset:String(offset),q:el('query').value,user,days:el('days').value,event:el('event').value,status:el('http-status').value});
  try{
    const response=await fetch('/api/admin/directory?'+params,{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(ticket!==sequence)return;
    if(!response.ok){
      disposeStreetMap();el('geo-points').replaceChildren();el('rows').replaceChildren();
      el('panel').hidden=true;scheduleDisplayExpiry([]);
      el('retry-directory').hidden=response.status===401||response.status===403;
      el('login').hidden=response.status!==401;
      if(response.status===503){
        const failure=await response.json().catch(()=>null);
        if(ticket!==sequence)return;
        const recover=failure?.error==='ACCOUNT_SESSION_UNAVAILABLE';
        el('login').hidden=!recover;
        el('status').textContent=recover?'Oturum geri yüklenemedi. Ana sayfadan Google ile yeniden giriş yap.':'Hesap kayıtlarına geçici olarak ulaşılamıyor. Tekrar dene.';
        // DIRECTORY_UNAVAILABLE is emitted only after the server verifies owner access.
        // Never reveal the console on session/policy failures, 401, 403 or unknown errors.
        const outageMessage=directoryOutageMessage(response.status,failure);
        if(outageMessage){
          el('admin-directory').hidden=true;
          el('geo-selection').replaceChildren();
          el('device-page-summary').textContent='';
          setOwnStreetPoint(null);
          for(const dialog of el('admin-directory').querySelectorAll('dialog[open]'))dialog.close();
          for(const key of ['users','active24h','active7d','events24h','events30d'])el('metric-'+key).textContent='—';
          for(const key of ['success','clientErrors','serverErrors','medianMs','p95Ms'])el('sample-'+key).textContent='—';
          el('trend').replaceChildren();el('event-types').textContent='Veri alınamadı.';
          el('analytics-status').textContent='Hesap deposu erişilemiyor.';el('sample-info').textContent='Örneklem alınamadı.';
          el('storage').textContent='Hesap deposu erişilemiyor; kayıtların silindiği veya kurtarıldığı doğrulanmadı.';
          el('status').textContent=outageMessage;
          el('panel').hidden=false;
          // Do not make more directory requests while the store is unavailable.
          void health(ticket);void runtimeStats(ticket);void modelStats(ticket);void intelligenceStats(ticket);void nightlyStats(ticket);
          el('last-refresh').textContent='Son kontrol: '+date(Date.now());
        }
      }else if(response.status===401){
        const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
        if(ticket!==sequence)return;
        el('login').hidden=!session.googleEnabled;
        el('status').textContent=session.googleEnabled?'Hafize ana sayfasından Gmail hesabınla giriş yap.':'Google girişi sunucuda henüz yapılandırılmadı.';
      }else el('status').textContent=response.status===403?'Bu hesabın yönetim yetkisi yok.':'Kayıtlara ulaşılamadı.';
      return;
    }
    const data=await response.json();if(ticket!==sequence)return;
    scheduleDisplayExpiry(view==='map'||view==='users'?(Array.isArray(data.rows)?data.rows:[]):[]);
    el('login').hidden=true;el('admin-directory').hidden=false;el('panel').hidden=false;void registerCurrentDevice().catch(()=>false);void overview(ticket);void analytics(ticket);void health(ticket);void runtimeStats(ticket);void modelStats(ticket);void intelligenceStats(ticket);void nightlyStats(ticket);el('last-refresh').textContent='Son yenileme: '+date(Date.now());
    const isMap=view==='map';el('device-page-summary').hidden=view!=='users';if(!isMap){disposeStreetMap();}
    el('geo-panel').hidden=!isMap;el('table-scroll').hidden=isMap;el('filters').hidden=isMap;el('prev').parentElement.hidden=isMap;
    el('users').setAttribute('aria-pressed',String(view==='users'));el('events').setAttribute('aria-pressed',String(view==='events'));el('locations').setAttribute('aria-pressed',String(isMap));
    el('login-events').setAttribute('aria-pressed',String(view==='events'&&el('event').value==='login'));
    if(isMap){el('title').textContent='Paylaşılan konumlar';el('status').textContent='Tek seferlik güncel konumlar ve izinli kalıcı paylaşımların son bilinen konumları gösterilir. Eski konum canlı konum değildir.';renderMap(data);return;}
    const users=view==='users';el('event-filters').hidden=users;
    el('title').textContent=users?'Hesaplar ve bağlı cihazlar':selected||(el('event').value==='login'?'Giriş kayıtları · Türkiye saati':'Etkinlik günlüğü');
    el('status').textContent=users?(currentOwnerDeviceRef()?'Cihaz konumu yalnızca açıkça paylaşılmışsa gösterilir.':'Bu tarayıcının cihaz kaydı doğrulanamadı; yenilemeyi dene.'):'Son 30 gün içindeki en son 50.000 etkinlik.';
    el('head').replaceChildren();const tr=el('head').insertRow();
    el('table-scroll').classList.toggle('account-card-view',users);
    for(const h of users?['Hesaplar ve kayıtlı cihazlar']:['Gmail','Zaman (TSİ, saniye)','Olay','Cihaz (olay anı)','HTTP','Süre']){
      const th=document.createElement('th');th.textContent=h;tr.append(th);
    }
    el('rows').replaceChildren();if(!data.rows.length){const cell=el('rows').insertRow().insertCell();cell.colSpan=users?1:6;cell.textContent='Bu sayfada eşleşen kayıt bulunamadı.';}
    for(const r of data.rows){const row=el('rows').insertRow();row.dataset.deviceKind=users?deviceFilterKinds(r):deviceLabel(r.device).split(' · ')[0];
      if(!users){for(const v of [r.email,date(r.time),r.event,deviceLabel(r.device),r.status,r.ms+' ms'])row.insertCell().textContent=String(v);continue;}
      const cell=row.insertCell();cell.className='account-card-cell';
      const card=document.createElement('article');card.className='account-profile-card';cell.append(card);
      const top=document.createElement('div');top.className='account-profile-top';card.append(top);
      const identity=document.createElement('div');identity.className='account-profile-identity';top.append(identity);
      const email=document.createElement('h3');email.textContent=r.email;
      const role=document.createElement('span');role.className='label-badge';role.textContent=r.owner?'Yönetici':r.suspended?'Askıda':'Etkin';
      const accountCaption=document.createElement('div');accountCaption.className='account-identity-caption';accountCaption.textContent='GMAIL HESABI';identity.append(accountCaption,email,role);
      const metadata=document.createElement('p');metadata.className='muted';metadata.textContent='Son etkinlik: '+date(r.seen)+' · Günlük kota: '+(r.owner?'Muaf':String(r.dailyUsed??0)+' / '+String(r.dailyLimit??100));identity.append(metadata);
      const tags=document.createElement('div');tags.className='account-profile-tags';
      const labels=Array.isArray(r.labels)?r.labels:[];for(const label of labels){const badge=document.createElement('span');badge.className='label-badge';badge.textContent=String(label);tags.append(badge);}identity.append(tags);
      const actions=document.createElement('div');actions.className='account-profile-actions';top.append(actions);
      const act=(name,fn,danger=false)=>{const button=document.createElement('button');button.type='button';button.textContent=name;if(danger)button.className='danger';button.onclick=fn;actions.append(button);};
      act('Etkinlik',()=>change('events',r.sub,r.email));act('Hesabı etiketle',()=>showLabels(r));
      if(!r.owner){act('Kota',()=>showQuota(r));act('Kaydı sil',()=>showDelete(r),true);for(const action of [r.suspended?'restore':'suspend','revoke'])act(controlNames[action],()=>showControl(r,action));}
      card.append(accountDeviceSummary(r));
      if(isFreshSharedPoint(r)){const legacy=document.createElement('p');legacy.className='muted';legacy.textContent='Eski hesap düzeyinde izinli paylaşım (cihaza bağlanmamış)';card.append(legacy,locationButton(r));}
    }
    filterCurrentDevicePage();
    if(users){const devices=data.rows.flatMap(row=>Array.isArray(row.deviceSummary?.recent)?row.deviceSummary.recent:[]);const fresh=devices.filter(d=>isFreshSharedPoint(d)).length;const pending=devices.filter(d=>d.locationRequest?.state==='pending').length;const persistent=devices.filter(d=>d.loc_persistent===true).length;const retained=devices.filter(d=>isDisplayableSharedPoint(d)&&!isFreshSharedPoint(d)).length;
    el('device-page-summary').textContent=data.rows.length+' Gmail hesabı · '+devices.length+' kayıtlı cihaz · Güncel konum: '+fresh+' · Son bilinen konum: '+retained+' · Konumu yok: '+(devices.length-fresh-retained)+' · Kalıcı paylaşım: '+persistent+' · Bekleyen istek: '+pending;}
    nextOffset=Object.hasOwn(data,'nextOffset')?data.nextOffset:(offset+50<data.total?offset+50:null);
    el('page').textContent=data.storage==='redis'?('Sayfa '+(pages.length+1)+' · '+data.rows.length+' sonuç · '+data.total+' toplam kayıt'):data.total?(offset+1)+'–'+(offset+data.rows.length)+' / '+data.total:'Kayıt bulunamadı';
    el('prev').disabled=offset===0;el('next').disabled=nextOffset===null;
  }catch{if(ticket===sequence){disposeStreetMap();el('geo-points').replaceChildren();el('geo-selection').replaceChildren();el('rows').replaceChildren();el('panel').hidden=true;scheduleDisplayExpiry([]);el('retry-directory').hidden=false;el('status').textContent='Kayıtlar yüklenemedi. Tekrar deneyebilirsin.';}}
  finally{if(ticket===sequence){el('refresh').disabled=false;el('refresh').textContent='Yenile';}}
}
let selfLocationBusy=false;
async function ownLocationAction(clear){
  if(selfLocationBusy)return;
  selfLocationBusy=true;
  const share=el('geo-self-share'),remove=el('geo-self-clear'),status=el('geo-self-status');
  share.disabled=true;remove.disabled=true;
  try{
    if(!clear&&(!window.isSecureContext||!navigator.geolocation))throw Error('Bu tarayıcıda güvenli konum paylaşımı desteklenmiyor.');
    const sessionResponse=await fetch('/api/auth/session',{cache:'no-store'});
    if(!sessionResponse.ok)throw Error('Oturum doğrulanamadı.');
    const session=await sessionResponse.json();
    if(session.admin!==true||!session.csrf)throw Error('Yönetici oturumu doğrulanamadı.');
    let body:{clear?:boolean;lat?:number;lng?:number;accuracy?:number}={clear:true};
    if(!clear){
      status.textContent='Tarayıcıdan konum izni bekleniyor…';
      const position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
      const {latitude,longitude,accuracy}=position.coords;
      body={lat:latitude,lng:longitude,accuracy};
    }
    const device=await refreshOwnerDevice();if(!device)throw Error('Bu tarayıcının cihaz kaydı doğrulanamadı.');
    const response=await fetch('/api/account/device',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify(clear?{action:'clear'}:{action:'share_persistent',...body,...(device.request.state==='pending'?{at:device.request.at}:{})})});
    if(!response.ok)throw Error('Konum işlemi tamamlanamadı (HTTP '+response.status+').');
    status.textContent=clear?'Kendi konum paylaşımın kaldırıldı.':'Bu cihazın kalıcı konum paylaşımı etkinleştirildi.';
    setOwnStreetPoint(clear?null:{lat:body.lat,lng:body.lng,at:Date.now()});
    if(!clear)focusSubject='';
    await refreshOwnerDevice();await load();
  }catch(error){status.textContent=error?.code===1?'Konum izni verilmedi. Herhangi bir koordinat gönderilmedi.':error?.code===2?'Cihaz konumu alınamadı.':error?.code===3?'Konum isteği zaman aşımına uğradı.':error instanceof Error?error.message:'Konum işlemi tamamlanamadı.';}
  finally{selfLocationBusy=false;share.disabled=false;remove.disabled=false;}
}
function setOwnStreetPoint(point){
  ownStreetPoint=point;
  if(ownStreetExpiry!==null)clearTimeout(ownStreetExpiry);
  el('geo-self-street').hidden=!point;
  if(point)ownStreetExpiry=setTimeout(()=>setOwnStreetPoint(null),15*60*1000);
}
el('geo-self-street').onclick=()=>{
  const point=ownStreetPoint;
  if(!point||Date.now()-point.at>15*60*1000){setOwnStreetPoint(null);return;}
  const url=new URL('https://www.openstreetmap.org/');
  url.searchParams.set('mlat',String(point.lat));url.searchParams.set('mlon',String(point.lng));
  url.hash='map=17/'+point.lat+'/'+point.lng;
  window.open(url.toString(),'_blank','noopener,noreferrer');
};
el('geo-self-share').onclick=()=>void ownLocationAction(false);
el('geo-self-clear').onclick=()=>void ownLocationAction(true);
el('signout').onclick=()=>{disposeStreetMap();setOwnStreetPoint(null);void signout();};
el('reset').onclick=()=>{resetFilters();pages=[];offset=0;load();};
let timer=null;el('auto-refresh').onchange=()=>{if(timer!==null){clearInterval(timer);timer=null;}if(el('auto-refresh').checked)timer=setInterval(()=>{if(!document.hidden&&!el('panel').hidden&&!el('admin-directory').hidden&&offset===0&&!el('control-dialog').open&&!el('labels-dialog').open&&!el('quota-dialog').open&&!el('delete-dialog').open&&!el('refresh').disabled&&!document.querySelector('.owner-device-dialog[open]')&&!el('filters').contains(document.activeElement)&&!el('rows').contains(document.activeElement)&&!selfLocationBusy)load();},60000);};
el('users').onclick=()=>change('users');el('events').onclick=()=>change('events');el('login-events').onclick=()=>{view='events';user='';selected='';offset=0;pages=[];resetFilters();el('event').value='login';load();};el('locations').onclick=()=>{focusSubject='';focusMapPending=false;fitMapPending=true;change('map');};
el('device-filter').onchange=filterCurrentDevicePage;
el('filters').onsubmit=e=>{e.preventDefault();pages=[];offset=0;load();};el('refresh').onclick=load;
el('prev').onclick=()=>{offset=pages.pop()??0;load();};el('next').onclick=()=>{if(nextOffset===null)return;pages.push(offset);offset=nextOffset;load();};
el('retry-directory').onclick=load;
el('auto-refresh').onchange();
try{startOwnerDevicePanel();}catch{console.warn("Cihaz paneli başlatılamadı.");}
window.addEventListener('hafize:owner-device-changed',()=>void load());
window.addEventListener('hafize:owner-device-unavailable',()=>{el('control-status').textContent='Bu cihaz doğrulanamadı. İnternet bağlantısını kontrol edip tekrar giriş yap.';});
load();
