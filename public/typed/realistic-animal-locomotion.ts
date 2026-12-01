/** Species-specific movement in source pixels, not interchangeable avatar presets.
 * All time-dependent signals use the same periodic 180-second clock. */
export type SpeciesProfile={hip:number;shoulder:number;stepX:number;stepY:number;cadence:number;phases:readonly number[];restHip:number;restShoulder:number;stretchHead:number;stretchHip:number;neck:number;tail:number;wing:number;float:number;travel:number;call:number;groom:number};
export const speciesProfiles:Readonly<Record<string,SpeciesProfile>>={
 butterfly:{hip:0,shoulder:0,stepX:0,stepY:0,cadence:0,phases:[],restHip:0,restShoulder:0,stretchHead:0,stretchHip:0,neck:1,tail:0,wing:1.1,float:5,travel:8,call:0,groom:0},
 vulture:{hip:3,shoulder:5,stepX:3,stepY:5,cadence:96,phases:[0,.5],restHip:5,restShoulder:3,stretchHead:7,stretchHip:0,neck:7,tail:0,wing:1.4,float:0,travel:4,call:3,groom:5},
 tiger:{hip:6,shoulder:7,stepX:8,stepY:6,cadence:126,phases:[.5,0,0,.5],restHip:22,restShoulder:9,stretchHead:9,stretchHip:8,neck:3,tail:1.4,wing:0,float:0,travel:8,call:12,groom:5},
 frog:{hip:3,shoulder:2,stepX:0,stepY:0,cadence:0,phases:[0,0,0,0],restHip:9,restShoulder:5,stretchHead:3,stretchHip:1,neck:2,tail:0,wing:0,float:0,travel:0,call:0,groom:0},
 turtle:{hip:2,shoulder:2,stepX:5,stepY:3,cadence:54,phases:[0,.5,.25],restHip:3,restShoulder:3,stretchHead:5,stretchHip:0,neck:12,tail:0,wing:0,float:0,travel:5,call:0,groom:0},
 british_cat:{hip:4,shoulder:6,stepX:4,stepY:7,cadence:108,phases:[0,.5],restHip:10,restShoulder:10,stretchHead:12,stretchHip:5,neck:3,tail:1.2,wing:0,float:0,travel:4,call:5,groom:9},
 doberman:{hip:5,shoulder:6,stepX:9,stepY:9,cadence:144,phases:[.5,0,0,.5],restHip:24,restShoulder:8,stretchHead:8,stretchHip:5,neck:4,tail:1.5,wing:0,float:0,travel:9,call:8,groom:5},
 owl:{hip:2,shoulder:4,stepX:2,stepY:3,cadence:72,phases:[0,.5,0,.5],restHip:4,restShoulder:3,stretchHead:3,stretchHip:0,neck:4,tail:0,wing:1.4,float:0,travel:3,call:4,groom:6},
 fox:{hip:5,shoulder:5,stepX:7,stepY:7,cadence:132,phases:[0,.5,.5,0],restHip:19,restShoulder:8,stretchHead:8,stretchHip:6,neck:4,tail:1.5,wing:0,float:0,travel:7,call:6,groom:6}
};
export function speciesProfile(id:string){return Object.hasOwn(speciesProfiles,id)?speciesProfiles[id]!:speciesProfiles.tiger!;}
const TAU=Math.PI*2;
const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(v)?v:0));
const ease=(v:number)=>{const u=clamp(v);return u*u*u*(u*(u*6-15)+10);};
/** Slow heavy animals spend longer on support; agile species transfer
 * weight faster. The same duty factor is shared by the gait and contact solver. */
