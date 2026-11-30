import {models,fullBodyModels,type Vec,type Joint,type Material,type Part,type AnimalModel} from './kinetic-animal-models.ts';
import {createNaturalRenderer,type Quality,type Scene} from './natural-animal-renderer.ts';
export type Dialogue='idle'|'listening'|'thinking'|'speaking';
export type Intensity='low'|'normal'|'high'|'still';
type Pose={phase:number;energy:number;attention:number;thought:number;speech:number;pulse:number;motion:number};
const TAU=Math.PI*2,clamp=(x:number,a=0,b=1)=>Math.min(b,Math.max(a,x));
const presets:Record<Dialogue,number[]>={idle:[.16,.12,0,0],listening:[.43,.92,0,0],thinking:[.62,.40,1,0],speaking:[.86,.65,0,1]};
export function stepPose(p:Pose,state:Dialogue,dt:number,pulse:number,intensity:Intensity,tempo=1):Pose{
 const t=clamp(dt,0,.05),a=1-Math.exp(-t*7),target=presets[state]||presets.idle;
 const motion=intensity==='still'?0:intensity==='low'?.53:intensity==='high'?1.42:1;
 const approach=(x:number,y:number)=>x+(y-x)*a;
 return {phase:(p.phase+t*(.8+target[0]!*.85)*tempo*motion)%10000,energy:approach(p.energy,target[0]!),attention:approach(p.attention,target[1]!),thought:approach(p.thought,target[2]!),speech:approach(p.speech,target[3]!),pulse:approach(p.pulse,clamp(pulse)),motion};
}
export function initialPose():Pose{return {phase:0,energy:.16,attention:.12,thought:0,speech:0,pulse:0,motion:1};}
export function articulate(v:Vec,joint:Joint,pivot:Vec,p:Pose):Vec{
 const [x,y,z]=v, [px,py,pz]=pivot, m=p.motion, f=p.phase;
 let a=0,b=0,dx=0,dy=0,dz=0,scale=1;
 const side=joint.endsWith('L')?-1:1;
 switch(joint){
  case 'wingL':case 'wingR':b=side*(.16+Math.sin(f*3.1)*(.19+.27*p.energy))*m;a=side*Math.sin(f*3.1+.2)*.13*m;break;
  case 'earL':case 'earR':a=side*(Math.sin(f*1.3+side)*.06-p.attention*.09+Math.pow(Math.max(0,Math.sin(f*.81+side)),18)*.12)*m;break;
  case 'legL':case 'legR':a=side*Math.sin(f*1.4+side)*(.017+.018*p.energy)*m;break;
  case 'rearL':case 'rearR':a=side*Math.sin(f*1.4+side+Math.PI)*(.014+.015*p.energy)*m;break;
  case 'chest':scale=1+Math.sin(f*1.8)*.014*m;dy=-p.speech*.006*m;break;
  case 'head':a=Math.sin(f*.67)*.04*m;dy=-p.attention*.023*m+Math.sin(f*1.3)*.014*m;break;
  case 'jaw':dy=p.speech*(.011+.045*p.pulse+.023*Math.abs(Math.sin(f*9)))*m;a=p.speech*.025*Math.sin(f*8)*m;break;
  case 'throat':scale=1+(.06*Math.sin(f*2)+p.speech*(.07+.13*p.pulse))*m;break;
  case 'eye':{const blink=Math.pow(Math.max(0,Math.cos(f*.82+2.4)),100);return [x,py+(y-py)*(1-.91*blink*m*.68),z];}
  case 'tail':a=Math.sin(f*1.3)*(.10+.09*p.energy)*m;b=Math.sin(f*1.2+.5)*.12*m;break;
 }
 const X=(x-px)*scale,Y=(y-py)*scale,Z=(z-pz)*scale,ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
 return [px+(X*ca-Y*sa)*cb+Z*sb+dx,py+X*sa+Y*ca+dy,pz-(X*ca-Y*sa)*sb+Z*cb+dz];
}
type Mesh={part:Part;vertices:Vec[];faces:{indices:number[];dot:boolean}[]};
export function buildMeshes(model:AnimalModel,quality:Intensity):Mesh[]{
 const cap=quality==='low'?10:quality==='high'?20:14;
 return model.parts.map(part=>{
  const n=Math.min(cap,part.segments),rings=part.rings,vertices:Vec[]=[],faces:Mesh['faces']=[];
  for(const [y,cx,cz,rx,rz] of rings)for(let j=0;j<n;j++){const a=j*TAU/n;vertices.push([cx+rx*Math.cos(a),y,cz+rz*Math.sin(a)]);}
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<n;j++){const next=(j+1)%n;faces.push({indices:[i*n+j,i*n+next,(i+1)*n+next,(i+1)*n+j],dot:(i+j)%3===0});}
  return {part,vertices,faces};
 });
}
export function project(v:Vec,p:Pose,model:AnimalModel):Vec{
 const yaw=Math.sin(p.phase*.64)*model.turn*p.motion,pitch=Math.sin(p.phase*.49)*.065*p.motion;
 const [x,y,z]=v,X=x*Math.cos(yaw)+z*Math.sin(yaw),Z=-x*Math.sin(yaw)+z*Math.cos(yaw);
 const Y=y*Math.cos(pitch)-Z*Math.sin(pitch),depth=y*Math.sin(pitch)+Z*Math.cos(pitch);
 const perspective=3.8/(3.8-depth),breath=Math.sin(p.phase*1.8)*model.breath*.018*p.motion;
 return [X*perspective*(1+breath),Y*perspective*(1+breath)+breath*.6,depth];
}
const area=(v:Vec[])=>v.reduce((s,a,i)=>{const b=v[(i+1)%v.length]!;return s+a[0]*b[1]-b[0]*a[1];},0);
type Face={v:Vec[];depth:number;material:Material;dot:boolean;shade:number;wave:number};
function facesFor(meshes:Mesh[],p:Pose,model:AnimalModel):Face[]{
 const faces:Face[]=[];
 for(const {part,vertices,faces:indices} of meshes){
  const projected=vertices.map(v=>project(articulate(v,part.joint,part.pivot,p),p,model));
  for(const f of indices){
   const v=f.indices.map(i=>projected[i]!);
   if(area(v)>=-.000004)continue;
   const depth=v.reduce((sum,a)=>sum+a[2],0)/4;
   const x=v.reduce((s,a)=>s+a[0],0)/4,y=v.reduce((s,a)=>s+a[1],0)/4;
   const shade=clamp(.44+depth*.55-x*.25-y*.10);
   faces.push({v,depth,material:part.material,dot:f.dot,shade,wave:.5+.5*Math.cos(p.phase*(3+4*p.thought)-y*7+x*4)});
  }
 }
 return faces.sort((a,b)=>a.depth-b.depth);
}
const color=(r:number,g:number,b:number,a=1)=>'rgba('+Math.round(r)+','+Math.round(g)+','+Math.round(b)+','+clamp(a)+')';
function paint(ctx:CanvasRenderingContext2D,w:number,h:number,dpr:number,model:AnimalModel,meshes:Mesh[],p:Pose,light:boolean){
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const scale=Math.min(w/(model.frameWidth??2.65),h/2.12),cx=w/2,cy=h/2;
 const screen=([x,y]:Vec)=>[cx+x*scale,cy+y*scale] as const;
 const trace=(v:Vec[],close=false)=>{const [x,y]=screen(v[0]!);ctx.beginPath();ctx.moveTo(x,y);for(let i=1;i<v.length;i++){const [x,y]=screen(v[i]!);ctx.lineTo(x,y);}if(close)ctx.closePath();};
 const stroke=(v:Vec[],style:string,width:number)=>{trace(v);ctx.strokeStyle=style;ctx.lineWidth=width;ctx.stroke();};
 ctx.lineCap='round';ctx.lineJoin='round';
 function orbit(front:boolean){
  const points=Array.from({length:29},(_,i)=>{const a=(front?0:Math.PI)+i*Math.PI/28;return project([1.15*Math.cos(a),.20*Math.sin(a)+.04,.34*Math.sin(a)],p,model);});
  stroke(points,light?'rgba(34,109,150,.24)':'rgba(110,185,235,.27)',.65);
  for(let i=0;i<3;i++){const a=(front?0:Math.PI)+((p.phase*.12+i/3)%1)*Math.PI,[x,y]=screen(project([1.15*Math.cos(a),.20*Math.sin(a)+.04,.34*Math.sin(a)],p,model));ctx.beginPath();ctx.arc(x,y,1.2,0,TAU);ctx.fillStyle=light?'#ad5427':'#ffb66e';ctx.fill();}
 }
 orbit(false);
 // Render visible facets from back to front; joint boundaries occlude naturally.
 // Fine lattice and luminous nodes follow the same projected anatomical vertices.
 for(const f of facesFor(meshes,p,model)){
  trace(f.v,true);const s=f.shade,eye=f.material==='eye',nose=f.material==='nose',muzzle=f.material==='muzzle',shell=f.material==='shell';
  ctx.fillStyle=eye?(light?'#a64b16':'#ffbd70'):nose?(light?'#794326':'#50372c'):light?color(231+s*15,192+s*27,158+s*44,.93):color(48+s*55+(muzzle?12:0),31+s*28,24+s*19,.92);
  ctx.fill();ctx.lineWidth=eye?.45:.55;
  const warm=f.wave>.77||nose||eye;
  ctx.strokeStyle=warm?(light?color(151,66,26,.54+s*.34):color(255,163+s*42,85+s*47,.37+s*.43)):light?color(45,117,157,.26+s*.23):color(116,183,223,.18+s*.34+(shell?.06:0));
  ctx.stroke();
  if(f.dot&&!eye&&!nose){const [x,y]=screen(f.v[0]!);const bright=f.wave>.75;ctx.beginPath();ctx.arc(x,y,bright?.94:.55,0,TAU);ctx.fillStyle=bright?(light?'#b65820':'#ffd19b'):(light?'rgba(50,119,155,.56)':'rgba(144,203,244,.62)');ctx.fill();}
 }
 for(const d of model.details){
  const v=d.points.map(v=>project(articulate(v,d.joint,d.pivot,p),p,model));
  const warm=d.kind==='warm'||d.kind==='whisker',stripe=d.kind==='stripe';
  stroke(v,stripe?(light?'#8b401d':'#2b2423'):warm?(light?'#ac4d1c':'#ffd09a'):(light?'#4286a6':'#94c6e5'),stripe?2.3:warm?1.05:.85);
  if(stripe)stroke(v,light?'rgba(176,84,30,.68)':'rgba(255,153,70,.65)',.65);
 }
 orbit(true);
}
type View={tick:(now:number)=>boolean};
const views=new Set<View>();
let scheduled=0;
function frame(now:number){scheduled=0;for(const v of [...views])if(!v.tick(now))views.delete(v);if(views.size)scheduled=requestAnimationFrame(frame);}
function wake(view:View){views.add(view);if(!scheduled)scheduled=requestAnimationFrame(frame);}
function sleep(view:View){views.delete(view);if(!views.size&&scheduled){cancelAnimationFrame(scheduled);scheduled=0;}}
export type KineticOptions={state:()=>Dialogue;intensity:()=>Intensity;pulse:()=>number;paused?:()=>boolean;framing?:()=> 'full'|'close';quality?:()=>Quality;scene?:()=>Scene};
export function mountKineticAnimal(host:HTMLElement,id:string,options:KineticOptions){
 let framing=options.framing?.()??'full';let model=(framing==='close'?models:fullBodyModels)[id];if(!model)return null;
 const canvas=host.ownerDocument.createElement('canvas');canvas.className='hz-kinetic-canvas';canvas.setAttribute('aria-hidden','true');
 let ctx:CanvasRenderingContext2D|null=null;
 try{ctx=canvas.getContext('2d',{alpha:true});}catch{}
 if(!ctx)return null;
 const gpuCanvas=host.ownerDocument.createElement('canvas');gpuCanvas.className='hz-natural-canvas';gpuCanvas.setAttribute('aria-hidden','true');
 let renderQuality=options.quality?.()??options.intensity();
 let gpu=createNaturalRenderer(gpuCanvas,id,model,renderQuality);
 host.append(canvas);if(gpu)host.append(gpuCanvas);
 let disposed=false,lost=false,fault=false,visible=true,last=0,w=0,h=0,dpr=1,p=initialPose(),quality:Intensity=options.intensity(),meshes=buildMeshes(model,quality),lastPaint=0;
 const media=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)');
 const still=()=>media.matches||document.documentElement.dataset.reducedMotion==='true'||options.intensity()==='still'||forced.matches;
 const paused=()=>disposed||lost||fault||!visible||document.hidden||host.hidden||options.paused?.()===true||w<2||h<2;
 function fit(){
  const box=host.getBoundingClientRect(),nw=Math.round(box.width),nh=Math.round(box.height);
  if(nw<2||nh<2){w=h=0;return false;}
  const nd=Math.max(1,Math.min(renderQuality==='low'?1.25:renderQuality==='ultra'?2.25:1.75,devicePixelRatio||1));
  if(w!==nw||h!==nh||dpr!==nd){w=nw;h=nh;dpr=nd;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);gpuCanvas.width=canvas.width;gpuCanvas.height=canvas.height;delete host.dataset.kineticReady;delete host.dataset.naturalReady;}
  return true;
 }
 function draw(){try{if(!ctx||!w||!h)return false;const light=document.documentElement.dataset.theme==='light';
 if(gpu&&!forced.matches){try{if(gpu.draw(w,h,p,light,articulate,options.scene?.()??'premium')){if(host.dataset.naturalReady!=='true')host.dataset.naturalReady='true';return true;}}catch{}gpu.dispose();gpu=null;}
 delete host.dataset.naturalReady;paint(ctx,w,h,dpr,model!,meshes,p,light);if(host.dataset.kineticReady!=='true')host.dataset.kineticReady='true';return true;}catch{fault=true;delete host.dataset.kineticReady;return false;}}
 const view:View={tick(now){if(paused()||still()){last=0;return false;}const interval=quality==='high'?1000/45:quality==='low'?1000/24:1000/32;if(lastPaint&&now-lastPaint<interval-1)return true;const dt=last?Math.min(.05,(now-last)/1000):0;last=now;lastPaint=now;p=stepPose(p,options.state(),dt,options.pulse(),quality,model!.tempo);return draw();}};
 function sync(){
  if(disposed)return;
  const next=options.intensity(),nextFrame=options.framing?.()??'full',nextRender=options.quality?.()??next;
  if(nextFrame!==framing){framing=nextFrame;model=(framing==='close'?models:fullBodyModels)[id]!;meshes=buildMeshes(model,next);gpu?.dispose();gpu=createNaturalRenderer(gpuCanvas,id,model,nextRender);if(gpu&&!gpuCanvas.parentNode)host.append(gpuCanvas);renderQuality=nextRender;delete host.dataset.kineticReady;delete host.dataset.naturalReady;}
  if(next!==quality){quality=next;meshes=buildMeshes(model!,quality);}
  if(nextRender!==renderQuality){renderQuality=nextRender;if(gpu){try{gpu.rebuild(renderQuality);}catch{gpu.dispose();gpu=null;delete host.dataset.naturalReady;}}}
  fit();
  if(paused()){sleep(view);last=0;return;}
  if(still()){sleep(view);last=0;p={...initialPose(),motion:0};draw();return;}
  if(!host.dataset.kineticReady&&!host.dataset.naturalReady&&!draw())return;
  wake(view);
 }
 const onResize=()=>{fault=false;sync();};
 const ro=typeof ResizeObserver==='function'?new ResizeObserver(onResize):null;ro?.observe(host);
 const io=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[entries.length-1]?.isIntersecting??false;sync();}):null;io?.observe(host);
 const lostHandler=(event:Event)=>{event.preventDefault();lost=true;delete host.dataset.kineticReady;sleep(view);};
 const restored=()=>{lost=false;fault=false;sync();};
 canvas.addEventListener('contextlost',lostHandler);canvas.addEventListener('contextrestored',restored);
 gpuCanvas.addEventListener('webglcontextlost',event=>{event.preventDefault();gpu?.dispose();gpu=null;delete host.dataset.naturalReady;sync();});
 gpuCanvas.addEventListener('webglcontextrestored',()=>{if(disposed)return;gpu=createNaturalRenderer(gpuCanvas,id,model!,renderQuality);if(gpu&&!gpuCanvas.parentNode)host.append(gpuCanvas);sync();});
 media.addEventListener?.('change',sync);forced.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',onResize,{passive:true});
 const theme=new MutationObserver(sync);theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-reduced-motion']});
 sync();
 return {sync,dispose(){disposed=true;sleep(view);ro?.disconnect();io?.disconnect();theme.disconnect();media.removeEventListener?.('change',sync);forced.removeEventListener?.('change',sync);document.removeEventListener('visibilitychange',sync);window.removeEventListener('resize',onResize);gpu?.dispose();gpu=null;gpuCanvas.remove();canvas.remove();delete host.dataset.kineticReady;delete host.dataset.naturalReady;}};
}
