import {atlas,type Layer} from './luminous-animal-atlas.ts';
import type {KineticOptions} from './kinetic-animal-engine.ts';
type Level='low'|'normal'|'high'|'ultra'|'still';
export type LightPose={phase:number;energy:number;listen:number;think:number;speak:number;pulse:number;motion:number};
const TAU=Math.PI*2,clamp=(x:number)=>Math.min(1,Math.max(0,x));
const targets:Record<string,number[]>={idle:[.16,0,0,0],listening:[.48,1,0,0],thinking:[.66,0,1,0],speaking:[.83,0,0,1]};
export const lightPose=():LightPose=>({phase:0,energy:.16,listen:0,think:0,speak:0,pulse:0,motion:1});
export function advanceLight(p:LightPose,state:string,dt:number,pulse:number,intensity:Level,tempo:number):LightPose{
 const t=Math.max(0,Math.min(.05,dt)),a=1-Math.exp(-t*7),v=targets[state]||targets.idle!;
 const m=intensity==='still'?0:intensity==='low'?.55:intensity==='high'?1.45:1;
 const mix=(x:number,y:number)=>x+(y-x)*a;
 return {phase:(p.phase+t*2.8*tempo*m*(1+.4*p.energy))%10000,energy:mix(p.energy,v[0]!),listen:mix(p.listen,v[1]!),think:mix(p.think,v[2]!),speak:mix(p.speak,v[3]!),pulse:mix(p.pulse,clamp(pulse)),motion:m};
}
type Dot={x:number;y:number;offset:number};
type Surface={layer:Layer;outline:Path2D;detail:Path2D[];contours:Path2D;dots:Dot[]};
const spacing=(q:Level)=>q==='low'?10:q==='ultra'?5:q==='high'?6.5:8;
export function compileLightAtlas(ctx:CanvasRenderingContext2D,id:string,quality:Level){
 const model=Object.hasOwn(atlas,id)?atlas[id]:undefined;if(!model)return null;
 const step=spacing(quality),surfaces:Surface[]=model.layers.map(layer=>{
  const outline=new Path2D(layer.outline),detail=layer.detail.map(d=>new Path2D(d)),contours=new Path2D(),dots:Dot[]=[];
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  for(let y=step/2;y<240;y+=step){for(let x=step/2+(Math.round(y/step)%2)*step*.5;x<320;x+=step){if(ctx.isPointInPath(outline,x,y))dots.push({x,y,offset:x*.047+y*.071});}}
  ctx.restore();
  const bend=layer.texture==='feather'?24:layer.texture==='shell'?13:19;
  for(let y=10;y<240;y+=step*1.75){contours.moveTo(0,y);contours.bezierCurveTo(105,y-bend,215,y+bend,320,y);}
  for(let x=10;x<320;x+=step*2.4){contours.moveTo(x,0);contours.bezierCurveTo(x-bend,80,x+bend,160,x,240);}
  return {layer,outline,detail,contours,dots};
 });
 return {model,surfaces};
}
type Compiled=NonNullable<ReturnType<typeof compileLightAtlas>>;
const rgba=(r:number,g:number,b:number,a:number)=>'rgba('+r+','+g+','+b+','+clamp(a)+')';
export function limbMotion(layer:Layer,p:LightPose,index:number){
 if(p.motion===0)return {angle:0,sx:1,sy:1,dx:0,dy:0};
 const f=p.phase,m=p.motion,side=layer.joint.endsWith('L')?-1:1;
 let angle=0,sx=1,sy=1,dx=0,dy=0;
 switch(layer.joint){
  case 'wingL':case 'wingR':angle=side*Math.sin(f*1.7+side*.12)*(.035+.065*p.energy)*m;sx=1-(.055+.075*p.energy)*(.5+.5*Math.sin(f*1.7))*m;break;
  case 'tail':angle=Math.sin(f*.87)*(.035+.045*p.energy)*m;break;
  case 'earL':case 'earR':angle=side*(Math.sin(f*.73+side)*.033-p.listen*.05)*m;break;
  case 'head':angle=Math.sin(f*.55)*.022*m;dy=(-p.listen*1.5+p.speak*(.7+1.3*p.pulse)*Math.sin(f*5))*m;break;
  case 'throat':sx=sy=1+(.035*Math.sin(f*1.4)+p.speak*(.045+.055*p.pulse))*m;break;
  case 'leg':angle=Math.sin(f*.8+index*.95)*.018*m;break;
 }
 return {angle,sx,sy,dx,dy};
}
export function drawLightAtlas(ctx:CanvasRenderingContext2D,w:number,h:number,dpr:number,compiled:Compiled,p:LightPose,light:boolean,framing:'full'|'close'='full',scene='premium'){
 const {model,surfaces}=compiled;
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.save();
 const s=Math.min(w/326,h/246)*(framing==='close'?1.36:1),head=model.layers.find(l=>l.joint==='head'),cx=framing==='close'&&head?(head.pivot[0]*.65+model.center[0]*.35):model.center[0],cy=framing==='close'&&head?(head.pivot[1]*.65+model.center[1]*.35-12):model.center[1];
 ctx.translate(w/2,h/2);ctx.scale(s,s);ctx.translate(-cx,-cy);
 ctx.translate(0,Math.sin(p.phase*.75)*1.25*p.motion);
 ctx.lineCap='round';ctx.lineJoin='round';
 const ice=light?'#397dad':'#b9e3ff',amber=light?'#b45120':'#ffc17c';
 const gain=scene==='clean'?.75:scene==='cinematic'?1.18:1;
 // Same visual grammar as Butterfly Kinetic: quiet orbital tracers, amber
 // core, cyan surface lattice, and a traveling wave of surface-bound nodes.
 const orbit=(front:boolean)=>{
  const path=new Path2D();for(let i=0;i<=48;i++){const a=(front?0:Math.PI)+i*Math.PI/48,x=cx+145*Math.cos(a),y=cy+29*Math.sin(a);if(i===0)path.moveTo(x,y);else path.lineTo(x,y);}
  ctx.strokeStyle=light?rgba(52,119,167,front?.22:.10):rgba(107,181,236,front?.22:.11);ctx.lineWidth=.9;ctx.stroke(path);
  for(let i=0;i<3;i++){const a=(front?0:Math.PI)+((p.phase*.08+i/3)%1)*Math.PI;ctx.beginPath();ctx.arc(cx+145*Math.cos(a),cy+29*Math.sin(a),1.45,0,TAU);ctx.fillStyle=i===1?ice:amber;ctx.fill();}
 };
 if(scene!=='clean')orbit(false);
 for(let i=0;i<surfaces.length;i++){
  const {layer,outline,detail,contours,dots}=surfaces[i]!,m=limbMotion(layer,p,i),[px,py]=layer.pivot;
  ctx.save();ctx.translate(px+m.dx,py+m.dy);ctx.rotate(m.angle);ctx.scale(m.sx,m.sy);ctx.translate(-px,-py);
  const fill=ctx.createLinearGradient(px-75,py-65,px+85,py+65);
  fill.addColorStop(0,light?'rgba(242,174,115,.55)':'rgba(71,41,35,.88)');
  fill.addColorStop(.43,light?'rgba(224,239,248,.88)':'rgba(19,44,66,.90)');
  fill.addColorStop(1,light?'rgba(206,230,247,.75)':'rgba(16,29,43,.88)');
  ctx.fillStyle=fill;ctx.fill(outline);
  ctx.save();ctx.clip(outline);
  ctx.strokeStyle=light?rgba(42,112,163,.21):rgba(103,176,230,.25*gain);ctx.lineWidth=.65;ctx.stroke(contours);
  // Stable material coordinates; nodes illuminate in three batched paths
  // rather than producing thousands of DOM elements or random flicker.
  for(let band=0;band<3;band++){
   ctx.beginPath();
   for(const d of dots){const wave=.5+.5*Math.cos(p.phase*(1.65+p.think*.85)-d.offset+i*.34);if(Math.min(2,Math.floor(wave*3))!==band)continue;const r=band===2?1.18:.71;ctx.moveTo(d.x+r,d.y);ctx.arc(d.x,d.y,r,0,TAU);}
   ctx.fillStyle=light?[rgba(51,117,165,.35),rgba(48,124,180,.64),rgba(185,79,23,.84)][band]!:[rgba(101,169,229,.43),rgba(170,219,255,.80),rgba(255,207,149,.96)][band]!;ctx.fill();
  }
  const scanY=((p.phase*26+i*13)%300)-30,scan=ctx.createLinearGradient(0,scanY-13,0,scanY+13);scan.addColorStop(0,'rgba(255,166,75,0)');scan.addColorStop(.5,rgba(255,169,78,.16+.16*p.think));scan.addColorStop(1,'rgba(255,166,75,0)');ctx.fillStyle=scan;ctx.fillRect(0,scanY-13,320,26);
  ctx.restore();
  // A restrained two-pass outline keeps thin forms luminous without blur.
  ctx.strokeStyle=light?rgba(61,136,191,.20):rgba(105,184,245,.24*gain);ctx.lineWidth=3.1;ctx.stroke(outline);
  ctx.strokeStyle=light?rgba(52,114,158,.84):rgba(191,226,255,.93);ctx.lineWidth=1.15;ctx.stroke(outline);
  for(let j=0;j<detail.length;j++){ctx.strokeStyle=j%3===0?amber:ice;ctx.globalAlpha=j%3===0?.82:.62;ctx.lineWidth=j%3===0?1.32:.94;ctx.stroke(detail[j]!);}
  ctx.globalAlpha=1;ctx.restore();
 }
 if(scene!=='clean')orbit(true);
 const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,25);glow.addColorStop(0,rgba(255,167,85,.15+.1*p.energy+.08*p.pulse));glow.addColorStop(1,'rgba(255,130,37,0)');ctx.fillStyle=glow;ctx.beginPath();ctx.arc(cx,cy,25,0,TAU);ctx.fill();
 ctx.restore();
}
type View={tick(now:number):boolean};
const activeViews=new Set<View>();let raf=0;
function tick(now:number){raf=0;for(const view of [...activeViews])if(!view.tick(now))activeViews.delete(view);if(activeViews.size)raf=requestAnimationFrame(tick);}
function wake(v:View){activeViews.add(v);if(!raf)raf=requestAnimationFrame(tick);}
function sleep(v:View){activeViews.delete(v);if(!activeViews.size&&raf){cancelAnimationFrame(raf);raf=0;}}
export function drawLuminousThumbnail(host:HTMLElement,id:string){
 if(!Object.hasOwn(atlas,id))return false;
 const c=host.ownerDocument.createElement('canvas');c.width=320;c.height=240;c.className='hz-luminous-thumbnail';c.setAttribute('aria-hidden','true');
 try{const ctx=c.getContext('2d');if(!ctx)return false;const data=compileLightAtlas(ctx,id,'normal');if(!data)return false;drawLightAtlas(ctx,320,240,1,data,{...lightPose(),motion:0},document.documentElement.dataset.theme==='light');host.append(c);host.dataset.luminousThumbnail='true';return true;}catch{return false;}
}
export function mountLuminousAnimal(host:HTMLElement,id:string,options:KineticOptions){
 if(!Object.hasOwn(atlas,id))return null;
 const canvas=host.ownerDocument.createElement('canvas');canvas.className='hz-luminous-animal';canvas.setAttribute('aria-hidden','true');
 let ctx:CanvasRenderingContext2D|null=null;try{ctx=canvas.getContext('2d',{alpha:true});}catch{}
 if(!ctx)return null;
 let quality:Level=options.quality?.()??'high',data:ReturnType<typeof compileLightAtlas>;try{data=compileLightAtlas(ctx,id,quality);}catch{return null;}if(!data)return null;
 host.append(canvas);
 let disposed=false,visible=true,lost=false,fault=false,w=0,h=0,dpr=1,last=0,lastPaint=0,p=lightPose();
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const still=()=>reduce.matches||forced.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still';
 const paused=()=>disposed||!visible||lost||fault||document.hidden||host.hidden||options.paused?.()===true||w<2||h<2;
 function fit(){const r=host.getBoundingClientRect(),nw=Math.round(r.width),nh=Math.round(r.height);if(nw<2||nh<2){w=h=0;return;}const nd=Math.max(1,Math.min(quality==='low'?1.25:2,devicePixelRatio||1));if(nw!==w||nh!==h||nd!==dpr){w=nw;h=nh;dpr=nd;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);delete host.dataset.luminousReady;}}
 function paint(){try{drawLightAtlas(ctx!,w,h,dpr,data!,p,document.documentElement.dataset.theme==='light',options.framing?.()??'full',options.scene?.()??'premium');if(host.dataset.luminousReady!=='true')host.dataset.luminousReady='true';return true;}catch{fault=true;delete host.dataset.luminousReady;return false;}}
 const view:View={tick(now){if(paused()||still()){last=0;return false;}const interval=quality==='low'?1000/30:1000/60;if(lastPaint&&now-lastPaint<interval-1)return true;const dt=last?(now-last)/1000:0;last=lastPaint=now;p=advanceLight(p,options.state(),dt,options.pulse(),options.intensity(),data!.model.tempo);return paint();}};
 function sync(){if(disposed)return;const next=options.quality?.()??'high';if(next!==quality){quality=next;try{data=compileLightAtlas(ctx!,id,quality);if(!data)throw Error();}catch{fault=true;delete host.dataset.luminousReady;}}fit();if(paused()){sleep(view);last=0;return;}if(still()){sleep(view);last=0;p={...lightPose(),motion:0};paint();return;}if(!host.dataset.luminousReady&&!paint())return;wake(view);}
 const onResize=()=>{fault=false;sync();},ro=typeof ResizeObserver==='function'?new ResizeObserver(onResize):null;ro?.observe(host);
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[entries.length-1]?.isIntersecting??false;sync();}):null;io?.observe(host);
 const theme=new MutationObserver(sync);theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 canvas.addEventListener('contextlost',e=>{e.preventDefault();lost=true;delete host.dataset.luminousReady;sleep(view);});
 canvas.addEventListener('contextrestored',()=>{lost=false;fault=false;try{data=compileLightAtlas(ctx!,id,quality);}catch{fault=true;}sync();});
 reduce.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',onResize,{passive:true});
 sync();return {sync,dispose(){disposed=true;sleep(view);ro?.disconnect();io?.disconnect();theme.disconnect();reduce.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);document.removeEventListener('visibilitychange',sync);window.removeEventListener('resize',onResize);canvas.remove();delete host.dataset.luminousReady;}};
}
