import {getAnimalMedia,sourcePage,licensePage,type MediaAsset} from './animal-media-catalog.ts';
import type {KineticOptions} from './kinetic-animal-engine.ts';
type Appearance='photo'|'footage'|'3d';
const mediaPath=(id:string,kind:'photo'|'video')=>'/api/preferences/animal-media/'+encodeURIComponent(id)+'/'+kind;
function credit(asset:MediaAsset){return asset.author+' · '+asset.license;}
export function setAnimalCredits(host:HTMLElement,id:string){
 host.replaceChildren();const entry=getAnimalMedia(id);if(!entry)return;
 for(const kind of ['photo','video'] as const){const asset=entry[kind];if(!asset)continue;const row=document.createElement('span');row.textContent=(kind==='photo'?'Fotoğraf: ':'Video: ');const source=document.createElement('a');source.href=sourcePage(asset);source.target='_blank';source.rel='noopener noreferrer';source.textContent=asset.author;const license=document.createElement('a');license.href=licensePage(asset);license.target='_blank';license.rel='noopener noreferrer';license.textContent=asset.license;row.append(source,document.createTextNode(' · '),license,document.createTextNode(' · Hafize: sıcak renk, kadraj; video sessiz döngü'));host.append(row);}
}
export function mountPhotographicAnimal(host:HTMLElement,id:string,options:KineticOptions&{appearance:()=>Appearance},fallback:()=>{sync():void;dispose():void}|null){
 const entry=getAnimalMedia(id);if(!entry)return fallback();
 const layer=document.createElement('div');layer.className='hz-photo-animal';layer.hidden=true;
 const image=document.createElement('img');image.alt='';image.decoding='async';image.draggable=false;image.className='hz-photo-image';
 const video=document.createElement('video');video.className='hz-photo-video';video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=true;video.preload='none';video.setAttribute('aria-hidden','true');video.hidden=true;
 const wash=document.createElement('span');wash.className='hz-photo-wash';wash.setAttribute('aria-hidden','true');
 const label=document.createElement('span');label.className='hz-photo-credit';label.textContent=credit(entry.photo);
 layer.append(image,video,wash,label);host.append(layer);
 let disposed=false,visible=true,photoUrl='',videoUrl='',photoRequest:AbortController|null=null,videoRequest:AbortController|null=null,photoReady=false,videoReady=false,failedUntil=0,videoFailedUntil=0,alternate:ReturnType<typeof fallback>=null;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const visibleNow=()=>!disposed&&visible&&!document.hidden&&!host.hidden&&options.paused?.()!==true&&host.getBoundingClientRect().width>1&&host.getBoundingClientRect().height>1;
 const still=()=>reduced.matches||forced.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still';
 const canVideo=()=>options.appearance()==='footage'&&Boolean(entry.video)&&!still()&&options.intensity()!=='low'&&options.quality?.()!=='low'&&!(navigator as Navigator&{connection?:{saveData?:boolean}}).connection?.saveData&&Boolean(video.canPlayType('video/webm; codecs="vp9"')||video.canPlayType('video/webm'));
 function releaseVideo(){videoRequest?.abort();videoRequest=null;video.pause();video.hidden=true;video.removeAttribute('src');video.load();if(videoUrl)URL.revokeObjectURL(videoUrl);videoUrl='';videoReady=false;}
 function restoreFallback(){if(disposed)return;delete host.dataset.photoReady;layer.hidden=true;alternate??=fallback();alternate?.sync();}
 function reveal(){if(!photoReady||disposed)return;alternate?.dispose();alternate=null;host.dataset.photoReady='true';layer.hidden=false;}
 function play(){if(!videoReady||!visibleNow()||!canVideo())return;video.hidden=false;label.textContent=credit(entry!.video!);void video.play().catch(()=>{video.hidden=true;label.textContent=credit(entry!.photo);});}
 async function getBlob(kind:'photo'|'video',controller:AbortController){
  const response=await fetch(mediaPath(id,kind),{credentials:'same-origin',signal:controller.signal,cache:'default'});
  if(!response.ok||!response.headers.get('Content-Type')?.startsWith(kind==='photo'?'image/jpeg':'video/webm'))throw Error('MEDIA_UNAVAILABLE');
  const blob=await response.blob();if(blob.size<4||blob.size>(kind==='photo'?2:7)*1024*1024)throw Error('MEDIA_SIZE');
  return URL.createObjectURL(blob);
 }
 async function loadPhoto(){
  if(photoRequest||photoReady||disposed||Date.now()<failedUntil)return;
  const controller=new AbortController();photoRequest=controller;
  try{const url=await getBlob('photo',controller);if(disposed||controller.signal.aborted){URL.revokeObjectURL(url);return;}
   photoUrl=url;image.src=url;await image.decode();if(disposed||controller.signal.aborted)return;
   photoReady=true;if(options.appearance()!=='3d')reveal();sync();
  }catch{if(!disposed&&!controller.signal.aborted){if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';image.removeAttribute('src');failedUntil=Date.now()+60000;restoreFallback();}}
  finally{if(photoRequest===controller)photoRequest=null;}
 }
 async function loadVideo(){
  if(!entry?.video||videoRequest||videoReady||disposed||Date.now()<videoFailedUntil)return;
  const controller=new AbortController();videoRequest=controller;
  try{const url=await getBlob('video',controller);if(disposed||controller.signal.aborted||!canVideo()){URL.revokeObjectURL(url);return;}
   videoUrl=url;video.src=url;video.preload='auto';video.load();
  }catch{if(!controller.signal.aborted)videoFailedUntil=Date.now()+60000;}
  finally{if(videoRequest===controller)videoRequest=null;}
 }
 video.addEventListener('loadeddata',()=>{if(disposed||!videoUrl)return;videoReady=true;play();});
 video.addEventListener('error',()=>{videoFailedUntil=Date.now()+60000;releaseVideo();label.textContent=credit(entry!.photo);});
 function sync(){
  if(disposed)return;
  const active=visibleNow(),mode=options.appearance();
  layer.dataset.state=options.state();layer.dataset.intensity=options.intensity();layer.dataset.paused=String(!active||still());layer.dataset.framing=options.framing?.()??'full';layer.dataset.scene=options.scene?.()??'premium';
  if(mode==='3d'){if(videoUrl||videoRequest)releaseVideo();restoreFallback();return;}
  if(!active){video.pause();alternate?.sync();return;}
  if(photoReady)reveal();else{void loadPhoto();alternate?.sync();}
  if(photoReady&&canVideo()){if(videoReady){if(video.paused)play();}else if(!videoUrl)void loadVideo();}
  else{if(videoUrl||videoRequest)releaseVideo();label.textContent=credit(entry!.photo);}
 }
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[entries.length-1]?.isIntersecting??false;sync();}):null;io?.observe(host);
 const ro=typeof ResizeObserver==='function'?new ResizeObserver(sync):null;ro?.observe(host);
 const theme=new MutationObserver(sync);theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 document.addEventListener('visibilitychange',sync);window.addEventListener('online',sync);reduced.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);
 // The settings/controller also invokes sync on voice state and account changes.
 sync();
 return {sync,dispose(){disposed=true;photoRequest?.abort();releaseVideo();if(photoUrl)URL.revokeObjectURL(photoUrl);alternate?.dispose();io?.disconnect();ro?.disconnect();theme.disconnect();document.removeEventListener('visibilitychange',sync);window.removeEventListener('online',sync);reduced.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);layer.remove();delete host.dataset.photoReady;}};
}
