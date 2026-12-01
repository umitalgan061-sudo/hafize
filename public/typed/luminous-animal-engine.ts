import {atlas,type Layer} from './luminous-animal-atlas.ts';
import type {KineticOptions} from './kinetic-animal-engine.ts';
type Level='low'|'normal'|'high'|'ultra'|'still';
export type LightPose={phase:number;energy:number;listen:number;think:number;speak:number;pulse:number;motion:number};
const TAU=Math.PI*2,clamp=(x:number)=>Math.min(1,Math.max(0,x));
const targets:Record<string,number[]>={idle:[.16,0,0,0],listening:[.48,1,0,0],thinking:[.66,0,1,0],speaking:[.83,0,0,1]};
export const lightPose=():LightPose=>({phase:0,energy:.16,listen:0,think:0,speak:0,pulse:0,motion:1});
export function advanceLight(p:LightPose,state:string,dt:number,pulse:number,intensity:Level,tempo:number):LightPose{
 const t=Math.max(0,Math.min(.10,Number.isFinite(dt)?dt:0)),a=1-Math.exp(-t*7),v=Object.hasOwn(targets,state)?targets[state]!:targets.idle!;
 const m=intensity==='still'?0:intensity==='low'?.55:intensity==='high'?1.45:1;
 const mix=(x:number,y:number)=>x+(y-x)*a;
 return {phase:(p.phase+t*2.8*tempo*m*(1+.4*p.energy))%10000,energy:mix(p.energy,v[0]!),listen:mix(p.listen,v[1]!),think:mix(p.think,v[2]!),speak:mix(p.speak,v[3]!),pulse:mix(p.pulse,clamp(Number.isFinite(pulse)?pulse:0)),motion:m};
}
type Point=[number,number,number];
type Dot={x:number;y:number;offset:number;z:number};
type Surface={layer:Layer;outline:Path2D;detail:Path2D[];dots:Dot[];edge:Point[];rings:Point[][];veins:Point[][];features:Point[][];fine:Point[][];external:Point[][];eyes:Point[];center:Point;depth:number};
const spacing=(q:Level)=>q==='low'?9:q==='ultra'?4.8:q==='high'?6:7.5;
/** Sample the actual authored Bezier/arc geometry, not its bounding box. SVG
 * measurement never inserts a DOM element, loads a resource, or rasterizes art. */