export function stanceDuty(id:string){
 switch(id){
  case 'turtle':return .78;
  case 'vulture':return .71;
  case 'owl':return .70;
  case 'tiger':return .66;
  case 'british_cat':return .65;
  case 'doberman':return .57;
  case 'fox':return .60;
  default:return .62;
 }
}
export function gaitCycle(phase:number,duty=.62){
 const u=Number.isFinite(phase)?((phase%1)+1)%1:0;
 // 62% stance: foot traverses backwards on the ground. Swing is lifted and
 // has zero vertical speed at take-off and landing.
 const stance=clamp(duty,.45,.85);
 if(u<stance)return {x:1-2*ease(u/stance),y:0,contact:true};
 const swing=(u-stance)/(1-stance);
 return {x:-1+2*ease(swing),y:Math.sin(Math.PI*swing)**2,contact:false};
}
export function speciesMotion(id:string,seconds:number,step:number,rest:number,jump:number,amount:number){
 const p=speciesProfile(id),t=((Number.isFinite(seconds)?seconds:0)%180+180)%180,a=t/180*TAU;
 const active=clamp(step)*clamp(amount,0,1.18),resting=clamp(rest),air=clamp(jump);
 const feet=p.phases.map(offset=>{const g=gaitCycle(t/180*p.cadence+offset,stanceDuty(id));return {x:g.x*p.stepX*active||0,y:-g.y*p.stepY*active||0,contact:g.contact};});
 return {feet,hip:Math.sin(a*p.cadence)*p.hip*active||0,shoulder:Math.sin(a*p.cadence+Math.PI)*p.shoulder*active||0,
  travel:Math.sin(a*4)*p.travel*active||0,hover:p.float*(.65*Math.sin(a*12)+.35*Math.sin(a*19))*(1-resting*.9)*clamp(amount,0,1.18)||0,
  airborne:air,wingScale:p.wing};
}

/** Root choreography in source pixels. The heading is a bounded 2.5D pivot,
 * not a fabricated rear view. All keys are continuous with zero end velocity. */
type StageKey=readonly [time:number,x:number,depth:number,heading:number];
const stageScores:Record<string,readonly StageKey[]>={
 butterfly:[[0,0,0,0],[30,0,0,0],[31.5,22,-8,.35],[33,0,0,0],[69,0,0,0],[72,34,-12,.45],[74,-24,-6,-.45],[77,0,0,0],[145,0,0,0],[147,27,-13,.5],[149,0,0,0],[158,0,0,0],[161,-30,-8,-.45],[165,0,0,0],[180,0,0,0]],
 vulture:[[0,0,0,0],[9,0,0,0],[12,0,0,.55],[15,0,0,0],[81,0,0,0],[83,18,2,.30],[85,18,2,-.55],[88,0,0,0],[165,0,0,0],[168,0,0,-.5],[171,0,0,0],[180,0,0,0]],
 tiger:[[0,0,0,0],[72,0,0,0],[75,31,2,.38],[77,31,2,-.52],[81,0,0,0],[91,0,0,0],[94,0,0,-.60],[96,0,0,.38],[98,0,0,0],[180,0,0,0]],
 frog:[[0,0,0,0],[4.504,0,0,0],[5.278,20,0,.25],[8.504,20,0,.25],[9.278,0,0,0],[43.476,0,0,0],[44.207,28,0,.32],[60,28,0,.32],[63,28,0,-.38],[79.448,28,0,-.38],[80.136,-18,0,-.32],[136.504,-18,0,-.32],[137.278,0,0,0],[180,0,0,0]],
 turtle:[[0,0,0,0],[35,0,0,0],[39,0,0,.24],[44,0,0,0],[54,0,0,0],[62,21,1,.22],[68,21,1,.22],[121,21,1,.22],[125,21,1,-.35],[132,-10,2,-.25],[136,0,0,0],[144,0,0,0],[148,0,0,.25],[152,0,0,0],[180,0,0,0]],
 british_cat:[[0,0,0,0],[100,0,0,0],[103,0,0,.60],[105,0,0,-.40],[108,0,0,0],[118,0,0,0],[121,-24,3,-.35],[123,-24,3,.55],[126,0,0,0],[180,0,0,0]],
 doberman:[[0,0,0,0],[66,0,0,0],[69,0,0,-.55],[73,0,0,0],[85,0,0,0],[88,34,4,.35],[91,34,4,-.65],[95,0,0,0],[180,0,0,0]],
 owl:[[0,0,0,0],[10,0,0,0],[13,0,0,.48],[15,0,0,-.48],[18,0,0,0],[95,0,0,0],[97,-14,1,-.28],[98,-14,1,.38],[100,0,0,0],[125,0,0,0],[129,0,0,.55],[133,0,0,0],[180,0,0,0]],
 fox:[[0,0,0,0],[52,0,0,0],[55,0,0,-.55],[59,0,0,0],[104,0,0,0],[107,-30,3,-.38],[109,-30,3,.55],[113,0,0,0],[180,0,0,0]]
};
/** Additional excursions in previously idle periods. One complete oval is
 * a path around the local center, not an unsupported 360-degree body render. */
