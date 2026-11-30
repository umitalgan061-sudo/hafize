// @ts-nocheck
/* Classic DOM integration migrated into the existing TypeScript frontend build. */
import * as A from './animal-avatar-art.ts';
import {mountKineticAnimal} from './kinetic-animal-engine.ts';
import {mountPhotographicAnimal,setAnimalCredits} from './photographic-animal-view.ts';
import {getAnimalMedia} from './animal-media-catalog.ts';
(()=>{'use strict';

const card=document.querySelector('.main .utility-rail .voice-card'),orb=card?.querySelector('.hz-aurel-host');if(!card||!orb)return;
const KEY='hafize.voice-avatar.v1',SYNC=KEY+'.sync';
const read=(key)=>{try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}};
const write=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v));}catch{}};
let prefs=A.normalize(read(KEY)),meta=read(SYNC)||{},seed=Math.floor(Math.random()*A.ids.length),pending=false,epoch=0,running=false,timer=0,selected='',controls=null;
let dirty=meta.dirty===true,scope=typeof meta.scope==='string'?meta.scope:'',revision=typeof meta.revision==='string'?meta.revision:null;
const stage=document.createElement('div');stage.className='hz-animal-stage';stage.hidden=true;orb.append(stage);
const hero=document.createElement('div');hero.className='hz-avatar-hero';hero.hidden=true;const welcome=document.querySelector('#welcome');welcome?.prepend(hero);
const quick=document.createElement('button');quick.type='button';quick.className='hz-avatar-shortcut';quick.textContent='Avatar';quick.title='Sesli asistan görünümünü değiştir';quick.addEventListener('click',()=>{const nav=[...document.querySelectorAll('.nav-item')].find(n=>n.textContent.includes('Ayarlar'));nav?.click();requestAnimationFrame(()=>document.querySelector('#voiceAvatarSettings')?.scrollIntoView({block:'start',behavior:'auto'}));});card.querySelector('.utility-head')?.append(quick);
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let stageView=null,heroView=null,previewView=null,previewId='',previewState='idle',voiceBoundary=-Infinity;
const state=()=>['idle','listening','thinking','speaking'].includes(card.dataset.dialogueState)?card.dataset.dialogueState:'idle';
const pulse=()=>state()==='speaking'?Math.max(0,1-(performance.now()-voiceBoundary)/280):0;
const motion=()=>prefs.intensity;
const syncViews=()=>{stageView?.sync();heroView?.sync();previewView?.sync();};
const cardObserver=new MutationObserver(syncViews);cardObserver.observe(card,{attributes:true,attributeFilter:['data-dialogue-state','data-cinematic-renderer']});
document.addEventListener('hafize:voice-output-progress',event=>{if(event.detail?.source==='voice-output'&&Number(event.detail.charIndex)>=0)voiceBoundary=performance.now();});
function swap(host,id,old,options){old?.dispose();host.innerHTML=A.art(id);host.dataset.avatarScene=prefs.scene;host.dataset.avatarFraming=prefs.framing;if(id==='butterfly')return null;const shared={...options,framing:()=>prefs.framing,quality:()=>prefs.quality,scene:()=>prefs.scene};return mountPhotographicAnimal(host,id,{...shared,appearance:()=>prefs.appearance},()=>mountKineticAnimal(host,id,shared));}
function preview(id){if(!controls)return;if(previewId!==id){previewId=id;setAnimalCredits(controls.credits,id);previewView=swap(controls.preview,id,previewView,{state:()=>previewState,intensity:motion,pulse:()=>previewState==='speaking'?.45:0});}previewView?.sync();}

