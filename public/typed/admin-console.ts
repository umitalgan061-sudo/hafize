import {isFreshSharedPoint,centeredGeoViewport} from './admin-map-selection.ts';
const el=id=>document.getElementById(id);
let view='users', offset=0, user='', selected='', sequence=0;
let pages=[],nextOffset=null;
const date=n=>{const d=new Date(n);return Number.isFinite(d.getTime())?d.toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'—';};
const deviceLabel=value=>{const raw=String(value||'').trim();if(!raw)return 'Bilinmiyor';const v=raw.toLowerCase();const kind=/ipad|tablet/.test(v)?'Tablet':/mobile|telefon|iphone|android|phone/.test(v)?'Telefon':/desktop|bilgisayar|windows|macintosh|linux|macos|pc\b/.test(v)?'Bilgisayar':'Bilinmiyor';return raw.toLowerCase().split(' · ')[0]===kind.toLowerCase()?raw:kind+' · '+raw;};
const SVGNS='http://www.w3.org/2000/svg';
const svgEl=(name,attrs)=>{const e=document.createElementNS(SVGNS,name);for(const k in attrs)e.setAttribute(k,String(attrs[k]));return e;};
const GEO_DATA_URL='/world-countries-110m.geojson';
let geoDataPromise=null,geoRenderVersion=0;
const geoViewport=centeredGeoViewport(35,39,24);
let localPlacePromise=null,regionalMapPromise=null;
const loadLocalMapAsset=(url)=>fetch(url,{cache:'force-cache'}).then(r=>{if(!r.ok)throw Error('map HTTP '+r.status);return r.json();});
const loadRegionalMap=()=>regionalMapPromise??=loadLocalMapAsset('/map-region-50m.geojson').then(data=>{if(data?.type!=='FeatureCollection'||!Array.isArray(data.features)||data.features.length<20)throw Error('regional map invalid');return data;}).catch(e=>{regionalMapPromise=null;throw e;});
const loadMapPlaces=()=>localPlacePromise??=loadLocalMapAsset('/map-places-50m.json').then(data=>{if(!Array.isArray(data)||data.length<1000)throw Error('city layer invalid');return data;}).catch(e=>{localPlacePromise=null;throw e;});
let focusSubject='',geoScrollPending=false,geoFocusPending=false;
let ownStreetPoint=null,ownStreetExpiry=null,displayExpiry=null;
function devicePoint(row,record){return {...record,sub:row.sub+':'+record.ref,email:row.email,device:(record.tag?record.tag+' · ':'')+record.label};}
function sharedDevicePoints(rows){return rows.flatMap(row=>(row.deviceSummary?.recent||[]).filter(record=>isFreshSharedPoint(record)).map(record=>devicePoint(row,record)));}
function scheduleDisplayExpiry(rows){
  if(displayExpiry!==null)clearTimeout(displayExpiry);displayExpiry=null;
  const expiries=[...rows,...sharedDevicePoints(rows)].filter(r=>isFreshSharedPoint(r)).map(r=>Number(r.loc_at)+15*60*1000);
  if(expiries.length)displayExpiry=setTimeout(()=>{displayExpiry=null;el('geo-map').replaceChildren();el('geo-points').replaceChildren();el('geo-selection').replaceChildren();el('rows').replaceChildren();void load();},Math.max(1,Math.min(...expiries)-Date.now()+1));
}
function centerGeo(lng,lat,width){Object.assign(geoViewport,centeredGeoViewport(lng,lat,width));}
function openSharedMap(row){focusSubject=String(row.sub||'');geoScrollPending=true;geoFocusPending=true;change('map');}
function locationButton(row){const b=document.createElement('button');b.type='button';b.className='geo-open-button';const shared=isFreshSharedPoint(row);b.textContent=shared?'Haritada göster':'Konum paylaşılmadı';b.title=shared?'İzinle paylaşılan son konumu aç':'Güncel izinli konum yok';b.disabled=!shared;b.onclick=()=>openSharedMap(row);return b;}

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
// Simplified local silhouettes keep the dashboard useful offline and avoid
// leaking owner visits to a third-party tile provider. The detailed local
// Natural Earth dataset replaces these only after it has been validated.
const GEO_LAND=[
 [[-168,72],[-145,70],[-128,55],[-112,52],[-100,25],[-82,25],[-80,9],[-98,17],[-118,31],[-132,50],[-168,60]],
 [[-82,12],[-68,10],[-50,3],[-34,-8],[-45,-24],[-56,-38],[-70,-55],[-78,-34],[-76,-10]],
 [[-55,83],[-22,76],[-18,61],[-42,58],[-60,67]],
 [[-11,36],[-5,59],[20,71],[45,69],[60,55],[48,42],[28,36],[12,35]],
 [[-17,35],[10,37],[32,30],[51,12],[42,-15],[27,-35],[12,-35],[-5,-5]],
 [[38,70],[75,76],[112,72],[150,60],[171,52],[158,40],[130,32],[122,18],[104,3],[80,8],[60,24],[45,40]],
 [[112,-11],[154,-10],[153,-28],[136,-44],[116,-34]],
 [[166,-34],[178,-38],[174,-47],[166,-45]]
];
const projectGeo=([lng,lat])=>(lng+180)+','+(90-lat);
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const loadWorldData=()=>geoDataPromise??=fetch(GEO_DATA_URL,{cache:'force-cache'}).then(async response=>{
  if(!response.ok)throw Error('world map HTTP '+response.status);
  const data=await response.json();
  if(data?.type!=='FeatureCollection'||!Array.isArray(data.features)||data.features.length<170)throw Error('world map invalid');
  return data;
}).catch(error=>{geoDataPromise=null;throw error;});
const geometryRings=geometry=>geometry?.type==='Polygon'?geometry.coordinates:geometry?.type==='MultiPolygon'?geometry.coordinates.flat():[];
const geometryPath=geometry=>geometryRings(geometry).map(ring=>ring.map((coordinate,index)=>(index?'L':'M')+projectGeo(coordinate)).join('')+'Z').join('');
function installGeoNavigation(host,svg,status){
  const view=geoViewport;
  const apply=()=>{svg.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' '));for(const dot of svg.querySelectorAll('.geo-dot'))dot.setAttribute('r',String(view.w/160));
    const layer=svg.querySelector('.geo-places');if(layer){const size=view.w/85,occupied=[];for(const item of layer.children){const x=Number(item.getAttribute('data-x')),y=Number(item.getAttribute('data-y')),rank=Number(item.getAttribute('data-rank'));const limit=view.w>70?0:view.w>35?1:view.w>15?2:view.w>6?4:10;const inside=x>=view.x&&x<=view.x+view.w&&y>=view.y&&y<=view.y+view.h;const visible=inside&&rank<=limit&&!occupied.some(q=>Math.abs(q[0]-x)<size*5&&Math.abs(q[1]-y)<size*1.5);item.setAttribute('display',visible?'inline':'none');if(visible){occupied.push([x,y]);const label=item.querySelector('text');label.setAttribute('font-size',String(size));label.setAttribute('dx',String(size*.65));label.setAttribute('dy',String(-size*.4));item.querySelector('circle').setAttribute('r',String(size*.2));}}}
  };
  apply();
  const zoom=scale=>{const nextW=clamp(view.w*scale,.25,360),nextH=nextW/2;view.x=clamp(view.x+(view.w-nextW)/2,0,360-nextW);view.y=clamp(view.y+(view.h-nextH)/2,0,180-nextH);view.w=nextW;view.h=nextH;apply();};
  const reset=()=>{Object.assign(view,{x:0,y:0,w:360,h:180});apply();};
  const controls=document.createElement('div');controls.className='geo-map-controls';controls.setAttribute('aria-label','Harita kontrolleri');
  for(const [label,text,action] of [['Yakınlaştır','+',()=>zoom(.7)],['Uzaklaştır','−',()=>zoom(1.4)],['Türkiye görünümüne dön','TR',()=>{Object.assign(view,centeredGeoViewport(35,39,24));apply();}],['Dünya görünümüne dön','⌂',reset]]){
    const button=document.createElement('button');button.type='button';button.setAttribute('aria-label',label);button.title=label;button.textContent=text;button.onclick=action;controls.append(button);
  }
  host.append(controls,status);svg.addEventListener('hafize:map-layer-ready',apply);
  let drag=null;
  svg.addEventListener('pointerdown',event=>{if(event.button!==0)return;drag={x:event.clientX,y:event.clientY,vx:view.x,vy:view.y};svg.setPointerCapture(event.pointerId);svg.classList.add('is-dragging');});
  svg.addEventListener('pointermove',event=>{if(!drag)return;view.x=clamp(drag.vx-(event.clientX-drag.x)/svg.clientWidth*view.w,0,360-view.w);view.y=clamp(drag.vy-(event.clientY-drag.y)/svg.clientHeight*view.h,0,180-view.h);apply();});
  const stopDrag=()=>{drag=null;svg.classList.remove('is-dragging');};
  svg.addEventListener('pointerup',stopDrag);svg.addEventListener('pointercancel',stopDrag);
  svg.addEventListener('wheel',event=>{event.preventDefault();zoom(event.deltaY<0?.82:1.22);},{passive:false});
  let pinch=0;svg.addEventListener('touchstart',e=>{if(e.touches.length===2){drag=null;pinch=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);}}, {passive:true});svg.addEventListener('touchmove',e=>{if(e.touches.length!==2||!pinch)return;e.preventDefault();const distance=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);if(distance>0){zoom(pinch/distance);pinch=distance;}},{passive:false});svg.addEventListener('touchend',()=>{pinch=0;});svg.addEventListener('touchcancel',()=>{pinch=0;});
}
// Dependency-free equirectangular projection: x=lng+180, y=90-lat on a 360×180 viewBox.
function renderGeoSvg(points){
  const host=el('geo-map'),ticket=++geoRenderVersion;host.replaceChildren();host.dataset.mapReady='fallback';
  const focused=points.find(r=>String(r.sub)===focusSubject),shouldFocus=geoFocusPending;geoFocusPending=false;if(focused&&shouldFocus)centerGeo(focused.lng,focused.lat,1);
  const svg=svgEl('svg',{viewBox:'0 0 360 180',preserveAspectRatio:'xMidYMid meet'});
  const title=svgEl('title',{});title.textContent='Dünya haritası ve izinle paylaşılan kesin kullanıcı konumları';svg.append(title);
  svg.append(svgEl('rect',{x:0,y:0,width:360,height:180,class:'geo-ocean'}));
  const land=svgEl('g',{class:'geo-landmasses geo-fallback-land'});
  for(const polygon of GEO_LAND)land.append(svgEl('polygon',{points:polygon.map(projectGeo).join(' '),class:'geo-land'}));
  for(const [name,lng,lat] of [['K. Amerika',-100,48],['G. Amerika',-60,-18],['Avrupa',16,54],['Afrika',20,3],['Asya',95,48],['Okyanusya',140,-27]]){
    const t=svgEl('text',{x:lng+180,y:90-lat,class:'geo-region-label'});t.textContent=name;land.append(t);
  }
  svg.append(land);
  const grid=svgEl('g',{class:'geo-graticule'});
  for(let lng=-150;lng<=150;lng+=30)grid.append(svgEl('line',{x1:lng+180,y1:0,x2:lng+180,y2:180}));
  for(let lat=-60;lat<=60;lat+=30)grid.append(svgEl('line',{x1:0,y1:90-lat,x2:360,y2:90-lat}));
  grid.append(svgEl('rect',{x:0.5,y:0.5,width:359,height:179,fill:'none'}));
  svg.append(grid);
  const markers=svgEl('g',{class:'geo-markers'});
  for(const r of points){
    const x=r.lng+180,y=90-r.lat;
    const dot=svgEl('circle',{cx:x,cy:y,r:.55,class:'geo-dot'+(String(r.sub)===focusSubject?' geo-dot-selected':''),tabindex:0,role:'button','aria-label':'Paylaşılan konumu seç'});
    const select=()=>{if(isFreshSharedPoint(r))openSharedMap(r);};dot.addEventListener('click',select);dot.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}});
    const title=svgEl('title',{});title.textContent=(r.email||'')+' · '+date(r.loc_at);dot.append(title);
    markers.append(dot);
  }
  svg.append(markers);host.append(svg);
  const status=document.createElement('div');status.className='geo-map-status';status.setAttribute('role','status');status.textContent='Ayrıntılı dünya haritası yükleniyor…';
  installGeoNavigation(host,svg,status);
  void Promise.all([loadWorldData(),loadRegionalMap().catch(()=>null),loadMapPlaces().catch(()=>null)]).then(([data,regional,places])=>{
    if(ticket!==geoRenderVersion||!host.isConnected)return;
    const countries=svgEl('g',{class:'geo-countries-layer'});
    const detailedCodes=new Set((regional?.features||[]).map(f=>String(f.properties?.iso2||'').toUpperCase()));
    const features=[...data.features.filter(f=>!detailedCodes.has(String(f.properties?.iso2||'').toUpperCase())),...(regional?.features||[])];
    for(const feature of features){
      const code=String(feature.properties?.iso2||'').toUpperCase();
      const path=svgEl('path',{d:geometryPath(feature.geometry),class:'geo-country-shape','data-country':code});
      const name=String(feature.properties?.name||code||'Ülke'),pathTitle=svgEl('title',{});pathTitle.textContent=name;path.append(pathTitle);countries.append(path);
    }
    land.replaceWith(countries);
    if(places){const layer=svgEl('g',{class:'geo-places','aria-hidden':'true'});for(const p of [...places].sort((a,b)=>a.rank-b.rank)){if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat))continue;const x=p.lon+180,y=90-p.lat;const item=svgEl('g',{'data-x':x,'data-y':y,'data-rank':p.rank,display:'none'});const label=svgEl('text',{x,y,class:'geo-place-label'});label.textContent=p.name==='Istanbul'?'İstanbul':p.name==='Izmir'?'İzmir':p.name;item.append(svgEl('circle',{cx:x,cy:y,class:'geo-place-dot'}),label);layer.append(item);}svg.insertBefore(layer,markers);}
    svg.dispatchEvent(new Event('hafize:map-layer-ready'));
    host.dataset.mapReady='detailed';host.dataset.countryShapes=String(features.length);
    status.textContent='Natural Earth · '+(regional?'Türkiye ve çevresi 1:50 milyon':'Dünya 1:110 milyon')+(places?' · Şehir adları':' · Şehir katmanı yüklenemedi')+' · İzinli noktalar: '+points.length+' · Sokak düzeyinde değildir';status.classList.add('is-ready');
  }).catch(()=>{if(ticket===geoRenderVersion){host.dataset.mapReady='fallback';status.textContent='Ayrıntılı harita yüklenemedi; yalnızca şematik görünüm. Yenile düğmesiyle tekrar dene.';status.classList.add('is-warning');}});
}
function renderMap(data){
  const rows=Array.isArray(data.rows)?data.rows:[];
  const pts=[...rows.filter(r=>isFreshSharedPoint(r)),...sharedDevicePoints(rows)];
  const focused=pts.find(r=>String(r.sub)===focusSubject);const detail=el('geo-selection');detail.replaceChildren();
  if(focused){detail.textContent='Seçili izinli paylaşım · '+date(focused.loc_at)+' · '+deviceLabel(focused.device)+(Number.isFinite(focused.loc_acc)&&focused.loc_acc>0?' · ± '+Math.round(focused.loc_acc)+' m':'');}else if(focusSubject){detail.textContent='Seçilen paylaşım artık güncel değil veya kaldırıldı. Nokta gösterilmedi.';}else{detail.textContent='Güncel izinli konum noktalarını haritada inceleyebilirsin.';}
  const pEl=el('geo-points');pEl.replaceChildren();
  if(!pts.length)pEl.textContent='Son 15 dakika içinde izinli konum paylaşımı yok. Haritada tahmini nokta gösterilmez.';
  else{
    const table=document.createElement('table'),head=table.createTHead().insertRow();
    for(const h of ['Gmail','Koordinat','Doğruluk','Cihaz','Konum paylaşım zamanı','Harita']){const th=document.createElement('th');th.textContent=h;head.append(th);}
    const body=table.createTBody();
    for(const r of pts){const tr=body.insertRow();
      tr.insertCell().textContent=r.email;
      const coord=tr.insertCell();coord.textContent=r.lat.toFixed(5)+', '+r.lng.toFixed(5);
      tr.insertCell().textContent=Number.isFinite(r.loc_acc)&&r.loc_acc>0?'± '+Math.round(r.loc_acc)+' m':'—';
      tr.insertCell().textContent=deviceLabel(r.device);
      tr.insertCell().textContent=date(r.loc_at);
      tr.insertCell().append(locationButton(r));
    }
    pEl.append(table);
  }
  renderGeoSvg(pts);if(geoScrollPending){geoScrollPending=false;el('geo-panel').scrollIntoView({block:'start',behavior:'smooth'});}
}
async function sendDeviceAction(row,record,action,tag=''){
 const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
 if(session.admin!==true||!session.csrf)throw Error('Yönetici oturumu doğrulanamadı.');
 const res=await fetch('/api/admin/device',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify({sub:row.sub,ref:record.ref,action,tag})});
 const data=await res.json();if(!res.ok)throw Error({REQUESTS_DISABLED:'Bu cihaz bildirim almayı kabul etmedi.',ALREADY_PENDING:'Yanıt bekleniyor.',REQUEST_COOLDOWN:'24 saatlik sınır dolmadı.',LOCATION_ALREADY_SHARED:'Bu cihazın güncel paylaşımı var.'}[data.code]||'Cihaz işlemi tamamlanamadı.');return data;
}
function deviceControls(row,record){
 const item=document.createElement('li');item.className='account-device-item';
 const title=document.createElement('strong');title.textContent=(record.tag?record.tag+' · ':'')+deviceLabel(record.label);
 const time=document.createElement('small');time.textContent='Son giriş: '+date(record.seen);
 const input=document.createElement('input');input.type='text';input.maxLength=60;input.value=record.tag||'';input.placeholder='Cihaz etiketi';input.setAttribute('aria-label','Cihaz etiketi');
 const save=document.createElement('button');save.type='button';save.textContent='Etiketi kaydet';
 const status=document.createElement('small');status.setAttribute('role','status');
 save.onclick=async()=>{save.disabled=true;try{await sendDeviceAction(row,record,'tag',input.value);title.textContent=(input.value.trim()?input.value.trim()+' · ':'')+deviceLabel(record.label);status.textContent='Etiket kaydedildi.';}catch(e){status.textContent=e.message;}finally{save.disabled=false;}};
 item.append(title,time,input,save);
 if(isFreshSharedPoint(record))item.append(locationButton(devicePoint(row,record)));
 else if(!row.owner&&!row.suspended){const request=record.locationRequest;const button=document.createElement('button');button.type='button';button.textContent='Bu cihazdan konum iste';button.disabled=request?.enabled!==true||request.state==='pending'||(Number(request.at)>0&&Date.now()-Number(request.at)<86400000);button.title=request?.enabled!==true?'Bu cihaz konum isteklerine izin vermedi.':'İstekler 24 saatte bir gönderilebilir.';button.onclick=async()=>{button.disabled=true;try{await sendDeviceAction(row,record,'request');status.textContent='İstek kaydedildi; cihazda Hafize açıkken görünür.';}catch(e){status.textContent=e.message;button.disabled=false;}};item.append(button);status.textContent=requestStatusLabels[request?.state]||'İstek izni kapalı';}
 item.append(status);return item;
}
function accountDeviceSummary(row){
  const wrap=document.createElement('div');wrap.className='account-device-summary';
  const data=row.deviceSummary||{};
  const counts=[['phone','Telefon'],['computer','Bilgisayar'],['tablet','Tablet'],['unknown','Bilinmiyor']];
  const total=Number(data.total)||0;
  const title=document.createElement('strong');title.textContent=total?total+' kayıtlı tarayıcı':'Henüz ölçüm yok';wrap.append(title);
  const chips=document.createElement('div');chips.className='device-counts';
  for(const [key,name] of counts){const count=Math.max(0,Number(data[key])||0);const chip=document.createElement('span');chip.className='device-count';chip.textContent=name+': '+count;chips.append(chip);}
  wrap.append(chips);
  if(total&&Array.isArray(data.recent)&&data.recent.length){const details=document.createElement('details');details.className='device-details';details.open=true;const summary=document.createElement('summary');summary.textContent='Cihazlar · etiket ve konum';details.append(summary);const list=document.createElement('ul');for(const record of data.recent){list.append(deviceControls(row,record));}details.append(list);wrap.append(details);}
  else if(row.device){const note=document.createElement('small');note.textContent='Önceki son giriş: '+deviceLabel(row.device)+' · sayıya dahil değil';wrap.append(note);}
  return wrap;
}
function deviceFilterKinds(row){const data=row.deviceSummary||{};const kinds=[['phone','Telefon'],['computer','Bilgisayar'],['tablet','Tablet'],['unknown','Bilinmiyor']].filter(([key])=>Number(data[key])>0).map(([,name])=>name);return kinds.length?kinds.join('|'):deviceLabel(row.device).split(' · ')[0];}
function filterCurrentDevicePage(){const selected=el('device-filter').value;const rows=[...el('rows').querySelectorAll('tr[data-device-kind]')];let visible=0;for(const row of rows){row.hidden=!!selected&&!String(row.dataset.deviceKind||'').split('|').includes(selected);if(!row.hidden)visible++;}el('device-filter-count').textContent=rows.length?'Bu sayfada '+visible+' / '+rows.length+' kayıt':'Bu sayfada kayıt yok';}
function resetFilters(){el('device-filter').value='';el('query').value='';el('days').value='30';el('event').value='';el('http-status').value='';}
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
 const display=(key,item)=>{
  const run=item?.run;
  const states={success:'Başarılı',failure:'Başarısız',cancelled:'İptal',skipped:'Atlandı',timed_out:'Zaman aşımı'};
  el('nightly-'+key).textContent=!item?.available?'Veri alınamadı':!run?'Henüz kayıt yok':run.status!=='completed'?'Devam ediyor / sırada':states[run.conclusion]||'Sonuç belirsiz';
  el('nightly-'+key+'-date').textContent=run?date(run.startedAt)+' · '+String(run.sha).slice(0,12):'';
  const link=el('nightly-'+key+'-link');
  if(run&&Number.isSafeInteger(run.id)&&run.id>0)link.href='https://github.com/umitalgan061-sudo/hafize/actions/runs/'+run.id;
  else link.href='https://github.com/umitalgan061-sudo/hafize/actions/workflows/'+'quality.yml';
 };
 try{
  const r=await fetch('/api/admin/nightly-maintenance',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('nightly');const d=await r.json();if(!current())return;
  el('nightly-next').textContent='Sonraki planlanan denetim: '+date(d.nextRunAt)+' · Kanıt zamanı: '+date(d.observedAt);
  display('audit',d.audit);display('release',d.release);display('postAudit',d.postAudit);
  const pull=d.repair?.pull;
  el('nightly-pr').textContent=!d.repair?.available?'Veri alınamadı':!pull?'Son 50 PR içinde bakım kaydı yok':pull.merged?'PR #'+pull.number+' · Birleştirildi':pull.state==='open'?'PR #'+pull.number+' · Açık':'PR #'+pull.number+' · Kapalı';
  el('nightly-pr-date').textContent=pull?date(pull.updatedAt)+' · '+String(pull.sha).slice(0,12):'';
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
let currentDeviceRegistration:Promise<boolean>|null=null;
function registerCurrentDevice(){
 return currentDeviceRegistration??=(async()=>{
  try{const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
   if(session.admin!==true||!session.csrf)return false;
   const res=await fetch('/api/account/device-register',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:'{}'});
   return res.ok;
  }catch{return false;}
 })();
}
async function load(){
  const ticket=++sequence;
  if(displayExpiry!==null){clearTimeout(displayExpiry);displayExpiry=null;}
  const params=new URLSearchParams({view,offset:String(offset),q:el('query').value,user,days:el('days').value,event:el('event').value,status:el('http-status').value});
  try{
    const registered=await registerCurrentDevice();if(ticket!==sequence)return;
    if(!registered)currentDeviceRegistration=null;
    const response=await fetch('/api/admin/directory?'+params,{cache:'no-store'});
    if(ticket!==sequence)return;
    if(!response.ok){
      el('panel').hidden=true;
      el('login').hidden=response.status!==401;
      if(response.status===401){
        const session=await fetch('/api/auth/session',{cache:'no-store'}).then(r=>r.json());
        if(ticket!==sequence)return;
        el('login').hidden=!session.googleEnabled;
        el('status').textContent=session.googleEnabled?'Hafize ana sayfasından Gmail hesabınla giriş yap.':'Google girişi sunucuda henüz yapılandırılmadı.';
      }else el('status').textContent=response.status===403?'Bu hesabın yönetim yetkisi yok.':'Kayıtlara ulaşılamadı.';
      return;
    }
    const data=await response.json();if(ticket!==sequence)return;
    if(view==='map'||view==='users')scheduleDisplayExpiry(Array.isArray(data.rows)?data.rows:[]);
    el('login').hidden=true;el('panel').hidden=false;void overview(ticket);void analytics(ticket);void health(ticket);void runtimeStats(ticket);void modelStats(ticket);void nightlyStats(ticket);el('last-refresh').textContent='Son yenileme: '+date(Date.now());
    const isMap=view==='map';
    el('geo-panel').hidden=!isMap;el('table-scroll').hidden=isMap;el('filters').hidden=isMap;el('prev').parentElement.hidden=isMap;
    el('users').setAttribute('aria-pressed',String(view==='users'));el('events').setAttribute('aria-pressed',String(view==='events'));el('locations').setAttribute('aria-pressed',String(isMap));
    el('login-events').setAttribute('aria-pressed',String(view==='events'&&el('event').value==='login'));
    if(isMap){el('title').textContent='Paylaşılan konumlar';el('status').textContent='Yalnızca son 15 dakikada açıkça paylaşılmış cihaz konumları gösterilir. Sürekli takip yapılmaz.';renderMap(data);return;}
    const users=view==='users';el('event-filters').hidden=users;
    el('title').textContent=users?'Kullanıcılar':selected||(el('event').value==='login'?'Giriş kayıtları · Türkiye saati':'Etkinlik günlüğü');
    el('status').textContent=users?(registered?'Cihaz konumu yalnızca açıkça paylaşılmışsa gösterilir.':'Bu tarayıcının cihaz kaydı doğrulanamadı; yenilemeyi dene.'):'Son 30 gün içindeki en son 50.000 etkinlik.';
    el('head').replaceChildren();const tr=el('head').insertRow();
    for(const h of users?['Gmail','Rol / durum','Etiketler','IP','Cihazlar · son 30 gün','Konum','Günlük kota','Son etkinlik (TSİ)','İşlemler']:['Gmail','Zaman (TSİ, saniye)','Olay','Cihaz (olay anı)','HTTP','Süre']){
      const th=document.createElement('th');th.textContent=h;tr.append(th);
    }
    el('rows').replaceChildren();if(!data.rows.length){const cell=el('rows').insertRow().insertCell();cell.colSpan=users?9:6;cell.textContent='Bu sayfada eşleşen kayıt bulunamadı.';}
    for(const r of data.rows){const row=el('rows').insertRow();row.dataset.deviceKind=users?deviceFilterKinds(r):deviceLabel(r.device).split(' · ')[0];
      const precise=isFreshSharedPoint(r);
      const cells=users?[r.email,r.owner?'Yönetici':r.suspended?'Askıda':'Etkin',null,r.ip||'—',null,null,r.owner?'Muaf':String(r.dailyUsed??0)+' / '+String(r.dailyLimit??100),date(r.seen)]:[r.email,date(r.time),r.event,deviceLabel(r.device),r.status,r.ms+' ms'];cells.forEach((v,i)=>{const cell=row.insertCell();if(i===2&&users){cell.className='labels-cell';const labels=Array.isArray(r.labels)?r.labels:[];if(!labels.length){cell.textContent='—';return;}for(const label of labels){const badge=document.createElement('span');badge.className='label-badge';badge.textContent=String(label);cell.append(badge);}}else if(i===4&&users){cell.append(accountDeviceSummary(r));}else if(i===5&&users){if(precise){cell.append(document.createTextNode(r.lat.toFixed(5)+', '+r.lng.toFixed(5)+' '));const b=document.createElement('span');b.className='loc-badge';b.textContent='İzinli · son 15 dk';cell.append(b);}else cell.textContent='Konum paylaşılmadı';cell.append(locationButton(r),locationRequestControls(r));}else cell.textContent=String(v);});
      if(users){const button=document.createElement('button');button.textContent='Etkinlik';button.onclick=()=>change('events',r.sub,r.email);const cell=row.insertCell();cell.className='account-actions';cell.append(button);const labelButton=document.createElement('button');labelButton.type='button';labelButton.textContent='Etiketle';labelButton.onclick=()=>showLabels(r);cell.append(labelButton);if(!r.owner){const quotaButton=document.createElement('button');quotaButton.type='button';quotaButton.textContent='Kota';quotaButton.onclick=()=>showQuota(r);cell.append(quotaButton);const deleteButton=document.createElement('button');deleteButton.type='button';deleteButton.className='danger';deleteButton.textContent='Kaydı sil';deleteButton.onclick=()=>showDelete(r);cell.append(deleteButton);for(const action of [r.suspended?'restore':'suspend','revoke']){const control=document.createElement('button');control.type='button';control.textContent=controlNames[action];control.onclick=()=>showControl(r,action);cell.append(control);}}}
    }
    filterCurrentDevicePage();
    nextOffset=Object.hasOwn(data,'nextOffset')?data.nextOffset:(offset+50<data.total?offset+50:null);
    el('page').textContent=data.storage==='redis'?('Sayfa '+(pages.length+1)+' · '+data.rows.length+' sonuç · '+data.total+' toplam kayıt'):data.total?(offset+1)+'–'+(offset+data.rows.length)+' / '+data.total:'Kayıt bulunamadı';
    el('prev').disabled=offset===0;el('next').disabled=nextOffset===null;
  }catch{if(ticket===sequence){el('panel').hidden=true;el('status').textContent='Kayıtlar yüklenemedi. Sayfayı yenileyerek tekrar deneyebilirsin.';}}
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
    if(!(await registerCurrentDevice()))throw Error('Bu tarayıcının cihaz kaydı doğrulanamadı.');
    const response=await fetch('/api/account/device',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf},body:JSON.stringify(clear?{action:'clear'}:{action:'share',...body})});
    if(!response.ok)throw Error('Konum işlemi tamamlanamadı (HTTP '+response.status+').');
    status.textContent=clear?'Kendi konum paylaşımın kaldırıldı.':'Kendi konumun tek seferlik paylaşıldı.';
    setOwnStreetPoint(clear?null:{lat:body.lat,lng:body.lng,at:Date.now()});
    if(!clear){centerGeo(body.lng,body.lat,1);focusSubject='';}
    if(view==='map')await load();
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
el('signout').onclick=()=>{setOwnStreetPoint(null);void signout();};
el('reset').onclick=()=>{resetFilters();pages=[];offset=0;load();};
let timer=null;el('auto-refresh').onchange=()=>{if(timer!==null){clearInterval(timer);timer=null;}if(el('auto-refresh').checked)timer=setInterval(()=>{if(!document.hidden&&!el('panel').hidden&&offset===0&&!el('control-dialog').open&&!el('labels-dialog').open&&!el('quota-dialog').open&&!el('delete-dialog').open&&!el('filters').contains(document.activeElement))load();},60000);};
el('users').onclick=()=>change('users');el('events').onclick=()=>change('events');el('login-events').onclick=()=>{view='events';user='';selected='';offset=0;pages=[];resetFilters();el('event').value='login';load();};el('locations').onclick=()=>{focusSubject='';geoFocusPending=false;change('map');};
el('device-filter').onchange=filterCurrentDevicePage;
el('filters').onsubmit=e=>{e.preventDefault();pages=[];offset=0;load();};el('refresh').onclick=load;
el('prev').onclick=()=>{offset=pages.pop()??0;load();};el('next').onclick=()=>{if(nextOffset===null)return;pages.push(offset);offset=nextOffset;load();};
load();
