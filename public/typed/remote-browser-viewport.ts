export const REMOTE_TARGET_HOST='kentrehberi.ankara.bel.tr';
export function remoteBrowserTarget(url:string):boolean{try{const u=new URL(url);return u.protocol==='https:'&&u.hostname===REMOTE_TARGET_HOST&&!u.port&&!u.username&&!u.password;}catch{return false;}}
export type RemoteAction={kind:'click';x:number;y:number}|{kind:'wheel';x:number;y:number;delta:number}|{kind:'drag';x:number;y:number;toX:number;toY:number};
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
const errorCode=(error:unknown)=>String((error as {code?:unknown})?.code||'');
const transientFailure=(code:string)=>['BROWSER_BUSY','BROWSER_WORKER_UNREACHABLE','NETWORK_ERROR','TIMEOUT'].includes(code);
const canFallBack=(code:string)=>['BROWSER_WORKER_NOT_CONFIGURED','BROWSER_WORKER_UNREACHABLE','BROWSER_NAVIGATION_FAILED','NETWORK_ERROR','TIMEOUT'].includes(code);
const message=(error:unknown)=>{
 const code=errorCode(error);
 if(code==='BROWSER_BUSY')return 'Bulut tarayıcısı meşgul. Tekrar aç düğmesiyle yeniden dene.';
 if(code==='BROWSER_WORKER_NOT_CONFIGURED'||code==='BROWSER_WORKER_UNREACHABLE')return 'Bağımsız tarayıcı servisi henüz erişilebilir değil. Sunucu önizlemesi veya Harici aç seçeneklerini kullan.';
 if(code==='BROWSER_SESSION_EXPIRED')return 'Tarayıcı oturumu sona erdi. Tekrar aç düğmesini kullan.';
 if(code==='BROWSER_TARGET_CHANGED')return 'Sayfa izinli adres dışına yönlendi; güvenlik nedeniyle oturum kapatıldı.';
 return 'Canlı tarayıcı görüntüsü alınamadı. Tekrar aç veya alternatif görüntüleme seçeneklerini dene.';
};
export function createRemoteViewport({doc,url,request,status,onUnavailable}:{
 doc:Document;url:string;request:RemoteRequest;status:(text:string)=>void;onUnavailable?:(code:string)=>void
}){
 const root=doc.createElement('div');root.className='hz-remote-viewport';
 const bar=doc.createElement('div');bar.className='hz-remote-controls';
 const title=doc.createElement('span');title.textContent='Bağımsız Chromium · Kent Rehberi';
 const reopen=doc.createElement('button');reopen.type='button';reopen.textContent='Tekrar aç';
 const refresh=doc.createElement('button');refresh.type='button';refresh.textContent='Görüntüyü yenile';
 const info=doc.createElement('p');info.className='hz-browser-note';info.textContent='Harita üzerinde tıkla, sürükle veya fare tekerleğini kullan. Bu geçici oturumda metin girişi ve indirme desteklenmez.';
 const img=doc.createElement('img');img.className='hz-remote-frame';img.alt='Uzak Chromium tarayıcısının güncel ekranı';img.draggable=false;img.hidden=true;
 bar.append(title,reopen,refresh);root.append(bar,info,img);
 let id='',seq=0,busy=false,disposed=false,generation=0,visible=true,missedFrames=0,controller:AbortController|undefined,timer:number|undefined,point:{x:number;y:number;pointerId:number}|undefined;
 const buttons=()=>{reopen.disabled=busy||Boolean(id)||disposed;refresh.disabled=busy||!id||disposed;img.classList.toggle('hz-remote-busy',busy);};
 function stopTimer(){if(timer!==undefined){window.clearTimeout(timer);timer=undefined;}}
 function schedule(){stopTimer();if(!disposed&&visible&&id&&!doc.hidden)timer=window.setTimeout(()=>void run({op:'frame',id}),2500*(missedFrames+1));}
 function closeId(value:string){if(value)void request({op:'close',id:value},AbortSignal.timeout(8000)).catch(()=>{});}
 async function run(body:Record<string,unknown>){
  if(disposed||busy)return;
  busy=true;stopTimer();buttons();
  const attempt=++generation;const abort=new AbortController();controller=abort;
  if(body.op==='open')status('Gerçek Chromium tarayıcısı Kent Rehberi’ni açıyor…');
  try{
   const result=await request(body,abort.signal);
   if(disposed||attempt!==generation||abort.signal.aborted){if(body.op==='open'&&validRemoteFrame(result))closeId(result.id);return;}
   if(!validRemoteFrame(result)||body.op!=='open'&&(result.id!==id||result.seq<=seq))throw Error('BROWSER_FRAME_INVALID');
   id=result.id;seq=result.seq;missedFrames=0;img.src='data:image/jpeg;base64,'+result.image;img.hidden=false;
   status('Bağımsız Chromium ekranı alındı. Harita üzerinde tıklayabilir, sürükleyebilir ve yakınlaştırabilirsin.');
  }catch(error){
   if(!disposed&&!abort.signal.aborted){
    const code=errorCode(error);
    if(id&&transientFailure(code)&&missedFrames<2){
     missedFrames++;
     status(body.op==='input'?'Harita hareketinin sonucu henüz doğrulanmadı. Son görüntü korunuyor.':'Bağlantı kısa süreli kesildi. Son görüntü korunuyor.');
    }else{
     const old=id;id='';seq=0;img.hidden=true;img.removeAttribute('src');closeId(old);
     status(message(error));
     if(body.op==='open'&&canFallBack(code))onUnavailable?.(code);
    }
   }
  }
  finally{if(controller===abort){controller=undefined;busy=false;buttons();schedule();}}
 }
 function start(){if(disposed||busy)return;closeId(id);id='';seq=0;missedFrames=0;img.hidden=true;img.removeAttribute('src');void run({op:'open',url});}
 function action(a:RemoteAction){if(!id||busy||disposed)return;void run({op:'input',id,action:a});}
 img.addEventListener('error',()=>{if(!disposed){const old=id;id='';seq=0;stopTimer();img.hidden=true;closeId(old);status('Canlı tarayıcı ekranı çözülemedi. Tekrar aç.');buttons();}});
 img.addEventListener('pointerdown',event=>{if(!id||busy||event.button!==0)return;const p=imagePoint(img.getBoundingClientRect(),event.clientX,event.clientY);if(p){point={...p,pointerId:event.pointerId};img.setPointerCapture(event.pointerId);event.preventDefault();}});
 img.addEventListener('pointerup',event=>{const first=point;point=undefined;if(!first||first.pointerId!==event.pointerId)return;const end=imagePoint(img.getBoundingClientRect(),event.clientX,event.clientY);if(!end)return;const drag=Math.hypot(end.x-first.x,end.y-first.y)>6;action(drag?{kind:'drag',x:first.x,y:first.y,toX:end.x,toY:end.y}:{kind:'click',x:first.x,y:first.y});event.preventDefault();});
 img.addEventListener('pointercancel',()=>{point=undefined;});
 img.addEventListener('wheel',event=>{if(!id)return;event.preventDefault();const p=imagePoint(img.getBoundingClientRect(),event.clientX,event.clientY);const delta=Math.max(-1200,Math.min(1200,event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?800:1)));if(p&&delta)action({kind:'wheel',...p,delta});},{passive:false});
 reopen.addEventListener('click',start);refresh.addEventListener('click',()=>{if(id)void run({op:'frame',id});});
 const visibility=()=>{if(doc.hidden)stopTimer();else schedule();};
 doc.addEventListener('visibilitychange',visibility);buttons();
 return {root,start,setVisible(value:boolean){visible=value;root.hidden=!value;if(value)schedule();else stopTimer();},dispose(){if(disposed)return;disposed=true;generation++;stopTimer();doc.removeEventListener('visibilitychange',visibility);controller?.abort();closeId(id);id='';img.removeAttribute('src');root.remove();}};
}
