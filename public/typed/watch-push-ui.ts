// Explicit user-initiated enrollment; no automatic subscription or permission prompt.
type Api=(path:string,init?:RequestInit)=>Promise<Response>;
const PATH='/api/task-results/push';
export function mountWatchPush(host:HTMLElement,doc:Document,root:typeof globalThis,api:Api){
  const sw=root.navigator?.serviceWorker;
  if(typeof root.Notification!=='function'||!sw||typeof sw.getRegistration!=='function'||!('PushManager' in root))return;
  const panel=doc.createElement('div'),status=doc.createElement('p'),enable=doc.createElement('button'),disable=doc.createElement('button');
  panel.className='settings-actions';status.setAttribute('role','status');status.textContent='Kapalı uygulama bildirimi (deneysel, yalnız koşullu takipler).';
  enable.type=disable.type='button';enable.textContent='Bu cihazda arka plan bildirimlerini aç';disable.textContent='Bu cihazda arka plan bildirimlerini kapat';
  const post=async(action:string,endpoint:string)=>{const response=await api(PATH+'/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint})});if(!response.ok)throw Error('PUSH_SAVE_FAILED');return response.json();};
  const busy=(value:boolean)=>{enable.disabled=disable.disabled=value;};
  enable.addEventListener('click',async()=>{
    busy(true);status.textContent='Bildirim kaydı kontrol ediliyor…';
    let created:PushSubscription|null=null;
    try{
      // Permission must be requested directly in the user gesture, before network awaits.
      const permission=root.Notification.permission==='granted'?'granted':await root.Notification.requestPermission();
      if(permission!=='granted')throw Error('PUSH_PERMISSION');
      const response=await api(PATH,{cache:'no-store'});if(!response.ok)throw Error('PUSH_DISABLED');
      const config=await response.json();
      if(typeof config.publicKey!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(config.publicKey))throw Error('PUSH_KEY');
      const bytes=Uint8Array.from(root.atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      if(bytes.length!==65||bytes[0]!==4)throw Error('PUSH_KEY');
      const registration=await sw.getRegistration();if(!registration?.active||!registration.pushManager)throw Error('PUSH_WORKER');
      let sub=await registration.pushManager.getSubscription();
      if(!sub){sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});created=sub;}
      const existing=sub.options.applicationServerKey;if(!existing||new Uint8Array(existing).some((v,i)=>v!==bytes[i])||existing.byteLength!==bytes.length)throw Error('PUSH_KEY_CHANGED');
      const stored=await post('enroll',sub.endpoint);if(stored.active!==true)throw Error('PUSH_SAVE_FAILED');
      status.textContent='Bu cihazın 30 günlük koşullu takip bildirim kaydı onaylandı. Teslimat tarayıcı ve sunucu erişimine bağlıdır.';
    }catch(error){if(created)await created.unsubscribe().catch(()=>false);const code=error instanceof Error?error.message:'';status.textContent=code==='PUSH_DISABLED'?'Kapalı uygulama bildirim servisi henüz etkin değil.':code==='PUSH_PERMISSION'?'Bildirim izni verilmedi.':code==='PUSH_KEY_CHANGED'?'Eski bildirim kaydı var. Önce bu cihazda kapatıp yeniden aç.':'Bildirim kaydı doğrulanamadı. PWA kurulumu ve bağlantıyı kontrol et.';}
    finally{busy(false);}
  });
  disable.addEventListener('click',async()=>{
    busy(true);try{
      const registration=await sw.getRegistration(),sub=await registration?.pushManager.getSubscription();
      if(!sub){status.textContent='Bu tarayıcıda etkin bildirim aboneliği yok.';return;}
      let revoked=false;try{revoked=(await post('revoke',sub.endpoint)).active===false;}catch{}
      const removed=await sub.unsubscribe();status.textContent=removed||revoked?'Bu cihazın arka plan bildirimleri kapatıldı.':'Kapatma doğrulanamadı; tekrar dene.';
    }catch{status.textContent='Bildirim aboneliği kapatılamadı.';}finally{busy(false);}
  });
  panel.append(status,enable,disable);host.append(panel);
}