type Circuit=readonly [start:number,duration:number,radiusX:number,radiusDepth:number,hand:number];
const circuits:Record<string,readonly Circuit[]>={
 butterfly:[[3,8,58,19,1],[83,10,58,20,-1],[132,9,48,16,1]],
 vulture:[[2,6,18,5,1],[35,7,24,7,1],[138,7,28,7,-1]],
 tiger:[[2,8,34,7,1],[28,7,48,10,1],[132,9,48,10,-1]],
 frog:[],
 turtle:[[2,9,16,4,-1],[28,6,19,5,1],[109,11,22,7,-1]],
 british_cat:[[2,7,28,6,-1],[36,10,38,8,1],[128,9,42,10,-1]],
 doberman:[[2,7,36,8,1],[24,7,50,11,1],[133,8,52,12,-1]],
 owl:[[2,7,18,4,-1],[19,8,25,6,1],[136,8,26,6,-1]],
 fox:[[2,8,33,7,-1],[27,7,44,9,1],[134,8,45,10,-1]]
};
export function stageCircuit(id:string,seconds:number){
 const t=((Number.isFinite(seconds)?seconds:0)%180+180)%180;
 for(const [start,duration,rx,ry,hand] of (Object.hasOwn(circuits,id)?circuits[id]!:circuits.tiger!)){
  const u=(t-start)/duration;if(u<=0||u>=1)continue;
  const q=ease(u),phase=TAU*q,s=Math.sin(phase),c=Math.cos(phase);
  const speed=TAU*30*u*u*(1-u)*(1-u)/duration;
  const envelope=Math.sin(Math.PI*u)**2;
  return {x:hand*rx*s,depth:ry*(1-c)*.5,velocity:hand*rx*c*speed,
   heading:hand*.65*s,turnRate:hand*.65*c*speed,walk:envelope};
 }
 return {x:0,depth:0,velocity:0,heading:0,turnRate:0,walk:0};
}
export function stageMotion(id:string,seconds:number,amount=1){
 const t=((Number.isFinite(seconds)?seconds:0)%180+180)%180,m=clamp(amount,0,1.18);
 const keys=Object.hasOwn(stageScores,id)?stageScores[id]!:stageScores.tiger!;
 let i=1;while(i<keys.length-1&&t>keys[i]![0])i++;
 const a=keys[i-1]!,b=keys[i]!,span=b[0]-a[0],u=clamp((t-a[0])/span),q=ease(u),speed=30*u*u*(1-u)*(1-u)/span;
 const dx=b[1]-a[1],dy=b[2]-a[2],dh=b[3]-a[3];
 const circle=stageCircuit(id,t);
 const velocity=dx*speed+circle.velocity,turnRate=dh*speed+circle.turnRate;
 const walk=clamp(Math.abs(velocity)/10+Math.abs(turnRate)*2+circle.walk*.25);
 const range=id==='frog'?1:1.40;
 return {x:(a[1]+dx*q+circle.x)*m*range||0,depth:(a[2]+dy*q+circle.depth)*m||0,heading:clamp((a[3]+dh*q+circle.heading)*m,-.85,.85)||0,walk:walk*m||0,direction:m?clamp(velocity/5,-1,1)||0:0,turnRate:turnRate*m||0};
}
/** Reserve real motion space without clipping the full-body square. Close
 * framing remains a user preference and only uses the available margin. */
