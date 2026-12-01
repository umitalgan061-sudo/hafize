import type {KineticOptions} from './kinetic-animal-engine.ts';
import {realisticMotion,wrapLife,clamp,type State} from './realistic-animal-motion.ts';
import {morphFrame} from './realistic-animal-morph.ts';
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
function tick(now:number){raf=0;for(const v of [...active])if(!v.tick(now))active.delete(v);if(active.size&&!raf)raf=requestAnimationFrame(tick);}
function wake(v:View){active.add(v);if(!raf)raf=requestAnimationFrame(tick);}
function sleep(v:View){active.delete(v);if(!active.size&&raf){cancelAnimationFrame(raf);raf=0;}}
export function drawRealisticThumbnail(host:HTMLElement,id:string,fallback?:()=>void){const a=animalAddress(id);if(!a){fallback?.();return;}void load(a.pack).then(img=>{if(!host.isConnected)return;const c=document.createElement('canvas');c.className='hz-realistic-thumbnail';c.width=c.height=CELL;const ctx=c.getContext('2d');if(!ctx){fallback?.();return;}ctx.drawImage(img,0,a.row*CELL,CELL,CELL,0,0,CELL,CELL);host.append(c);host.dataset.realisticThumbnail='true';}).catch(()=>fallback?.());}
export function mountRealisticAnimal(host:HTMLElement,id:string,options:KineticOptions,onFailure:()=>void){
 const address=animalAddress(id);if(!address){onFailure();return null;}const a=address;
 const canvas=document.createElement('canvas');canvas.className='hz-realistic-canvas';canvas.setAttribute('aria-hidden','true');
 const ctx=canvas.getContext('2d',{alpha:true});if(!ctx){onFailure();return null;}host.append(canvas);
 let image:HTMLImageElement|null=null,disposed=false,visible=true,lost=false,last=0,lastPaint=0,time=0,w=0,h=0,dpr=1,gaze=0,target=0,failed=false,voice=0,attention=0,avgCost=0,morphFault=false;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const still=()=>reduce.matches||forced.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still';
 const paused=()=>disposed||!visible||lost||document.hidden||host.hidden||options.paused?.()===true||!image||!host.isConnected||w<2||h<2;
 function fit(){const b=host.getBoundingClientRect();const nw=Math.round(b.width),nh=Math.round(b.height),nd=Math.max(1,Math.min(options.quality?.()==='low'?1:2,devicePixelRatio||1));if(nw!==w||nh!==h||nd!==dpr){w=nw;h=nh;dpr=nd;canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));delete host.dataset.realisticReady;}}
 function fail(){if(disposed||failed)return;failed=true;sleep(view);delete host.dataset.realisticReady;onFailure();}
 function paint(){if(!image||w<2||h<2)return;
 const c=ctx!,isStill=still(),p=realisticMotion(id,time,options.state() as State,isStill?'still':options.intensity(),voice,gaze);
 const scene=options.scene?.()??'premium',close=options.framing?.()==='close',quality=options.quality?.()??'high';
 const s=Math.min(w,h)*(close?1.23:1),x=(w-s)/2,y=(h-s)/2,sy=s*(1+p.breath);
 const reaction=isStill?0:voice,focus=isStill?0:attention,unit=s/240;
 c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
 // The feet/base stay planted. Upper-body balance, neck and breathing use
 // independent, gentle continuous curves; a butterfly is allowed to drift.
 const strips=quality==='low'?8:24;
 const draw=(source:CanvasImageSource,sx:number,oy:number,sz:number,alpha=1)=>{
  if(alpha<=0)return;c.globalAlpha=alpha;
  for(let k=0;k<strips;k++){
   const begin=Math.floor(k*sz/strips),end=Math.floor((k+1)*sz/strips),top=(begin+end)/(2*sz);
   const upper=(1-top)*(1-top),neck=Math.pow(Math.max(0,1-top/.57),2);
   const wind=p.wind*upper*(.45+.55*Math.sin(top*7+p.flutter));
   const shift=(p.drift*(id==='butterfly'?1:upper)+p.head*neck+wind+p.tail*Math.sin(top*Math.PI)*.22)*unit;
   const stretch=1+(p.breath*.38+focus*.0015)*Math.sin(top*Math.PI);
   const dy=y+begin/sz*sy-(sy-s)+(id==='butterfly'?p.drift*.28*unit:0);
   const width=s*stretch;
   c.drawImage(source,sx,oy+begin,sz,end-begin,x+shift+(s-width)/2,dy,width,(end-begin)/sz*sy+.22);
  }c.globalAlpha=1;
 };
 if(scene!=='clean'){const light=c.createRadialGradient(w/2,h*.81,0,w/2,h*.81,Math.min(w,h)*.37);light.addColorStop(0,'rgba(241,126,43,'+(.11+.09*reaction)+')');light.addColorStop(1,'rgba(241,126,43,0)');c.fillStyle=light;c.fillRect(0,0,w,h);}
 let intermediate:HTMLCanvasElement|null=null;
 if(!morphFault&&p.frame!==p.next&&p.mix>.0005&&p.mix<.9995){
  try{intermediate=morphFrame(image,a.row,p.frame,p.next,p.mix,avgCost>13?'low':quality);}catch{morphFault=true;}
 }
 if(intermediate)draw(intermediate,0,0,intermediate.width);
 else if(p.mix>=.9995)draw(image,p.next*CELL,a.row*CELL,CELL);
 else if(p.frame===p.next||p.mix<=.0005)draw(image,p.frame*CELL,a.row*CELL,CELL);
 else {draw(image,p.frame*CELL,a.row*CELL,CELL,1-p.mix);draw(image,p.next*CELL,a.row*CELL,CELL,p.mix);}
 if(scene!=='clean'&&p.m&&quality!=='low'){for(let i=0;i<7;i++){const theta=p.orbit+i*Math.PI*2/7,xx=w/2+Math.cos(theta)*s*.42,yy=h*.55+Math.sin(theta)*s*.16;c.beginPath();c.arc(xx,yy,.7+.35*reaction,0,Math.PI*2);c.fillStyle=i===3?'rgba(101,183,242,.46)':'rgba(255,164,70,.53)';c.fill();}}
 host.dataset.realisticReady='true';}
 const view:View={tick(now){
  if(paused()||still()||failed){last=lastPaint=0;return false;}
  const interval=options.quality?.()==='low'||avgCost>15?1000/30:1000/60;
  if(lastPaint&&now-lastPaint<interval-1)return true;
  const dt=last?clamp((now-last)/1000,0,.12):0;last=now;lastPaint=lastPaint?Math.max(now-interval,lastPaint+interval):now;
  time=wrapLife(time+dt);gaze+=(target-gaze)*(1-Math.exp(-dt*1.6));
  const speaking=options.state()==='speaking',raw=options.pulse(),targetVoice=speaking?clamp(Number.isFinite(raw)?raw:0,0,1):0;
  voice+=(targetVoice-voice)*(1-Math.exp(-dt*(targetVoice>voice?4:2.4)));
  const focus=options.state()==='listening'?.8:options.state()==='thinking'?.35:speaking?.5:0;
  attention+=(focus-attention)*(1-Math.exp(-dt*1.7));
  try{const begin=performance.now();paint();const cost=performance.now()-begin;avgCost=avgCost?avgCost*.94+cost*.06:cost;return true;}catch{fail();return false;}
 }};
 function sync(){if(disposed||failed)return;fit();if(paused()){sleep(view);last=lastPaint=0;return;}if(still()){sleep(view);last=lastPaint=0;try{paint();}catch{fail();}return;}try{if(!host.dataset.realisticReady)paint();wake(view);}catch{fail();}}
 const ro=typeof ResizeObserver==='function'?new ResizeObserver(sync):null;ro?.observe(host);
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(e=>{visible=e[e.length-1]?.isIntersecting??false;sync();}):null;io?.observe(host);
 const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 const pointer=(event:PointerEvent)=>{const b=host.getBoundingClientRect(),dx=event.clientX-b.left-b.width/2,dy=event.clientY-b.top-b.height/2;target=Math.abs(dy)>b.height*2||Math.abs(dx)>b.width*3?0:clamp(dx/Math.max(1,b.width),-1,1);};
 const leave=()=>{target=0;};document.addEventListener('pointermove',pointer,{passive:true});document.addEventListener('pointerleave',leave);
 const contextLost=(e:Event)=>{e.preventDefault();lost=true;sleep(view);delete host.dataset.realisticReady;};const contextRestored=()=>{lost=false;sync();};canvas.addEventListener('contextlost',contextLost);canvas.addEventListener('contextrestored',contextRestored);
 reduce.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',sync,{passive:true});
 void load(a.pack).then(v=>{if(!disposed){image=v;sync();}}).catch(fail);
 return {sync,dispose(){disposed=true;sleep(view);ro?.disconnect();io?.disconnect();observer.disconnect();reduce.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);document.removeEventListener('visibilitychange',sync);document.removeEventListener('pointermove',pointer);document.removeEventListener('pointerleave',leave);window.removeEventListener('resize',sync);canvas.remove();delete host.dataset.realisticReady;}};
}