function pause(host){if(!host)return;host.dataset.paused=String(document.hidden||host.dataset.offscreen==='true');syncViews();}
if(typeof IntersectionObserver==='function'){const io=new IntersectionObserver(entries=>{for(const e of entries){e.target.dataset.offscreen=String(!e.isIntersecting);pause(e.target);}});io.observe(stage);if(welcome)io.observe(hero);}
document.addEventListener('visibilitychange',()=>{pause(stage);pause(hero);if(!document.hidden){apply();schedule(100);}});
function apply(){
 const id=A.active(prefs,new Date(),seed),animal=A.animals[id];
 const changed=selected!==id;selected=id;
 for(const host of [stage,hero,controls?.preview])if(host){host.dataset.avatarScene=prefs.scene;host.dataset.avatarFraming=prefs.framing;}
 stage.hidden=id==='butterfly';card.dataset.avatarSelection=id;const motionChanged=card.dataset.avatarIntensity!==prefs.intensity;card.dataset.avatarIntensity=prefs.intensity;
 if(changed){stageView?.dispose();stageView=null;stage.replaceChildren();if(id!=='butterfly')stageView=swap(stage,id,null,{state,intensity:motion,pulse,paused:()=>card.dataset.cinematicRenderer==='webgl'});heroView?.dispose();heroView=null;hero.replaceChildren();document.dispatchEvent(new CustomEvent('hafize:avatar-changed',{detail:{id}}));}
 if(motionChanged)document.dispatchEvent(new Event('hafize:avatar-motion'));
 hero.hidden=!prefs.hero;
 if(prefs.hero&&!hero.firstChild)heroView=swap(hero,id,heroView,{state,intensity:motion,pulse});
 if(!prefs.hero){heroView?.dispose();heroView=null;hero.replaceChildren();}
 welcome?.classList.toggle('hz-avatar-hero-on',prefs.hero);
 hero.dataset.intensity=prefs.intensity;
 quick.setAttribute('aria-label','Avatar ayarları · '+animal.name);
 if(controls){for(const [key,button] of controls.buttons)button.setAttribute('aria-pressed',String(prefs.avatar===key&&prefs.rotation==='fixed'));controls.rotation.value=prefs.rotation;controls.intensity.value=prefs.intensity;controls.hero.checked=prefs.hero;controls.framing.value=prefs.framing;controls.quality.value=prefs.quality;controls.scene.value=prefs.scene;controls.appearance.value=prefs.appearance;controls.active.textContent='Şu anda: '+animal.name;preview(id);}
 syncViews();
}
function status(message){if(controls)controls.status.textContent=message;}
function saveMeta(){write(SYNC,{scope,revision,dirty});}
function update(patch){prefs=A.normalize({...prefs,...patch});dirty=true;epoch++;write(KEY,prefs);saveMeta();apply();status('Bu cihazda kaydedildi · eşitleme bekliyor');schedule(500);}
function schedule(delay=1500){clearTimeout(timer);timer=setTimeout(()=>void sync(),delay);}
async function sync(){
 if(running){pending=true;return;}if(document.hidden||navigator.onLine===false)return;
 running=true;const started=epoch;
 try{
  const session=await fetch('/api/auth/session',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null);
  if(!session?.required||!session.authenticated){status('Cihazda kayıtlı · bulut oturumu bekleniyor');return;}
  const remote=await fetch('/api/preferences/voice-avatar',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null);
  if(!remote||typeof remote.scope!=='string'||!/^[a-f0-9]{64}$/.test(remote.scope))throw Error('sync');
  if(scope&&scope!==remote.scope){status('Farklı hesap · eşitleme durduruldu');return;}
  scope=remote.scope;saveMeta();
  if(started!==epoch){pending=true;return;}
  if(!dirty){if(remote.preferences){prefs=A.normalize(remote.preferences);revision=remote.revision;write(KEY,prefs);apply();}else if(read(KEY)){dirty=true;}else {revision=null;saveMeta();status('Hesapla eşitlendi');return;}}
  if(dirty){
   const snapshot={...prefs},version=epoch;
   const result=await fetch('/api/preferences/voice-avatar',{method:'PUT',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Hafize-CSRF':session.csrf||''},body:JSON.stringify({scope,base:remote.revision??null,preferences:snapshot}),signal:AbortSignal.timeout(8000)});
   if(result.status===409){pending=true;return;}
   if(!result.ok)throw Error('sync');
   const data=await result.json();
   if(started!==epoch&&scope!==remote.scope){pending=true;return;}
   if(data.scope!==scope||typeof data.revision!=='string')throw Error('sync');
   revision=data.revision;if(version===epoch)dirty=false;else pending=true;
  }
  saveMeta();status(dirty?'Eşitleme bekliyor':'Hesapla eşitlendi');
 }catch{status('Cihazda kayıtlı · bulut eşitleme bekliyor');}
 finally{running=false;if(pending){pending=false;schedule();}}
}
function attach(){
 const host=document.querySelector('.settings-workspace');if(!host)return false;if(host.querySelector('#voiceAvatarSettings'))return true;
 const el=(tag,cls='',txt='')=>{const n=document.createElement(tag);n.className=cls;if(txt)n.textContent=txt;return n;};
 const panel=el('section','settings-panel hz-avatar-settings');panel.id='voiceAvatarSettings';panel.append(el('h2','','Sesli asistan görünümü'),el('p','','Hafize’nin avatarını seç. Gerçek fotoğraflar ve uygun olan gerçek hayvan videoları; 3D animasyon ayrıca seçilebilir. Video hayvanın gerçek hareketidir, konuşmaya ait dudak senkronu değildir.'));
 const active=el('p','hz-avatar-active'),previewPanel=el('div','hz-avatar-live-preview'),previewHost=el('div','hz-avatar-preview-stage'),previewControls=el('div','hz-avatar-preview-controls');
 previewPanel.append(previewHost,previewControls);
 const credits=el('div','hz-photo-sources');
 for(const [key,label] of [['idle','Bekleme'],['listening','Dinleme'],['thinking','Düşünme'],['speaking','Konuşma']]){const button=el('button','hz-avatar-state-test',label);button.type='button';button.dataset.previewState=key;button.setAttribute('aria-pressed',String(key===previewState));button.addEventListener('click',()=>{previewState=key;for(const b of previewControls.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.previewState===key));previewView?.sync();});previewControls.append(button);}
 const gallery=el('div','hz-avatar-gallery');gallery.setAttribute('role','group');gallery.setAttribute('aria-label','Hayvan avatarları');const buttons=new Map();
 for(const id of A.ids){const b=el('button','hz-avatar-option');b.type='button';const pic=el('div','hz-avatar-thumbnail');pic.innerHTML=A.art(id);b.append(pic,el('strong','',A.animals[id].name),el('small','',A.animals[id].description));b.addEventListener('click',()=>update({avatar:id,rotation:'fixed'}));buttons.set(id,b);gallery.append(b);}
 const queue=[];let thumbBusy=false;const runThumb=()=>{if(thumbBusy||!queue.length)return;const {pic,id}=queue.shift();if(!pic.isConnected){runThumb();return;}thumbBusy=true;const img=el('img','hz-photo-thumbnail');img.alt='';img.decoding='async';img.onload=()=>{pic.append(img);pic.dataset.photoReady='true';thumbBusy=false;runThumb();};img.onerror=()=>{thumbBusy=false;runThumb();};img.src='/api/preferences/animal-media/'+encodeURIComponent(id)+'/photo';};
 if(typeof IntersectionObserver==='function'){const thumbObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){thumbObserver.unobserve(entry.target);queue.push({pic:entry.target,id:entry.target.dataset.animal});}runThumb();});for(const [id,b] of buttons)if(getAnimalMedia(id)){const pic=b.querySelector('.hz-avatar-thumbnail');pic.dataset.animal=id;thumbObserver.observe(pic);}}
 const row=(title,node)=>{const label=el('label','hz-avatar-field');label.append(el('span','',title),node);return label;};
 const select=(options)=>{const n=el('select');for(const [id,label] of options){const o=el('option','',label);o.value=id;n.append(o);}return n;};
 const rotation=select([['fixed','Sabit seçim'],['daily','Her gün farklı'],['session','Her oturum farklı']]);rotation.addEventListener('change',()=>update({rotation:rotation.value}));
 const intensity=select([['low','Düşük'],['normal','Normal'],['high','Yüksek'],['still','Hareketsiz']]);intensity.addEventListener('change',()=>update({intensity:intensity.value}));
 const framing=select([['full','Tam vücut'],['close','Yakın plan']]);framing.addEventListener('change',()=>update({framing:framing.value}));
 const quality=select([['low','Hafif'],['normal','Dengeli'],['high','Yüksek'],['ultra','Ultra detay']]);quality.addEventListener('change',()=>update({quality:quality.value}));
 const scene=select([['clean','Sade'],['premium','Premium'],['cinematic','Sinematik']]);scene.addEventListener('change',()=>update({scene:scene.value}));
 const appearance=select([['footage','Gerçek görüntü + doğal video'],['photo','Gerçek fotoğraf'],['3d','Üç boyutlu animasyon']]);appearance.addEventListener('change',()=>update({appearance:appearance.value}));
 const heroToggle=el('input');heroToggle.type='checkbox';heroToggle.addEventListener('change',()=>update({hero:heroToggle.checked}));
 const reset=el('button','hz-avatar-reset','Varsayılana dön');reset.type='button';reset.addEventListener('click',()=>update(A.defaults));
 const info=el('small','hz-avatar-sync','Cihazda kayıtlı');info.setAttribute('role','status');
 panel.append(active,previewPanel,credits,gallery,row('Görsel türü',appearance),row('Avatar dönüşümü',rotation),row('Hareket yoğunluğu',intensity),row('Kadraj',framing),row('Çizim kalitesi',quality),row('Sahne ışığı',scene),row('Ana karşılama görselinde de göster',heroToggle),reset,info);
 const first=host.querySelector('.settings-panel');if(first)first.after(panel);else host.append(panel);
 controls={buttons,rotation,intensity,framing,quality,scene,appearance,credits,hero:heroToggle,active,status:info,preview:previewHost};apply();schedule(100);return true;
}
if(!attach()){const watcher=new MutationObserver(()=>{if(attach())watcher.disconnect();});watcher.observe(document.documentElement,{childList:true,subtree:true});}
window.addEventListener('storage',e=>{if(e.key===KEY||e.key===SYNC){prefs=A.normalize(read(KEY));meta=read(SYNC)||{};dirty=meta.dirty===true;scope=meta.scope||'';revision=meta.revision||null;epoch++;apply();schedule();}});
window.addEventListener('online',()=>schedule(100));window.addEventListener('pageshow',()=>{apply();schedule(100);});
setInterval(()=>{if(!document.hidden){apply();if(!running)schedule(100);}},45000);
reduce.addEventListener?.('change',()=>apply());apply();schedule(500);
})();