function samplePath(d:string,step:number):Point[]{
 const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);
 const length=path.getTotalLength(),n=Math.max(3,Math.min(160,Math.ceil(length/step)));
 if(!Number.isFinite(length)||length<=0)return [];
 return Array.from({length:n+1},(_,i)=>{const p=path.getPointAtLength(length*i/n);return [p.x,p.y,0];});
}
function edgeDistance(x:number,y:number,edge:Point[]){
 let best=Infinity;
 for(let i=1;i<edge.length;i++){const a=edge[i-1]!,b=edge[i]!,dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1));const X=x-a[0]-t*dx,Y=y-a[1]-t*dy;best=Math.min(best,X*X+Y*Y);}
 return Math.sqrt(best);
}
export function compileLightAtlas(ctx:CanvasRenderingContext2D,id:string,quality:Level){
 const model=Object.hasOwn(atlas,id)?atlas[id]:undefined;if(!model)return null;
 const step=spacing(quality),ringCount=quality==='low'?4:quality==='ultra'?10:7;
 const surfaces:Surface[]=model.layers.map(layer=>{
  const outline=new Path2D(layer.outline),detail=layer.detail.map(d=>new Path2D(d)),edge=samplePath(layer.outline,quality==='low'?7:4),dots:Dot[]=[];
  if(edge.length<4)throw Error('LUMINOUS_OUTLINE');
  let maxD=0,ax=layer.pivot[0],ay=layer.pivot[1],sumX=0,sumY=0;
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  const minX=Math.max(0,Math.min(...edge.map(v=>v[0]))-step),maxX=Math.min(320,Math.max(...edge.map(v=>v[0]))+step),minY=Math.max(0,Math.min(...edge.map(v=>v[1]))-step),maxY=Math.min(240,Math.max(...edge.map(v=>v[1]))+step);
  for(let y=step/2+Math.max(0,Math.floor(minY/step)-1)*step;y<maxY;y+=step){const offset=step/2+(Math.round(y/step)%2)*step*.5;for(let x=offset+Math.max(0,Math.floor(minX/step)-1)*step;x<maxX;x+=step){if(!ctx.isPointInPath(outline,x,y))continue;const distance=edgeDistance(x,y,edge);dots.push({x,y,offset:x*.047+y*.071,z:distance});sumX+=x;sumY+=y;if(distance>maxD){maxD=distance;ax=x;ay=y;}}}
  const meanX=dots.length?sumX/dots.length:ax,meanY=dots.length?sumY/dots.length:ay;
  const mx=ax*.55+meanX*.45,my=ay*.55+meanY*.45;if(ctx.isPointInPath(outline,mx,my)){ax=mx;ay=my;}
  // All attachment edges share the same reference plane. Interior depth is anatomical, not a layer-number offset.
  const base=0,bulge=Math.min(25,Math.max(3,maxD*(layer.texture==='shell'?.82:layer.texture==='feather'?.27:.57)));
  const zAt=(x:number,y:number)=>base+bulge*Math.sqrt(clamp(edgeDistance(x,y,edge)/(maxD||1)));
  const center:Point=[ax,ay,zAt(ax,ay)];
  for(const d of dots)d.z=base+bulge*Math.sqrt(clamp(d.z/(maxD||1)));
  const outer=edge.map(([x,y]):Point=>[x,y,base]),rings:Point[][]=[];
  // Curved concentric surface contours and radial ribs reproduce the
  // Butterfly's layered parametric wings, with depth at each material point.
  for(let k=1;k<=ringCount;k++){
   const r=k/ringCount;
   rings.push(edge.map(([x,y]):Point=>{const X=ax+(x-ax)*r,Y=ay+(y-ay)*r;return [X,Y,zAt(X,Y)];}));
  }
  const veins:Point[][]=[];
  const stride=quality==='low'?10:quality==='ultra'?5:7;
  for(let i=0;i<edge.length-1;i+=stride)veins.push([center,...rings.map(r=>r[i]!)]);
  const features=layer.detail.flatMap(d=>d.match(/[Mm][^Mm]*/g)||[]).map(d=>samplePath(d,3).map(([x,y]):Point=>[x,y,zAt(x,y)+.8])).filter(a=>a.length>1);
  const fine=(layer.fine||[]).flatMap(d=>d.match(/[Mm][^Mm]*/g)||[]).map(d=>samplePath(d,3.5).map(([x,y]):Point=>[x,y,zAt(x,y)+.45])).filter(a=>a.length>1);
  const external=(layer.external||[]).map(d=>samplePath(d,2.8).map(([x,y]):Point=>[x,y,base+1])).filter(a=>a.length>1);
  const eyes:Point[]=layer.joint==='head'?(model.eyes||[]).filter(([x,y])=>ctx.isPointInPath(outline,x,y)).map(([x,y])=>[x,y,zAt(x,y)+1.8]):[];
  ctx.restore();
  return {layer,outline,detail,dots,edge:outer,rings,veins,features,fine,external,eyes,center,depth:base};
 });
 return {model,surfaces};
}
type Compiled=NonNullable<ReturnType<typeof compileLightAtlas>>;
// Geometry is immutable after compilation and independent of the target canvas.
// Bounded LRU avoids re-sampling every Bezier on each preview or avatar switch.
const geometryCache=new Map<string,Compiled>();
export function cachedLightAtlas(ctx:CanvasRenderingContext2D,id:string,quality:Level){const key=id+':'+quality;const hit=geometryCache.get(key);if(hit){geometryCache.delete(key);geometryCache.set(key,hit);return hit;}const value=compileLightAtlas(ctx,id,quality);if(value){geometryCache.set(key,value);if(geometryCache.size>12)geometryCache.delete(geometryCache.keys().next().value!);}return value;}
export function paintInterval(quality:Level,averageCost:number,adaptive:boolean){return quality==='low'||adaptive?1000/30:averageCost>10?1000/45:1000/60;}
const rgba=(r:number,g:number,b:number,a:number)=>'rgba('+r+','+g+','+b+','+clamp(a)+')';
export function limbMotion(layer:Layer,p:LightPose,index:number){
 if(p.motion===0)return {angle:0,sx:1,sy:1,dx:0,dy:0};
 const f=p.phase,m=p.motion,side=layer.joint.endsWith('L')?-1:1;
 let angle=0,sx=1,sy=1,dx=0,dy=0;
 switch(layer.joint){
  case 'wingL':case 'wingR':angle=side*Math.sin(f*1.7+side*.12)*(.025+.040*p.energy)*m;break;
  case 'tail':angle=Math.sin(f*.87)*(.035+.045*p.energy)*m;break;
  case 'earL':case 'earR':angle=side*(Math.sin(f*.73+side)*.033-p.listen*.05)*m;break;
  case 'head':angle=Math.sin(f*.55)*.016*m;dy=(-p.listen*.8+p.speak*(.35+.65*p.pulse)*Math.sin(f*5))*m;break;
  case 'throat':sx=sy=1+(.035*Math.sin(f*1.4)+p.speak*(.045+.055*p.pulse))*m;break;
  case 'leg':angle=Math.sin(f*.8+index*.95)*.008*m;break;
 }
 return {angle,sx,sy,dx,dy};
}
/** Perspective projection in actual 3D coordinates, with an articulated
 * local hinge and independently curved material surfaces. */
