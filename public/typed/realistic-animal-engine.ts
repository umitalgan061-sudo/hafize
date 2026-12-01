import type {KineticOptions} from './kinetic-animal-engine.ts';
/* Original generated transparent frame art; all processing is local, no media API.
 * Packs contain 3 animals × 6 poses, 320px per cell. */
export const REALISTIC_IDS=['butterfly','vulture','tiger','frog','turtle','british_cat','doberman','owl','fox'] as const;
export const CELL=320;
export function animalAddress(id:string){const index=REALISTIC_IDS.indexOf(id as typeof REALISTIC_IDS[number]);return index<0?null:{pack:Math.floor(index/3),row:index%3};}
const packs=new Map<number,Promise<HTMLImageElement>>();
function load(pack:number){const old=packs.get(pack);if(old)return old;const promise=new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.decoding='async';img.onload=()=>img.naturalWidth===CELL*6&&img.naturalHeight===CELL*3?resolve(img):reject(Error('AVATAR_ATLAS_DIMENSIONS'));img.onerror=()=>reject(Error('AVATAR_ATLAS_LOAD'));img.src='/avatars/realistic-v1/pack-'+pack+'.webp';});packs.set(pack,promise);promise.catch(()=>{if(packs.get(pack)===promise)packs.delete(pack);});return promise;}
type State='idle'|'listening'|'thinking'|'speaking';
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const finite=(v:number)=>Number.isFinite(v)?v:0;
export function realisticMotion(id:string,t:number,state:State,intensity:string,pulse:number,gaze=0){
 t=Math.max(0,finite(t));const m=intensity==='still'?0:intensity==='low'?.5:intensity==='high'?1.25:1;
 const speed=id==='butterfly'?1.65:id==='turtle'?.5:.82;
 const energy=state==='speaking'?1.15:state==='listening'?.9:state==='thinking'?.72:.75;
 if(!m)return {frame:0,next:1,mix:0,breath:0,wind:0,drift:0,voice:0,energy,m:0};
 const phase=(t*speed*energy*m)%6;
 const frame=m?Math.floor(phase):0,next=(frame+1)%6;
 const mix=m?clamp((phase-frame-.68)/.32,0,1):0;
 const breath=Math.sin(t*2.2)*.009*m,wind=(Math.sin(t*1.7)+.38*Math.sin(t*3.9+1))*m;
 const voice=state==='speaking'?clamp(finite(pulse),0,1):0;
 return {frame,next,mix,breath,wind,drift:(Math.sin(t*.74)*2.6+clamp(finite(gaze),-1,1)*2.5)*m,voice,energy,m};
}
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
 let image:HTMLImageElement|null=null,disposed=false,visible=true,lost=false,last=0,lastPaint=0,time=0,w=0,h=0,dpr=1,gaze=0,target=0,failed=false;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const still=()=>reduce.matches||forced.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still';
 const paused=()=>disposed||!visible||lost||document.hidden||host.hidden||options.paused?.()===true||!image||!host.isConnected||w<2||h<2;
 function fit(){const b=host.getBoundingClientRect();const nw=Math.round(b.width),nh=Math.round(b.height),nd=Math.max(1,Math.min(options.quality?.()==='low'?1:2,devicePixelRatio||1));if(nw!==w||nh!==h||nd!==dpr){w=nw;h=nh;dpr=nd;canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));}}
 function fail(){if(disposed||failed)return;failed=true;sleep(view);delete host.dataset.realisticReady;onFailure();}
 function paint(){if(!image||w<2||h<2)return;const c=ctx!;const p=realisticMotion(id,time,options.state() as State,still()?'still':options.intensity(),options.pulse(),gaze);const scene=options.scene?.()??'premium',close=options.framing?.()==='close';const s=Math.min(w,h)*(close?1.23:1.02),x=(w-s)/2+p.drift,y=(h-s)/2;const sy=s*(1+p.breath);c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
 // Subtle wind displacement follows the upper body while contact points remain fixed.
 const strips=options.quality?.()==='low'?1:16;
 const draw=(frame:number,alpha:number)=>{if(alpha<=0)return;c.globalAlpha=alpha;for(let k=0;k<strips;k++){const srcY=Math.floor(k*CELL/strips),end=Math.floor((k+1)*CELL/strips),top=srcY/CELL,dy=y+top*sy-(sy-s);const shift=p.wind*(1-top)*(1-top)*Math.sin(top*9+time*1.7)*1.45;c.drawImage(image!,frame*CELL,a.row*CELL+srcY,CELL,end-srcY,x+shift,dy,s,(end-srcY)/CELL*sy+.12);}c.globalAlpha=1;};
 if(scene!=='clean'){const light=c.createRadialGradient(w/2,h*.81,0,w/2,h*.81,Math.min(w,h)*.37);light.addColorStop(0,'rgba(241,126,43,'+(.13+.12*p.voice)+')');light.addColorStop(1,'rgba(241,126,43,0)');c.fillStyle=light;c.fillRect(0,0,w,h);}
 draw(p.frame,1-p.mix);draw(p.next,p.mix);
 if(scene!=='clean'&&p.m&&options.quality?.()!=='low'){for(let i=0;i<7;i++){const theta=time*.5+i*Math.PI*2/7,xx=w/2+Math.cos(theta)*s*.42,yy=h*.55+Math.sin(theta)*s*.16;c.beginPath();c.arc(xx,yy,.75+.5*p.voice,0,Math.PI*2);c.fillStyle=i===3?'rgba(101,183,242,.56)':'rgba(255,164,70,.65)';c.fill();}}
 host.dataset.realisticReady='true';}
 const view:View={tick(now){if(paused()||still()||failed){last=lastPaint=0;return false;}const interval=options.quality?.()==='low'?1000/30:1000/60;if(lastPaint&&now-lastPaint<interval-1)return true;const dt=last?clamp((now-last)/1000,0,.1):0;last=now;lastPaint=now;time+=dt;gaze+=(target-gaze)*(1-Math.exp(-dt*5));try{paint();return true;}catch{fail();return false;}}};
 function sync(){if(disposed||failed)return;fit();if(paused()){sleep(view);last=lastPaint=0;return;}if(still()){sleep(view);last=lastPaint=0;try{paint();}catch{fail();}return;}try{if(!host.dataset.realisticReady)paint();wake(view);}catch{fail();}}
 const ro=typeof ResizeObserver==='function'?new ResizeObserver(sync):null;ro?.observe(host);
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(e=>{visible=e[e.length-1]?.isIntersecting??false;sync();}):null;io?.observe(host);
 const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 const pointer=(event:PointerEvent)=>{const b=host.getBoundingClientRect();target=clamp((event.clientX-b.left-b.width/2)/Math.max(1,b.width),-1,1);};
 const leave=()=>{target=0;};document.addEventListener('pointermove',pointer,{passive:true});document.addEventListener('pointerleave',leave);
 const contextLost=(e:Event)=>{e.preventDefault();lost=true;sleep(view);delete host.dataset.realisticReady;};const contextRestored=()=>{lost=false;sync();};canvas.addEventListener('contextlost',contextLost);canvas.addEventListener('contextrestored',contextRestored);
 reduce.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',sync,{passive:true});
 void load(a.pack).then(v=>{if(!disposed){image=v;sync();}}).catch(fail);
 return {sync,dispose(){disposed=true;sleep(view);ro?.disconnect();io?.disconnect();observer.disconnect();reduce.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);document.removeEventListener('visibilitychange',sync);document.removeEventListener('pointermove',pointer);document.removeEventListener('pointerleave',leave);window.removeEventListener('resize',sync);canvas.remove();delete host.dataset.realisticReady;}};
}
