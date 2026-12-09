export const REMOTE_TARGET_HOST='kentrehberi.ankara.bel.tr';
export function remoteBrowserTarget(url:string):boolean{try{const u=new URL(url);return u.protocol==='https:'&&u.hostname===REMOTE_TARGET_HOST&&!u.port&&!u.username&&!u.password;}catch{return false;}}
export type RemoteAction={kind:'click';x:number;y:number}|{kind:'wheel';x:number;y:number;delta:number}|{kind:'drag';x:number;y:number;toX:number;toY:number}|{kind:'text';text:string}|{kind:'key';key:string};
type Frame={id:string;url:string;width:number;height:number;seq:number;image:string;mode:'remote-interactive'};
export type RemoteRequest=(body:Record<string,unknown>,signal:AbortSignal)=>Promise<unknown>;
export function imagePoint(rect:Pick<DOMRect,'left'|'top'|'width'|'height'>,x:number,y:number,width=1100,height=800){
 if(!Number.isFinite(x)||!Number.isFinite(y)||rect.width<=0||rect.height<=0||x<rect.left||y<rect.top||x>=rect.left+rect.width||y>=rect.top+rect.height)return null;
 return {x:Math.min(width-1,Math.floor((x-rect.left)*width/rect.width)),y:Math.min(height-1,Math.floor((y-rect.top)*height/rect.height))};
}
export function validRemoteFrame(value:unknown):value is Frame{
 if(!value||typeof value!=='object')return false;
 const f=value as Frame;
 return f.mode==='remote-interactive'&&typeof f.id==='string'&&/^[a-f0-9-]{36}$/.test(f.id)&&typeof f.url==='string'&&remoteBrowserTarget(f.url)&&f.width===1100&&f.height===800&&Number.isSafeInteger(f.seq)&&f.seq>0&&typeof f.image==='string'&&f.image.length<=2000000&&/^\/9j\/[A-Za-z0-9+/=]+$/.test(f.image);
}
export const remoteErrorCode=(error:unknown)=>String((error as {code?:unknown})?.code||'');
export function remoteOpenRetryDelay(code:string,attempt:number):number|null{
 if(attempt>=4)return null;
 return ['BROWSER_BUSY','BROWSER_STARTING','BROWSER_RECOVERING','BROWSER_WORKER_UNREACHABLE','BROWSER_OPERATION_TIMEOUT','BROWSER_COMMAND_TIMEOUT','NETWORK_ERROR','TIMEOUT'].includes(code)?[1500,3000,5000,8000][attempt]??null:null;
}
const message=(error:unknown)=>{
 const code=remoteErrorCode(error);
 if(code==='BROWSER_OCCUPIED')return 'Tarayıcı başka bir kullanıcının oturumunda. Oturum güvenliği nedeniyle bu oturuma erişilemez. Bir süre sonra Tekrar aç ile dene.';
 if(code==='BROWSER_BUSY'||code==='BROWSER_STARTING')return 'Tarayıcı önceki işlemini tamamlıyor. Tekrar aç ile kendi oturumunu kurtarabilirsin.';
 if(code==='BROWSER_MEMORY_PRESSURE')return 'Ücretsiz bulut tarayıcısının belleği yetersiz. Oturum kapatıldı. Yerel motoru bağla veya Harici aç seçeneğini kullan.';
 if(code==='BROWSER_RECOVERING'||code==='BROWSER_OPERATION_TIMEOUT'||code==='BROWSER_COMMAND_TIMEOUT')return 'Chromium zaman aşımından kurtarılıyor. Tekrar aç ile yeniden bağlanabilirsin.';
 if(code==='BROWSER_WORKER_NOT_CONFIGURED'||code==='BROWSER_WORKER_UNREACHABLE')return 'Bağımsız tarayıcı servisi henüz erişilebilir değil. Sunucu önizlemesi veya Harici aç seçeneklerini kullan.';
 if(code==='BROWSER_SESSION_EXPIRED')return 'Tarayıcı oturumu sona erdi. Tekrar aç düğmesini kullan.';
 if(code==='BROWSER_NETWORK_BLOCKED')return 'Ağ güvenlik kuralı hedefi engelledi. Kurum BT onaylı yerel motor yapılandırmasını kontrol et.';
 if(code==='BROWSER_NETWORK_TUNNEL_FAILED')return 'Hedefe güvenli ağ bağlantısı kurulamadı.';
 if(code==='BROWSER_NETWORK_CERTIFICATE')return 'Hedefin TLS sertifikası doğrulanamadı.';
 if(code==='BROWSER_NETWORK_DNS')return 'Hedefin DNS adresi çözümlenemedi.';
 if(code==='BROWSER_NAVIGATION_FAILED')return 'Sayfa yüklenemedi. Yerel motor kayıtlarını kontrol et.';
 if(code==='BROWSER_TARGET_CHANGED')return 'Sayfa izinli adres dışına yönlendi; güvenlik nedeniyle oturum kapatıldı.';
 return 'Canlı tarayıcı görüntüsü alınamadı. Tekrar aç veya alternatif görüntüleme seçeneklerini dene.';
};
const canFallBack=(code:string)=>['BROWSER_WORKER_NOT_CONFIGURED','BROWSER_WORKER_UNREACHABLE','BROWSER_NAVIGATION_FAILED','NETWORK_ERROR','TIMEOUT'].includes(code);
const transientFrame=(code:string)=>['BROWSER_BUSY','BROWSER_STARTING','BROWSER_WORKER_UNREACHABLE','NETWORK_ERROR','TIMEOUT'].includes(code);
export function createRemoteViewport({doc,url,request,status,onUnavailable,engine='cloud'}:{doc:Document;url:string;request:RemoteRequest;status:(text:string)=>void;onUnavailable?:(code:string)=>void;engine?:'cloud'|'local'}){
 const root=doc.createElement('div');root.className='hz-remote-viewport';
 const bar=doc.createElement('div');bar.className='hz-remote-controls';
 const title=doc.createElement('span');title.textContent=engine==='local'?'Yerel':'Bulut';
 const reopen=doc.createElement('button');reopen.type='button';reopen.textContent='Tekrar aç';
 const refresh=doc.createElement('button');refresh.type='button';refresh.textContent='Görüntüyü yenile';
 const stop=doc.createElement('button');stop.type='button';stop.textContent='Oturumu kapat';
 const keyboard=doc.createElement('button');keyboard.type='button';keyboard.textContent='⌨';keyboard.title='Metin ve klavye';keyboard.setAttribute('aria-label','Metin ve klavye');keyboard.hidden=true;
 const textForm=doc.createElement('form');textForm.className='hz-browser-pairing';textForm.hidden=true;
 const hint=doc.createElement('p');hint.className='hz-browser-note';hint.textContent='Sayfadaki metin alanını seç. Parola, doğrulama kodu ve ödeme bilgileri için tam tarayıcı kullan.';
 const textRow=doc.createElement('div');textRow.className='hz-browser-pair-controls';
 const textInput=doc.createElement('input');textInput.type='text';textInput.autocomplete='off';textInput.spellcheck=false;textInput.maxLength=512;textInput.placeholder='Metin yaz';textInput.setAttribute('aria-label','Sayfaya yazılacak metin');
 const sendText=doc.createElement('button');sendText.type='submit';sendText.textContent='Yaz';textRow.append(textInput,sendText);
 const keyRow=doc.createElement('div');keyRow.className='hz-remote-controls';
 const keys=['Tab','Enter','Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'];const keyButtons=keys.map(key=>{const b=doc.createElement('button');b.type='button';b.textContent=({'ArrowLeft':'←','ArrowRight':'→','ArrowUp':'↑','ArrowDown':'↓'} as Record<string,string>)[key]||key;b.addEventListener('click',()=>action({kind:'key',key}));keyRow.append(b);return b;});
 textForm.append(hint,textRow,keyRow);
 keyboard.addEventListener('click',()=>{textForm.hidden=!textForm.hidden;if(textForm.hidden)textInput.value='';else textInput.focus();});
 textForm.addEventListener('submit',event=>{event.preventDefault();if(!id||busy||disposed||!textInput.value)return;const value=textInput.value;textInput.value='';action({kind:'text',text:value});});
 const img=doc.createElement('img');img.className='hz-remote-frame';img.alt='Uzak Chromium tarayıcısının güncel ekranı';img.draggable=false;img.hidden=true;
 reopen.setAttribute('aria-label','Tekrar aç');refresh.setAttribute('aria-label','Görüntüyü yenile');stop.setAttribute('aria-label','Oturumu kapat');reopen.title='Tekrar aç';refresh.title='Görüntüyü yenile';stop.title='Oturumu kapat';refresh.textContent='↻';stop.textContent='×';bar.append(title,reopen,refresh,stop,keyboard);root.append(bar,textForm,img);
 let id='',seq=0,busy=false,disposed=false,generation=0,visible=true,missedFrames=0,controller:AbortController|undefined,timer:number|undefined,retryTimer:number|undefined,point:{x:number;y:number;pointerId:number}|undefined;
 const buttons=()=>{reopen.disabled=busy||disposed;refresh.disabled=busy||!id||disposed;stop.disabled=disposed||(!busy&&!id&&retryTimer===undefined);img.classList.toggle('hz-remote-busy',busy);bar.hidden=Boolean(id)&&!img.hidden&&engine!=='local';keyboard.hidden=engine!=='local'||!id;keyboard.disabled=busy||disposed;sendText.disabled=busy||!id;for(const b of keyButtons)b.disabled=busy||!id;if(!id){textForm.hidden=true;textInput.value='';}reopen.hidden=Boolean(id)||busy;refresh.hidden=!id;stop.hidden=!busy&&!id&&retryTimer===undefined;};
 function stopTimer(){if(timer!==undefined){window.clearTimeout(timer);timer=undefined;}}
 function cancelRetry(){if(retryTimer!==undefined){window.clearTimeout(retryTimer);retryTimer=undefined;}}
 function schedule(){stopTimer();if(!disposed&&visible&&id&&!doc.hidden&&retryTimer===undefined)timer=window.setTimeout(()=>void run({op:'frame',id}),3500*(missedFrames+1));}
 function closeId(value:string){if(value)void request({op:'close',id:value},AbortSignal.timeout(8000)).catch(()=>{});}
 async function run(body:Record<string,unknown>,retry=0){
  if(disposed||busy)return;
  cancelRetry();busy=true;stopTimer();buttons();
  const attempt=++generation;const abort=new AbortController();controller=abort;
  if(body.op==='open')status(retry?'Yeniden bağlanıyor…':'Yükleniyor…');
  try{
   const result=await request(body,abort.signal);
   if(disposed||attempt!==generation||abort.signal.aborted){if(body.op==='open'&&validRemoteFrame(result))closeId(result.id);return;}
   if(!validRemoteFrame(result)||body.op!=='open'&&(result.id!==id||result.seq<=seq))throw Error('BROWSER_FRAME_INVALID');
   id=result.id;seq=result.seq;missedFrames=0;img.src='data:image/jpeg;base64,'+result.image;img.hidden=false;
   status('');
  }catch(error){if(!disposed&&!abort.signal.aborted){
   const code=remoteErrorCode(error);
   const delay=body.op==='open'?remoteOpenRetryDelay(code,retry):null;
   if(delay!==null&&visible){status('Chromium önceki işlemini tamamlıyor veya yeniden başlatılıyor. Otomatik yeniden bağlanma '+(retry+1)+'/4…');retryTimer=window.setTimeout(()=>{retryTimer=undefined;void run({...body,fresh:false},retry+1);},delay);}
   else if(id&&code==='BROWSER_TEXT_FIELD_REQUIRED'){status('Önce sayfada normal bir metin alanı seç. Hassas alanlar için tam tarayıcı kullan.');}
   else if(id&&transientFrame(code)&&missedFrames<2){missedFrames++;status(body.op==='input'?'Harita hareketinin sonucu henüz doğrulanmadı. Son görüntü korunuyor; hareket otomatik tekrarlanmaz.':'Bağlantı kısa süreli kesildi. Son görüntü korunuyor.');}
   else{const old=id;id='';seq=0;img.hidden=true;img.removeAttribute('src');closeId(old);const detail=engine==='local'&&code==='LOCAL_BROWSER_UNREACHABLE'?'Yerel yardımcı uygulamaya ulaşılamadı. Açık olduğundan ve yerel ağ erişimi izninin verildiğinden emin ol; yeniden eşleştir.':engine==='local'&&code==='LOCAL_PAIRING_REQUIRED'?'Yerel eşleştirme sona erdi. Yeni kodla yeniden bağlan.':engine==='local'&&code==='BROWSER_MEMORY_PRESSURE'?'Bilgisayarda yeterli boş bellek yok. Yerel tarayıcı güvenli şekilde kapatıldı.':message(error);status(detail);if(body.op==='open'&&(canFallBack(code)||code==='BROWSER_MEMORY_PRESSURE'))onUnavailable?.(code);}
  }}
  finally{if(controller===abort){controller=undefined;busy=false;buttons();schedule();}}
 }
 function start(fresh=false){if(disposed||busy)return;cancelRetry();id='';seq=0;missedFrames=0;img.hidden=true;img.removeAttribute('src');void run({op:'open',url,...(fresh?{fresh:true}:{})});}
 function stopSession(){generation++;cancelRetry();stopTimer();const old=id;id='';seq=0;controller?.abort();controller=undefined;busy=false;img.hidden=true;img.removeAttribute('src');closeId(old);status('Tarayıcı oturumu kapatıldı. Tekrar aç ile yeni oturum başlatabilirsin.');buttons();}
 function action(a:RemoteAction){if(!id||busy||disposed||((a.kind==='text'||a.kind==='key')&&engine!=='local'))return;void run({op:'input',id,action:a});}
 img.addEventListener('error',()=>{if(!disposed){const old=id;id='';seq=0;stopTimer();img.hidden=true;closeId(old);status('Canlı tarayıcı ekranı çözülemedi. Tekrar aç.');buttons();}});
 img.addEventListener('pointerdown',event=>{if(!id||busy||event.button!==0)return;const p=imagePoint(img.getBoundingClientRect(),event.clientX,event.clientY);if(p){point={...p,pointerId:event.pointerId};img.setPointerCapture(event.pointerId);event.preventDefault();}});
 img.addEventListener('pointerup',event=>{const first=point;point=undefined;if(!first||first.pointerId!==event.pointerId)return;const end=imagePoint(img.getBoundingClientRect(),event.clientX,event.clientY);if(!end)return;const drag=Math.hypot(end.x-first.x,end.y-first.y)>6;action(drag?{kind:'drag',x:first.x,y:first.y,toX:end.x,toY:end.y}:{kind:'click',x:first.x,y:first.y});event.preventDefault();});
 img.addEventListener('pointercancel',()=>{point=undefined;});
 img.addEventListener('wheel',event=>{if(!id)return;event.preventDefault();const p=imagePoint(img.getBoundingClientRect(),event.clientX,event.clientY);const delta=Math.max(-1200,Math.min(1200,event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?800:1)));if(p&&delta)action({kind:'wheel',...p,delta});},{passive:false});
 reopen.addEventListener('click',()=>start(true));refresh.addEventListener('click',()=>{if(id)void run({op:'frame',id,active:true});});stop.addEventListener('click',stopSession);
 const visibility=()=>{if(doc.hidden){stopTimer();cancelRetry();buttons();}else schedule();};
 doc.addEventListener('visibilitychange',visibility);buttons();
 return {root,start,setVisible(value:boolean){visible=value;root.hidden=!value;if(value)schedule();else{stopTimer();cancelRetry();buttons();}},dispose(){if(disposed)return;disposed=true;generation++;stopTimer();cancelRetry();doc.removeEventListener('visibilitychange',visibility);controller?.abort();closeId(id);id='';img.removeAttribute('src');root.remove();}};
}