export function stageLayout(width:number,height:number,close:boolean,stage:ReturnType<typeof stageMotion>,hover=0,jump=0){
 const w=Math.max(0,Number.isFinite(width)?width:0),h=Math.max(0,Number.isFinite(height)?height:0),base=Math.min(w,h);
 // A small perspective change follows actual forward/backward movement.
 // It is deliberately bounded: the approved silhouette must not pulse.
 const perspective=1+clamp(stage.depth/320,-.045,.045)*.8;
 const size=base*(close?1.08:.73)*perspective,scale=size/320;
 const roomX=Math.max(close?base*.075:0,(w-size)/2-1),roomY=Math.max(close?base*.035:0,(h-size)/2-1);
 // Smooth limiting avoids a hard stop against the viewport edge. Wide stages
 // have more room; close mode retains intentionally cropped framing.
 const limit=(v:number,room:number)=>room>0?room*Math.tanh(v/room):0;
 const x=limit(stage.x*scale,roomX),depth=limit(stage.depth*scale,roomY);
 const lift=Math.max(0,Number.isFinite(jump)?jump:0)*scale*(close?.55:1);
 const safeLift=close?lift:Math.min(lift,Math.max(0,roomY+depth));
 const top=(h-size)/2+depth-safeLift-(Number.isFinite(hover)?hover:0)*scale*(close?.5:1);
 return {size,x:(w-size)/2+x,y:close?top:clamp(top,0,Math.max(0,h-size)),groundX:w/2+x,groundY:(h-size)/2+depth+size*.91,jump:safeLift};
}

/** Compute foot targets from the path at contact time. During stance the
 * root-relative offset cancels root translation; during swing interpolate
 * between the two consecutive contact anchors. Bounded by the visible
 * limb's reach, so a long step never stretches the texture uncontrollably. */
export function plantedFoot(id:string,seconds:number,index:number,amount=1){
 const p=speciesProfile(id),hz=p.cadence/180;
 if(!hz||index<0||index>=p.phases.length)return {x:0,y:0,contact:true,weight:0};
 const t=((Number.isFinite(seconds)?seconds:0)%180+180)%180;
 const phase=t*hz+p.phases[index]!,u=((phase%1)+1)%1;
 const base=t-u/hz,root=stageMotion(id,t,amount);
 const anchor=(time:number)=>stageMotion(id,time,amount);
 const duty=stanceDuty(id),middle=duty*.5;
 const first=anchor(base+middle/hz),next=anchor(base+(1+middle)/hz);
 const contact=u<duty,blend=contact?0:ease((u-duty)/(1-duty));
 const worldX=first.x+(next.x-first.x)*blend,worldY=first.depth+(next.depth-first.depth)*blend;
 const reach=Math.max(3,p.stepX*1.6),limit=(v:number,r:number)=>r*Math.tanh(v/r);
 // When the root is stationary, preserve existing idle foot motions.
 const weight=ease(root.walk*1.4)*ease(Math.abs(root.direction));
 return {x:limit(worldX-root.x,reach)||0,y:limit(worldY-root.depth,Math.max(2,p.stepY*.5))||0,contact,weight};
}

/** Derivatives of the authored root path, with a periodic central sample.
 * Used for small inertial body lean and banking, not arbitrary canvas spins. */
export function stageDynamics(id:string,seconds:number,amount=1){
 const dt=.04,a=stageMotion(id,seconds-dt,amount),b=stageMotion(id,seconds,amount),c=stageMotion(id,seconds+dt,amount);
 const vx=(c.x-a.x)/(2*dt),vz=(c.depth-a.depth)/(2*dt);
 const ax=(c.x-2*b.x+a.x)/(dt*dt);
 const turn=(c.heading-a.heading)/(2*dt);
 return {lean:clamp(ax/90,-1,1)||0,bank:clamp(turn*.7+vz/45,-1,1)||0,speed:clamp(Math.hypot(vx,vz)/55)||0};
}