type Parent={pivot:[number,number];index:number};
function localMotion(p:LightPose,joint:Layer['joint'],pivot:[number,number],index:number){
 const [px,py]=pivot,pose=limbMotion({joint} as Layer,p,index),side=joint.endsWith('L')?-1:1;
 const c=Math.cos(pose.angle),si=Math.sin(pose.angle);
 // Hinge is a rigid rotation around the shared attachment plane.
 const hinge=p.motion*(joint==='wingL'||joint==='wingR'?side*(.14+.19*Math.sin(p.phase*1.7+side*.08))*(.7+.5*p.energy):joint==='head'?.085*Math.sin(p.phase*.55):joint==='tail'?.12*Math.sin(p.phase*.87):0);
 const ch=Math.cos(hinge),sh=Math.sin(hinge);
 return ([x,y,z]:Point):Point=>{
  const dx=(x-px)*pose.sx,dy=(y-py)*pose.sy,lx=dx*c-dy*si,ly=dx*si+dy*c;
  return [px+lx*ch+z*sh+pose.dx,py+ly+pose.dy,-lx*sh+z*ch];
 };
}
function projection(p:LightPose,center:[number,number],joint:Layer['joint'],pivot:[number,number],index:number,parent?:Parent){
 const local=localMotion(p,joint,pivot,index),inherit=parent?localMotion(p,'head',parent.pivot,parent.index):null;
 const yaw=.105*Math.sin(p.phase*.47)*p.motion,pitch=.045*Math.cos(p.phase*.61)*p.motion,cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
 return (v:Point):Point=>{
  const [x,y,z]=inherit?inherit(local(v)):local(v),X=x-center[0],Y=y-center[1];
  const tx=X*cy+z*sy,tz=-X*sy+z*cy,ty=Y*cp-tz*sp,depth=Y*sp+tz*cp,scale=650/(650-depth);
  return [center[0]+tx*scale,center[1]+ty*scale,depth];
 };
}
export function projectLightPoint(v:Point,p:LightPose,center:[number,number],joint:Layer['joint'],pivot:[number,number],index:number,parent?:Parent):Point{
 return projection(p,center,joint,pivot,index,parent)(v);
}
export function drawLightAtlas(ctx:CanvasRenderingContext2D,w:number,h:number,dpr:number,compiled:Compiled,p:LightPose,light:boolean,framing:'full'|'close'='full',scene='premium'){
 const {model,surfaces}=compiled;
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.save();
 const headIndex=model.layers.findIndex(l=>l.joint==='head'),head=model.layers[headIndex],parent=head?{pivot:head.pivot,index:headIndex}:undefined;
 const projectedSurfaces=surfaces.map((surface,i)=>{const transform=projection(p,model.center,surface.layer.joint,surface.layer.pivot,i,surface.layer.parent==='head'?parent:undefined);return {surface,i,transform,outer:surface.edge.map(transform)};});
 const cx=framing==='close'&&head?(head.pivot[0]*.65+model.center[0]*.35):model.center[0],cy=framing==='close'&&head?(head.pivot[1]*.65+model.center[1]*.35-12):model.center[1];
 // Stable full-body camera; shrink only when an extended limb approaches a card edge.
 let sx=168,sy=122;
 for(const item of projectedSurfaces)for(const v of item.outer){sx=Math.max(sx,Math.abs(v[0]-cx)+10);sy=Math.max(sy,Math.abs(v[1]-cy)+10);}
 const s=framing==='close'?Math.min(w/342,h/260)*1.42:Math.min(w/(sx*2),h/(sy*2));
 ctx.translate(w/2,h/2);ctx.scale(s,s);ctx.translate(-cx,-cy);
 ctx.lineCap='round';ctx.lineJoin='round';
 const ice=light?'#397dad':'#a9d9f6',amber=light?'#aa481b':'#ffd09a';
 const gain=scene==='clean'?.70:scene==='cinematic'?1.18:1;
 const path=(points:Point[],close=false)=>{if(!points.length)return;ctx.beginPath();ctx.moveTo(points[0]![0],points[0]![1]);for(let j=1;j<points.length;j++)ctx.lineTo(points[j]![0],points[j]![1]);if(close)ctx.closePath();};
 const stroke=(points:Point[],color:string,width:number,close=false)=>{path(points,close);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();};
 const orbit=(front:boolean)=>{
  const points:Point[]=[];for(let i=0;i<=44;i++){const a=(front?0:Math.PI)+i*Math.PI/44;points.push(projectLightPoint([model.center[0]+145*Math.cos(a),model.center[1]+28*Math.sin(a),34*Math.sin(a)],p,model.center,'body',model.center,0));}
  stroke(points,light?rgba(52,119,167,front?.24:.11):rgba(107,181,236,front?.28:.14),.72);
  for(let i=0;i<4;i++){const a=(front?0:Math.PI)+((p.phase*.085+i/4)%1)*Math.PI,[x,y]=projectLightPoint([model.center[0]+145*Math.cos(a),model.center[1]+28*Math.sin(a),34*Math.sin(a)],p,model.center,'body',model.center,0);ctx.beginPath();ctx.arc(x,y,1.12,0,TAU);ctx.fillStyle=i===1?ice:amber;ctx.fill();}
 };
 if(scene!=='clean')orbit(false);
 // Fixed anatomical occlusion avoids limbs jumping in front of the head when yaw changes.
 const order=(model.order??surfaces.map((_,i)=>i)).map(i=>projectedSurfaces[i]!);
 for(const {surface,i,transform,outer} of order){
  const {layer,rings,veins,dots,features,fine,external,eyes,center}=surface;
  const curves=rings.map(r=>r.map(transform)),root=transform(center);
  const far=outer.reduce((a,b)=>Math.hypot(b[0]-root[0],b[1]-root[1])>Math.hypot(a[0]-root[0],a[1]-root[1])?b:a,outer[0]!);
  const gradient=ctx.createLinearGradient(root[0],root[1],far[0],far[1]);
  gradient.addColorStop(0,light?'rgba(255,151,67,.28)':'rgba(255,137,45,.32)');
  gradient.addColorStop(.48,light?'rgba(211,112,48,.16)':'rgba(220,111,45,.20)');
  gradient.addColorStop(1,light?'rgba(99,156,200,.10)':'rgba(139,206,255,.09)');
  // A single visible surface replaces hidden anatomy. Translucency is to the backdrop, not to the bones behind it.
  ctx.save();ctx.globalCompositeOperation='destination-out';ctx.fillStyle='#000';path(outer,true);ctx.fill();ctx.restore();
  path(outer,true);ctx.fillStyle=gradient;ctx.fill();
  ctx.save();path(outer,true);ctx.clip();
  // True surface curves rather than the rectangular grid in the prior version.
  for(let j=0;j<curves.length-1;j++)stroke(curves[j]!,light?rgba(47,115,170,j%2?.19:.29):rgba(119,191,244,(j%2?.13:.24)*gain),.62,true);
  for(let j=0;j<veins.length;j++){
   if(layer.joint==='head'&&j%2===1)continue;
   stroke(veins[j]!.map(transform),light?rgba(45,116,168,layer.joint==='head'?.14:.25):rgba(116,184,238,(layer.joint==='head'?.12:.23)*gain),.62);
   if(j%2===0)stroke([root,outer[Math.min(outer.length-1,j*7)]!],rgba(255,166,80,.19*gain),.62);
  }
  const projected:[Point,number][][]=[[],[],[],[]];
  const wavePhase=p.phase*(1.7+p.think*.9)+i*.34;
  for(const d of dots){const wave=.5+.5*Math.cos(wavePhase-d.offset),band=Math.min(3,Math.floor(wave*4));projected[band]!.push([transform([d.x,d.y,d.z]),wave]);}
  for(let band=0;band<4;band++){
   ctx.beginPath();
   for(const [point] of projected[band]!){const [x,y,z]=point,r=(band===3?1.04:band===2?.82:.57)*Math.max(.75,Math.min(1.3,550/(550-z)));ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,TAU);}
   ctx.fillStyle=light?[rgba(49,115,163,.36),rgba(164,91,49,.58),rgba(193,98,33,.78),rgba(190,81,23,.89)][band]!:[rgba(100,170,234,.40),rgba(212,133,78,.62),rgba(255,182,104,.83),rgba(255,220,175,.96)][band]!;ctx.fill();
  }
  // A coherent traveling light ray follows the radial surface geometry.
  const travel=((p.phase*(.21+.17*p.think)+i*.113)%1)*(outer.length-2),index=Math.floor(travel),mix=travel-index;
  const ray:Point[]=[root,...curves.map(r=>{const a=r[index]!,b=r[index+1]!;return [a[0]+(b[0]-a[0])*mix,a[1]+(b[1]-a[1])*mix,a[2]+(b[2]-a[2])*mix] as Point;})];
  stroke(ray,rgba(255,171,81,.19+.12*p.energy),3.2);stroke(ray,light?rgba(186,78,18,.80):rgba(255,182,91,.87),.95);
  for(let j=0;j<fine.length;j++){stroke(fine[j]!.map(transform),j%3===0?rgba(255,179,99,.32*gain):light?rgba(54,115,160,.40):rgba(147,204,247,.37*gain),.68);}
  // All internal markings are clipped; old paths cannot protrude as stray limbs.
  for(let j=0;j<features.length;j++){const line=features[j]!.map(transform);
   // Flank and forehead stripes are the tiger's defining anatomy, not generic surface decoration.
   const stripe=compiled.model===atlas.tiger&&((layer.joint==='body'&&j>=2)||(layer.joint==='head'&&j>=6&&j<=8));
   if(stripe){stroke(line,light?rgba(152,65,26,.23):rgba(255,170,83,.19),3.8);stroke(line,light?'#ae541e':'#ffbc72',1.55);}
   else{stroke(line,j%3===0?rgba(255,171,85,.17):rgba(124,190,241,.12),2.2);stroke(line,j%3===0?amber:ice,j%3===0?1.15:.79);}
  }
  ctx.restore();
  // Omit the near-part seam where it attaches inside the torso or head.
  ctx.save();
  const attachment=layer.parent==='head'?projectedSurfaces[headIndex]:layer.joint==='leg'||layer.joint==='head'?projectedSurfaces.find(v=>v.surface.layer.joint==='body'):undefined;
  if(attachment&&attachment.i!==i&&(model.order??[]).indexOf(attachment.i)<(model.order??[]).indexOf(i)){ctx.beginPath();ctx.rect(-500,-500,1320,1240);const pts=attachment.outer;ctx.moveTo(pts[0]![0],pts[0]![1]);for(let k=1;k<pts.length;k++)ctx.lineTo(pts[k]![0],pts[k]![1]);ctx.closePath();ctx.clip('evenodd');}
  stroke(outer,light?rgba(61,136,191,.21):rgba(105,184,245,.31*gain),2.1,true);
  stroke(outer,light?rgba(52,114,158,.81):rgba(191,226,255,.91),.88,true);ctx.restore();
  for(const whisker of external)stroke(whisker.map(transform),light?rgba(48,111,154,.77):rgba(192,224,250,.82),.78);
  // Tiny gaze highlights and eyelid motion stay attached to the head.
  for(const eye of eyes){const [ex,ey]=transform(eye),blink=Math.pow(Math.max(0,Math.cos(p.phase*.23+2.4)),48)*p.motion,open=1-.92*blink;const glint=ctx.createRadialGradient(ex,ey,0,ex,ey,5.2);glint.addColorStop(0,rgba(255,197,119,.45*open));glint.addColorStop(1,'rgba(255,155,66,0)');ctx.fillStyle=glint;ctx.beginPath();ctx.arc(ex,ey,5.2,0,TAU);ctx.fill();ctx.save();ctx.translate(ex,ey);ctx.scale(1,Math.max(.12,open));ctx.beginPath();ctx.arc(0,0,1.55+p.listen*.35,0,TAU);ctx.fillStyle=light?'#b54c18':'#ffe5b8';ctx.fill();ctx.restore();}
  // No artificial luminous 'eye' on every paw or wing. Eye highlights are only anatomical.
 }
 if(scene!=='clean')orbit(true);
 const body=projectedSurfaces.find(v=>v.surface.layer.joint==='body');const focus=body?body.transform(body.surface.center):[model.center[0],model.center[1],0],glow=ctx.createRadialGradient(focus[0]!,focus[1]!,0,focus[0]!,focus[1]!,18);
 glow.addColorStop(0,rgba(255,174,90,.16+.13*p.energy+.12*p.pulse));glow.addColorStop(1,'rgba(255,130,37,0)');ctx.fillStyle=glow;ctx.beginPath();ctx.arc(focus[0]!,focus[1]!,18,0,TAU);ctx.fill();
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
 try{const ctx=c.getContext('2d');if(!ctx)return false;const data=cachedLightAtlas(ctx,id,'normal');if(!data)return false;drawLightAtlas(ctx,320,240,1,data,{...lightPose(),motion:0},document.documentElement.dataset.theme==='light');host.append(c);host.dataset.luminousThumbnail='true';return true;}catch{return false;}
}
export function mountLuminousAnimal(host:HTMLElement,id:string,options:KineticOptions){
 if(!Object.hasOwn(atlas,id))return null;
 const canvas=host.ownerDocument.createElement('canvas');canvas.className='hz-luminous-animal';canvas.setAttribute('aria-hidden','true');
 let ctx:CanvasRenderingContext2D|null=null;try{ctx=canvas.getContext('2d',{alpha:true});}catch{}
 if(!ctx)return null;
 let quality:Level=options.quality?.()??'high',data:ReturnType<typeof compileLightAtlas>;try{data=cachedLightAtlas(ctx,id,quality);}catch{return null;}if(!data)return null;
 host.append(canvas);
 let disposed=false,visible=true,lost=false,fault=false,w=0,h=0,dpr=1,last=0,lastPaint=0,p=lightPose(),slowFrames=0,fastFrames=0,adaptive=false,averageCost=0;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const still=()=>reduce.matches||forced.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still';
 const paused=()=>disposed||!visible||lost||fault||document.hidden||host.hidden||options.paused?.()===true||w<2||h<2;
 function fit(){const r=host.getBoundingClientRect(),nw=Math.round(r.width),nh=Math.round(r.height);if(nw<2||nh<2){w=h=0;return;}const nd=Math.max(1,Math.min(quality==='low'?1.25:2,devicePixelRatio||1));if(nw!==w||nh!==h||nd!==dpr){w=nw;h=nh;dpr=nd;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);delete host.dataset.luminousReady;}}
 function paint(){try{drawLightAtlas(ctx!,w,h,dpr,data!,p,document.documentElement.dataset.theme==='light',options.framing?.()??'full',options.scene?.()??'premium');if(host.dataset.luminousReady!=='true')host.dataset.luminousReady='true';return true;}catch{fault=true;delete host.dataset.luminousReady;return false;}}
 const view:View={tick(now){if(paused()||still()){last=0;return false;}const interval=paintInterval(quality,averageCost,adaptive);if(lastPaint&&now-lastPaint<interval-1)return true;const dt=last?(now-last)/1000:0;last=now;lastPaint=lastPaint?Math.max(now-interval,lastPaint+interval):now;p=advanceLight(p,options.state(),dt,options.pulse(),options.intensity(),data!.model.tempo);const begin=performance.now(),ok=paint(),elapsed=performance.now()-begin;averageCost=averageCost?averageCost*.92+elapsed*.08:elapsed;if(averageCost>15){slowFrames++;fastFrames=0;}else if(averageCost<8){fastFrames++;slowFrames=0;}else{slowFrames=0;fastFrames=0;}if(slowFrames>=10)adaptive=true;if(fastFrames>=90)adaptive=false;return ok;}};
 function sync(){if(disposed)return;const next=options.quality?.()??'high';if(next!==quality){quality=next;fault=false;averageCost=0;slowFrames=fastFrames=0;adaptive=false;try{data=cachedLightAtlas(ctx!,id,quality);if(!data)throw Error();}catch{fault=true;delete host.dataset.luminousReady;}}fit();if(paused()){sleep(view);last=lastPaint=0;return;}if(still()){sleep(view);last=lastPaint=0;p={...lightPose(),motion:0};paint();return;}if(!host.dataset.luminousReady&&!paint())return;wake(view);}
 const onResize=()=>{if(fault){fault=false;try{data=cachedLightAtlas(ctx!,id,quality);if(!data)fault=true;}catch{fault=true;}}sync();},ro=typeof ResizeObserver==='function'?new ResizeObserver(onResize):null;ro?.observe(host);
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[entries.length-1]?.isIntersecting??false;sync();}):null;io?.observe(host);
 const theme=new MutationObserver(sync);theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 canvas.addEventListener('contextlost',e=>{e.preventDefault();lost=true;delete host.dataset.luminousReady;sleep(view);});
 canvas.addEventListener('contextrestored',()=>{lost=false;fault=false;try{data=cachedLightAtlas(ctx!,id,quality);}catch{fault=true;}sync();});
 reduce.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',onResize,{passive:true});
 sync();return {sync,dispose(){disposed=true;sleep(view);ro?.disconnect();io?.disconnect();theme.disconnect();reduce.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);document.removeEventListener('visibilitychange',sync);window.removeEventListener('resize',onResize);canvas.remove();delete host.dataset.luminousReady;}};
}
