import {createAnimalTiming,createAnimalReaction,motionIntensity} from './realistic-animal-timing.ts';
import type {KineticOptions} from './kinetic-animal-engine.ts';
import {wrapLife,clamp} from './realistic-animal-motion.ts';
import {stageLayout,stageMotion} from './realistic-animal-locomotion.ts';
import {rigPose,rigGroundContacts} from './realistic-animal-rig.ts';
import {createAnimalRigRenderer} from './realistic-animal-renderer.ts';
import {APPROVED_ANIMAL_ASSETS} from './animal-3d-assets.ts';
export {realisticMotion,LIFE_SECONDS} from './realistic-animal-motion.ts';
/* Original generated transparent frame art; all processing is local, no media API.
 * Packs contain 3 animals × 6 poses, 320px per cell. */
export const REALISTIC_IDS=['butterfly','vulture','tiger','frog','turtle','british_cat','doberman','owl','fox'] as const;
export const CELL=320;
export function animalAddress(id:string){const index=REALISTIC_IDS.indexOf(id as typeof REALISTIC_IDS[number]);return index<0?null:{pack:Math.floor(index/3),row:index%3};}
const packs=new Map<number,Promise<HTMLImageElement>>();
function load(pack:number){const old=packs.get(pack);if(old)return old;const promise=new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.decoding='async';img.onload=()=>img.naturalWidth===CELL*6&&img.naturalHeight===CELL*3?resolve(img):reject(Error('AVATAR_ATLAS_DIMENSIONS'));img.onerror=()=>reject(Error('AVATAR_ATLAS_LOAD'));img.src='/avatars/realistic-v1/pack-'+pack+'.webp';});packs.set(pack,promise);promise.catch(()=>{if(packs.get(pack)===promise)packs.delete(pack);});return promise;}
type View={tick(now:number):boolean};
const active=new Set<View>();let raf=0;
// Host ownership is exclusive even if a caller accidentally mounts twice.
const mounted=new WeakMap<HTMLElement,()=>void>();
function tick(now:number){raf=0;for(const v of [...active])if(!v.tick(now))active.delete(v);if(active.size&&!raf)raf=requestAnimationFrame(tick);}
function wake(v:View){active.add(v);if(!raf)raf=requestAnimationFrame(tick);}
function sleep(v:View){active.delete(v);if(!active.size&&raf){cancelAnimationFrame(raf);raf=0;}}
export function drawRealisticThumbnail(host:HTMLElement,id:string,fallback?:()=>void){const a=animalAddress(id);if(!a){fallback?.();return;}void load(a.pack).then(img=>{if(!host.isConnected)return;const c=document.createElement('canvas');c.className='hz-realistic-thumbnail';c.width=c.height=CELL;const ctx=c.getContext('2d');if(!ctx){fallback?.();return;}ctx.drawImage(img,0,a.row*CELL,CELL,CELL,0,0,CELL,CELL);host.append(c);host.dataset.realisticThumbnail='true';}).catch(()=>fallback?.());}
export function mountRealisticAnimal(host:HTMLElement,id:string,options:KineticOptions,onFailure:()=>void){
 mounted.get(host)?.();
 host.dataset.avatarLoad='loading';
 const address=animalAddress(id);if(!address){onFailure();return null;}const a=address;
 const canvas=document.createElement('canvas');canvas.className='hz-realistic-canvas';canvas.setAttribute('aria-hidden','true');
 const ctx=canvas.getContext('2d',{alpha:true});if(!ctx){onFailure();return null;}host.append(canvas);
 let image:HTMLImageElement|null=null,disposed=false,visible=true,lost=false,time=0,w=0,h=0,dpr=1,target=0,targetY=0,targetProximity=0,pointerAt=-Infinity,failed=false;
 const timing=createAnimalTiming(),reaction=createAnimalReaction(id);
 reaction.reset(motionIntensity(options.intensity()));
 let motion=reaction.update(0,0,0,0,0,0,motionIntensity(options.intensity()));
 let pointerX=0,pointerY=0,pointerPending=false,geometryAt=-Infinity;
 let animalX=0,animalY=0,animalSize=0,hostLeft=0,hostTop=0,geometryDirty=true;
 let renderer:ReturnType<typeof createAnimalRigRenderer>|null=null,rendererQuality='';
 let model3d:Awaited<ReturnType<typeof import('./animal-3d-renderer.ts').createAnimal3DRenderer>>|null=null;
 const modelAbort=new AbortController();
 const approved=APPROVED_ANIMAL_ASSETS.find(a=>a.id===id);
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const still=()=>reduce.matches||forced.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still';
 const paused=()=>disposed||!visible||lost||document.hidden||host.hidden||options.paused?.()===true||!image||!host.isConnected||w<2||h<2;
 function fit(){const b=host.getBoundingClientRect();hostLeft=b.left;hostTop=b.top;geometryDirty=false;const nw=Math.round(b.width),nh=Math.round(b.height),nd=Math.max(1,Math.min(options.quality?.()==='low'?1:2,devicePixelRatio||1));if(nw!==w||nh!==h||nd!==dpr){w=nw;h=nh;dpr=nd;canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));delete host.dataset.realisticReady;host.dataset.avatarLoad='loading';}}
 function fail(){if(disposed||failed)return;failed=true;dispose();onFailure();}
 function paint(){if(!image||w<2||h<2)return;
 const c=ctx!,isStill=still(),quality=options.quality?.()??'high',scene=options.scene?.()??'premium',close=options.framing?.()==='close';
 if(!renderer||rendererQuality!==quality){renderer?.dispose();renderer=null;renderer=createAnimalRigRenderer(image,a.row,id,quality);rendererQuality=quality;}
 const p=rigPose(id,time,isStill?'still':options.intensity(),motion.x,motion.focus,motion.voice,motion.y,motion.interest,motion);
 let drawn=renderer.canvas,kind:string=renderer.kind;
 if(model3d){try{model3d.draw(p,time);drawn=model3d.canvas;kind=model3d.kind;}catch{model3d.dispose();model3d=null;renderer.draw(p);drawn=renderer.canvas;kind=renderer.kind;}}else{renderer.draw(p);drawn=renderer.canvas;kind=renderer.kind;}
 const stage=stageLayout(w,h,close,p.stage??stageMotion(id,0,0),p.hover??0,p.jump??0);
 const s=stage.size,x=stage.x,y=stage.y,reaction=isStill?0:motion.voice,jumpSafe=stage.jump;
 animalX=x+s*.5;animalY=y+s*.5;animalSize=s;
 c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
 if(scene!=='clean'){const light=c.createRadialGradient(stage.groundX,stage.groundY,0,stage.groundX,stage.groundY,Math.min(w,h)*.37);light.addColorStop(0,'rgba(241,126,43,'+(.045+.035*reaction)+')');light.addColorStop(1,'rgba(241,126,43,0)');c.fillStyle=light;c.fillRect(0,0,w,h);}
 c.imageSmoothingEnabled=true;c.imageSmoothingQuality=quality==='low'?'low':'high';
 // Ground shadows use the actual species' foot locations, not a fixed
 // generic oval. Feet fade continuously while rising, and ground contacts
 // never follow the body into the air.
 if(scene!=='clean'&&id!=='butterfly'&&kind!=='webgl3d'){
  const contacts=rigGroundContacts(id,p),unit=s/CELL,groundTop=stage.groundY-s*.91;
  const lift=clamp(jumpSafe/Math.max(1,s*.13),0,1);
  const ellipse=(cx:number,cy:number,rx:number,ry:number,opacity:number)=>{
   if(rx<=0||ry<=0||opacity<=.001)return;
   c.save();c.translate(cx,cy);c.scale(rx,ry);
   const shade=c.createRadialGradient(0,0,0,0,0,1);
   shade.addColorStop(0,'rgba(24,12,7,'+opacity+')');shade.addColorStop(1,'rgba(24,12,7,0)');
   c.fillStyle=shade;c.fillRect(-1,-1,2,2);c.restore();
  };
  if(contacts.length){
   const cx=contacts.reduce((sum,q)=>sum+q.x,0)/contacts.length;
   const cy=contacts.reduce((sum,q)=>sum+q.y,0)/contacts.length;
   const span=Math.max(...contacts.map(q=>q.x))-Math.min(...contacts.map(q=>q.x));
   ellipse(x+cx*unit,groundTop+cy*unit,(span*.58+28+lift*15)*unit,(13+lift*5)*unit,.14*(1-lift*.6));
   if(quality!=='low')for(const q of contacts)ellipse(x+q.x*unit,groundTop+q.y*unit,q.radius*unit,q.radius*.38*unit,.19*q.opacity);
  }
 }
 c.drawImage(drawn,x,y,s,s);
 if(host.dataset.realisticRig!==kind)host.dataset.realisticRig=kind;
 if(host.dataset.realisticReady!=='true')host.dataset.realisticReady='true';
 if(host.dataset.avatarLoad!=='ready')host.dataset.avatarLoad='ready';
 }
 const view:View={tick(now){
  if(paused()||failed){timing.reset();return false;}if(still()){timing.reset();reaction.reset(0);motion=reaction.update(0,0,0,0,0,0,0);try{paint();}catch{fail();}return false;}
  const frame=timing.sample(now,options.quality?.()==='low'||renderer?.kind==='software');if(!frame)return true;
  const dt=frame.dt;
  if(pointerPending||Number.isFinite(pointerAt)){pointerPending=false;if(geometryDirty||now-geometryAt>=250){const b=host.getBoundingClientRect();hostLeft=b.left;hostTop=b.top;geometryDirty=false;geometryAt=now;}const dx=(pointerX-hostLeft-(animalSize?animalX:w*.5))/Math.max(1,animalSize*.5||w*.5),dy=(pointerY-hostTop-(animalSize?animalY:h*.5))/Math.max(1,animalSize*.5||h*.5);
   const distance=Math.hypot(dx,dy),limit=targetProximity>.05?2.1:1.65;
   targetProximity=distance<limit?clamp((limit-distance)/.85,0,1):0;
   target=targetProximity?clamp(dx,-1,1):0;targetY=targetProximity?clamp(dy,-1,1):0;
  }
  time=wrapLife(time+dt);
  // A stationary cursor remains a valid target until it leaves the page or
  // the animal moves out of range. Refresh layout during CSS-only movement.
  if(!Number.isFinite(pointerAt)){target=targetY=targetProximity=0;}
  const speaking=options.state()==='speaking',raw=options.pulse(),targetVoice=speaking?clamp(Number.isFinite(raw)?raw:0,0,1):0;
  const focus=options.state()==='listening'?.8:options.state()==='thinking'?.35:speaking?.5:0;
  motion=reaction.update(dt,target,targetY,targetProximity,targetVoice,focus,motionIntensity(options.intensity()));
  try{const begin=performance.now();paint();timing.record(performance.now()-begin);return true;}catch{fail();return false;}
 }};
 function sync(){if(disposed||failed)return;fit();if(paused()){sleep(view);timing.reset();target=targetY=targetProximity=0;pointerAt=-Infinity;pointerPending=false;return;}if(still()){sleep(view);timing.reset();reaction.reset(0);motion=reaction.update(0,0,0,0,0,0,0);try{paint();}catch{fail();}return;}try{if(!host.dataset.realisticReady)paint();wake(view);}catch{fail();}}
 const ro=typeof ResizeObserver==='function'?new ResizeObserver(sync):null;ro?.observe(host);
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(e=>{visible=e[e.length-1]?.isIntersecting??false;if(visible)startAssets();sync();}):null;io?.observe(host);
 const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 const pointer=(event:PointerEvent)=>{
  if(event.pointerType==='touch'||paused()||still())return;
  pointerX=event.clientX;pointerY=event.clientY;pointerPending=true;geometryDirty=true;pointerAt=performance.now();
 };
 const leave=()=>{target=targetY=targetProximity=0;pointerAt=-Infinity;pointerPending=false;};document.addEventListener('pointermove',pointer,{passive:true});document.addEventListener('pointerleave',leave);window.addEventListener('blur',leave);document.addEventListener('pointercancel',leave);
 const markGeometry=()=>{geometryDirty=true;};window.addEventListener('scroll',markGeometry,{capture:true,passive:true});
 const contextLost=(e:Event)=>{e.preventDefault();lost=true;sleep(view);timing.reset();delete host.dataset.realisticReady;host.dataset.avatarLoad='loading';};const contextRestored=()=>{lost=false;sync();};canvas.addEventListener('contextlost',contextLost);canvas.addEventListener('contextrestored',contextRestored);
 reduce.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',sync,{passive:true});
 // Heavy assets (the ~450 KB atlas, the 3D renderer) wait until the avatar is
 // actually on screen: a hidden rail (phones, the focused layout) costs nothing.
 let assetsStarted=false;
 function startAssets(){
  if(assetsStarted||disposed)return;assetsStarted=true;
  void load(a.pack).then(v=>{if(!disposed){image=v;sync();}}).catch(fail);
  // Never fetch a model for an unapproved species. Keep the existing renderer
  // visible until the verified 3D model has loaded; failure is nonfatal.
  if(approved)void import('./animal-3d-renderer.ts').then(m=>m.createAnimal3DRenderer(approved,options.quality?.()??'high',modelAbort.signal)).then(m=>{if(disposed||failed||modelAbort.signal.aborted){m.dispose();return;}model3d=m;delete host.dataset.realisticReady;sync();}).catch(()=>{});
 }
 function dispose(){if(disposed)return;disposed=true;if(mounted.get(host)===dispose)mounted.delete(host);modelAbort.abort();model3d?.dispose();model3d=null;sleep(view);ro?.disconnect();io?.disconnect();observer.disconnect();reduce.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);document.removeEventListener('visibilitychange',sync);document.removeEventListener('pointermove',pointer);document.removeEventListener('pointerleave',leave);window.removeEventListener('blur',leave);document.removeEventListener('pointercancel',leave);window.removeEventListener('resize',sync);window.removeEventListener('scroll',markGeometry,true);canvas.removeEventListener('contextlost',contextLost);canvas.removeEventListener('contextrestored',contextRestored);renderer?.dispose();renderer=null;canvas.remove();delete host.dataset.realisticReady;delete host.dataset.realisticRig;}
 mounted.set(host,dispose);
 // Start the selected atlas immediately for an already-visible surface, without
 // waiting for the first IntersectionObserver callback. Hidden rails stay lazy.
 const rect=host.getBoundingClientRect?.();
 if(!io||(rect&&rect.width>1&&rect.height>1&&!document.hidden&&!host.hidden&&rect.bottom>0&&rect.right>0&&rect.top<window.innerHeight&&rect.left<window.innerWidth))startAssets();
 return {sync,dispose};
}
