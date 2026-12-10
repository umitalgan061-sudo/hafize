// Shared owner-only UI on the main app and management centre. No background
// Location updates require explicit local persistent opt-in and a granted browser permission.
type DeviceRequest={enabled:boolean;state:string;at:number};
type DeviceState={ref:string;request:DeviceRequest;persistent:boolean;consent:string};
let state:DeviceState|null=null,csrf='',busy=false,initialized=false,refreshing:Promise<DeviceState|null>|null=null;
let persistentShare:HTMLButtonElement,sharingIndicator:HTMLParagraphElement;
let autoInFlight=false,lastAutoAttempt=0;
let dialog:HTMLDialogElement,entry:HTMLButtonElement,banner:HTMLButtonElement,status:HTMLElement,opt:HTMLInputElement,share:HTMLButtonElement,clear:HTMLButtonElement,decline:HTMLButtonElement;
const errorText=(e:any)=>e?.code===1?'Konum izni verilmedi. Koordinat gönderilmedi.':e?.code===2?'Cihaz konum sağlayamadı.':e?.code===3?'Konum isteği zaman aşımına uğradı.':e instanceof Error?e.message:'İşlem tamamlanamadı.';
export function currentOwnerDeviceRef(){return state?.ref||'';}
async function request(path:string,body?:Record<string,unknown>){
 const response=await fetch(path,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Hafize-CSRF':csrf},body:JSON.stringify(body)}:{})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw Object.assign(Error(({REQUEST_NOT_PENDING:'İstek artık geçerli değil; konum gönderilmedi.',NOT_FOUND:'Cihaz kaydı bulunamadı.',REQUESTS_DISABLED:'Konum isteği bildirimi kapalı.'} as Record<string,string>)[result.code]||'İşlem tamamlanamadı (HTTP '+response.status+').'),{httpStatus:response.status});
 return result;
}
function paint(){
 if(!initialized)return;
 entry.hidden=!state;const settingsRow=document.getElementById('ownerDeviceSettingsRow');if(settingsRow)settingsRow.hidden=!state;banner.hidden=!state||state.request.state!=='pending';
 opt.checked=state?.request.enabled===true;opt.disabled=busy||!state;
 share.disabled=clear.disabled=persistentShare.disabled=busy||!state;
 sharingIndicator.hidden=!state?.persistent;entry.textContent=state?.persistent?'Konum açık':'Konum kapalı';entry.title=state?.persistent?'Konum paylaşımı açık · Yönet':'Konum paylaşımı kapalı · Etkinleştir';entry.setAttribute('aria-label',entry.title);entry.dataset.sharing=state?.persistent?'on':'off';decline.hidden=state?.request.state!=='pending';decline.disabled=busy||!state;
 if(!state&&dialog.open)dialog.close();
}
function adopt(result:any){
 if(typeof result?.ref!=='string'||! /^[a-f0-9]{64}$/.test(result.ref)||!result.request)throw Error('Cihaz kaydı doğrulanamadı.');
 state={ref:result.ref,request:result.request,persistent:result.persistent===true,consent:typeof result.consent==='string'?result.consent:''};paint();return state;
}
export function refreshOwnerDevice():Promise<DeviceState|null>{
 if(busy)return Promise.resolve(state);
 if(refreshing)return refreshing;
 refreshing=(async()=>{
  try{
   const session=await request('/api/auth/session');
   if(session.admin!==true||!session.csrf){state=null;csrf='';paint();return null;}
   csrf=session.csrf;
   // Register only the current first-party installation. Never enable requests
   // on another device or collect its location through this path.
   let result;
   try{result=await request('/api/account/device');}
   catch(e){if(![400,404].includes(Number((e as {httpStatus?:number}).httpStatus)))throw e;await request('/api/account/device-register',{});result=await request('/api/account/device');}
   return adopt(result);
  }catch{state=null;csrf='';paint();return null;}
 })().finally(()=>{refreshing=null;});
 return refreshing;
}
async function act(action:string){
 if(busy||!state)return;
 if(refreshing)await refreshing;
 if(busy||!state)return;
 busy=true;paint();const original=state;
 try{
  let body:Record<string,unknown>={action};
  if(action==='share'||action==='share_persistent'){
   if(!window.isSecureContext||!navigator.geolocation)throw Error('Bu cihazda güvenli konum paylaşımı desteklenmiyor.');
   status.textContent='Bu cihazın konum izni bekleniyor…';
   const p=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
   body={action,lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy,...(original.request.state==='pending'?{at:original.request.at}:{})};
  }else if(action==='decline')body.at=original.request.at;
  const result=await request('/api/account/device',body);
  adopt(result);
  status.textContent=action==='share_persistent'||action==='share'&&state?.persistent?'Kalıcı paylaşım açık. Son konum saklanır; uygulama açıkken izin varsa güncellenir.':action==='share'?'Bu cihazın konumu 15 dakika için paylaşıldı.':action==='clear'?'Bu cihazın konumu kaldırıldı.':action==='decline'?'İstek reddedildi.':action==='enable'?'Bu cihaz konum isteği bildirimlerini alabilir.':'Bu cihazın istek bildirimleri kapalı.';
  window.dispatchEvent(new Event('hafize:owner-device-changed'));
 }catch(e){status.textContent=errorText(e);}
 finally{busy=false;paint();}
}
// Only visible, authenticated owner installations that explicitly opted in.
async function autoRefreshPosition(){
 const original=state;
 if(!original?.persistent||!original.consent||busy||autoInFlight||document.hidden||!window.isSecureContext||!navigator.geolocation||!navigator.permissions||Date.now()-lastAutoAttempt<60000)return;
 autoInFlight=true;lastAutoAttempt=Date.now();
 const eligible=()=>!busy&&!document.hidden&&state?.persistent===true&&state.ref===original.ref&&state.consent===original.consent;
 try{
  const permission=await navigator.permissions.query({name:'geolocation'});
  if(permission.state!=='granted'||!eligible())return;
  const p=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
  if(!eligible())return;
  const result=await request('/api/account/device',{action:'refresh_persistent',consent:original.consent,lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy});
  if(eligible())adopt(result);
 }catch{/* Last known point is retained and visibly dated; no permission prompt or silent fallback. */}
 finally{autoInFlight=false;}
}
export async function openOwnerDevicePanel(){
 if(!initialized)return;
 await refreshOwnerDevice();
 if(!state){window.dispatchEvent(new Event('hafize:owner-device-unavailable'));return;}
 status.textContent=state.request.state==='pending'?'Bu cihaz için konum paylaşım isteği var. İstersen paylaşabilir veya reddedebilirsin.':'Yalnız bu cihazı yönetiyorsun.';
 if(!dialog.open)dialog.showModal();
}
function button(label:string,fn:()=>void){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b;}
export function startOwnerDevicePanel(){
 if(initialized)return;
 initialized=true;
 dialog=document.createElement('dialog');dialog.className='owner-device-dialog';
 const h=document.createElement('h2');h.textContent='Bu cihazın konumu';
 const p=document.createElement('p');p.textContent='Tek seferlik paylaşım 15 dakika sürer. Kalıcı paylaşımı seçersen son konumun cihaz kaydı saklandığı sürece görünür (en fazla 30 günlük son konum; 30 gün etkin olmayan cihaz kaydı kaldırılır). Hafize görünürken ve tarayıcı iznin açıkken yaklaşık dakikada bir güncellenir. Kapalıyken canlı takip yapılmaz. İstediğin zaman paylaşımı kaldırabilirsin.';
 const label=document.createElement('label');opt=document.createElement('input');opt.type='checkbox';label.append(opt,' Bu cihazda konum isteği bildirimlerini etkinleştir');opt.onchange=()=>void act(opt.checked?'enable':'disable');
 status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 share=button('15 dakika paylaş',()=>void act('share'));persistentShare=button('Kalıcı konum paylaşımını etkinleştir',()=>void act('share_persistent'));sharingIndicator=document.createElement('p');sharingIndicator.setAttribute('role','status');sharingIndicator.textContent='Kalıcı paylaşım açık · Son konum saklanıyor. Uygulama kapalıyken konum yenilenmez.';clear=button('Paylaşımı kaldır',()=>void act('clear'));decline=button('İsteği reddet',()=>void act('decline'));
 const actions=document.createElement('div');actions.className='owner-device-actions';actions.append(persistentShare,share,clear,decline,button('Kapat',()=>dialog.close()));
 dialog.append(h,p,label,sharingIndicator,status,actions);document.body.append(dialog);
 entry=button('Konum paylaşımını yönet',()=>void openOwnerDevicePanel());entry.className='owner-device-entry';
 const mountEntry=()=>{const mount=document.getElementById('ownerDeviceSettings');if(mount&&entry.parentElement!==mount)mount.append(entry);paint();};
 window.addEventListener('hafize:settings-admin-ready',mountEntry);
 mountEntry();
 banner=button('Bu cihaz için konum paylaşımı isteği var · İncele',()=>void openOwnerDevicePanel());banner.className='owner-device-banner';document.body.append(banner);
 paint();void refreshOwnerDevice().then(()=>autoRefreshPosition());
 const visibleRefresh=()=>{if(!document.hidden)void refreshOwnerDevice().then(()=>autoRefreshPosition());};
 window.addEventListener('pageshow',visibleRefresh);document.addEventListener('visibilitychange',visibleRefresh);
 window.setInterval(visibleRefresh,30000);
}
