import {speciesMotion,speciesProfile,stageMotion,plantedFoot,stageDynamics,type SpeciesProfile} from './realistic-animal-locomotion.ts';
/** Single-texture 2.5D animal puppet. Coordinates measured from the approved
 * original atlas at 320x320, not generic whole-image transforms.
 * Each channel is periodic in 180 seconds; interactive overlays are separate.
 */
export const RIG_SIZE=320;
export const RIG_LIFE_SECONDS=180;
type P=readonly [number,number];
type Region=readonly [cx:number,cy:number,rx:number,ry:number];
type Bone={region:Region;pivot:P;strength:number};
type Rig={head:Bone;chest:Region;eyes:readonly Region[];ears:readonly Bone[];tail?:Bone;wings?:readonly Bone[];limbs?:readonly Bone[];feet:readonly P[];breath:number;look:number;wind:number;phase:number;throat?:Region};
const bone=(cx:number,cy:number,rx:number,ry:number,px:number,py:number,strength=1):Bone=>({region:[cx,cy,rx,ry],pivot:[px,py],strength});
export const RIGS:Record<string,Rig>={
 butterfly:{head:bone(160,138,17,24,160,157,.4),chest:[160,174,15,46],eyes:[],ears:[bone(132,102,30,35,155,136),bone(187,102,30,35,165,136)],wings:[bone(80,138,82,87,159,160,-1),bone(240,138,82,87,161,160,1),bone(106,202,62,62,159,166,-.8),bone(214,202,62,62,161,166,.8)],feet:[],breath:30,look:.4,wind:1.1,phase:.2},
 vulture:{head:bone(113,55,36,52,113,112,1),chest:[113,169,53,75],eyes:[[107,44,8,6]],ears:[],wings:[bone(200,190,60,96,151,116,.65)],feet:[[112,281],[168,288]],breath:30,look:.85,wind:1.3,phase:1.1},
 tiger:{head:bone(253,91,54,66,246,149,1),chest:[214,155,60,63],eyes:[[239,76,12,8],[271,76,11,8]],ears:[bone(228,47,19,22,237,60),bone(282,47,17,22,272,62,-1)],tail:bone(38,207,37,47,79,159,1),feet:[[70,274],[154,273],[234,281],[263,276]],breath:36,look:1,wind:.5,phase:.7},
 frog:{head:bone(211,91,66,53,174,146,.7),chest:[166,164,64,51],eyes:[[196,81,19,15],[243,67,12,9]],ears:[],throat:[212,134,38,25],limbs:[bone(112,216,49,45,121,173,.3)],feet:[[42,253],[83,253],[177,258],[244,244]],breath:45,look:.55,wind:.17,phase:2.3},
 turtle:{head:bone(270,145,47,38,223,165,.8),chest:[195,188,57,31],eyes:[[275,134,10,7]],ears:[],limbs:[bone(155,217,54,49,188,181,1),bone(263,212,36,49,242,180,-.6),bone(49,224,39,35,78,200,.4)],feet:[[44,243],[110,262],[280,246]],breath:24,look:.58,wind:.13,phase:1.8},
 british_cat:{head:bone(186,77,64,65,183,129,1),chest:[190,177,58,71],eyes:[[170,72,12,8],[210,72,12,8]],ears:[bone(151,45,20,28,160,62),bone(220,43,19,27,212,61,-1)],tail:bone(111,284,50,22,156,279,1),feet:[[197,294],[228,294]],breath:36,look:.88,wind:1.05,phase:3.2},
 doberman:{head:bone(253,70,39,61,246,125,1),chest:[239,157,43,66],eyes:[[243,61,8,6],[264,61,8,6]],ears:[bone(240,31,12,26,244,50),bone(270,32,12,26,265,50,-1)],tail:bone(99,147,19,13,114,149,.7),feet:[[49,291],[124,290],[227,293],[263,293]],breath:40,look:1,wind:.22,phase:2.5},
 owl:{head:bone(186,79,55,59,183,126,1),chest:[190,159,47,63],eyes:[[170,64,13,11],[207,64,13,11]],ears:[bone(150,36,22,21,167,49),bone(218,35,18,22,207,49,-1)],wings:[bone(118,186,64,94,169,116,.5)],feet:[[172,251],[194,252],[158,285],[220,285]],breath:30,look:1.2,wind:1.25,phase:4.1},
 fox:{head:bone(106,81,49,64,110,137,1),chest:[100,162,42,61],eyes:[[98,74,10,7],[124,73,8,6]],ears:[bone(86,42,17,29,93,64),bone(135,46,18,25,125,67,-1)],tail:bone(239,229,44,70,207,167,1),feet:[[84,291],[110,290],[163,283],[194,292]],breath:36,look:1,wind:1.15,phase:3.8}
};
const TAU=Math.PI*2;
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
const finite=(x:number)=>Number.isFinite(x)?x:0;
const ease=(x:number)=>{const u=clamp(x,0,1);return u*u*(3-2*u);};
const loop=(t:number)=>((finite(t)%180)+180)%180;
function bell(t:number,center:number,radius:number){const d=Math.abs(t-center);return ease(1-Math.min(d,180-d)/radius);}
// Behavior windows are independently eased and return to neutral before the loop seam.
type Action='rest'|'stretch'|'call'|'jump'|'step'|'inspect'|'groom';
type Event=readonly [Action,number,number,number];
const scores:Record<string,readonly Event[]>={
 butterfly:[['inspect',12,5,.7],['jump',30,3,.6],['rest',47,12,.7],['step',69,8,.6],['inspect',95,7,.9],['rest',116,13,.6],['jump',145,4,.7],['step',158,7,.7]],
 vulture:[['inspect',9,6,.8],['rest',24,10,.7],['stretch',43,8,1],['call',63,4,.6],['step',81,7,.6],['groom',103,9,.8],['jump',125,3,.45],['stretch',147,8,.9],['inspect',165,6,.7]],
 tiger:[['rest',11,16,.9],['stretch',35,8,1],['call',53,5,1],['step',72,9,.8],['inspect',91,7,.9],['jump',108,2.3,.8],['groom',123,8,.7],['rest',143,15,.85],['stretch',164,6,.65]],
 frog:[['jump',4,1.8,.65],['jump',8,1.8,.65],['rest',10,11,.9],['call',27,5,.8],['jump',43,1.7,1],['inspect',60,6,.8],['jump',79,1.6,.75],['stretch',95,7,.6],['call',117,5,.9],['jump',136,1.8,.9],['rest',151,12,.7]],
 turtle:[['rest',12,15,.8],['inspect',35,9,.7],['step',54,14,.9],['stretch',77,10,.8],['rest',98,13,.75],['step',121,15,.8],['inspect',144,8,.9],['stretch',162,8,.6]],
 british_cat:[['groom',10,9,.75],['rest',27,14,.8],['stretch',48,8,1],['call',67,4,.65],['jump',84,2.1,.75],['inspect',100,8,.9],['step',118,8,.65],['groom',138,9,.8],['rest',155,13,.75]],
 doberman:[['rest',10,14,.9],['stretch',32,8,.8],['call',51,4,.85],['inspect',66,7,.9],['step',85,10,.8],['jump',106,2.2,.7],['groom',124,7,.55],['rest',142,14,.8],['stretch',163,7,.7]],
 owl:[['inspect',10,8,1],['groom',29,9,.7],['stretch',49,8,1],['call',69,5,.7],['jump',87,3,.45],['step',95,5,.55],['rest',103,13,.6],['inspect',125,8,.95],['stretch',145,8,.8],['groom',165,6,.6]],
 fox:[['rest',12,15,.85],['stretch',34,8,.9],['inspect',52,7,.9],['call',69,4,.65],['jump',86,2,.85],['step',104,9,.75],['groom',124,8,.75],['rest',143,14,.8],['stretch',165,6,.65]]
};
const quint=(x:number)=>{const u=clamp(x,0,1);return u*u*u*(u*(u*6-15)+10);};
export function behaviorAt(id:string,seconds:number){
 const t=loop(seconds);
 const result={rest:0,stretch:0,call:0,jump:0,step:0,inspect:0,groom:0,anticipation:0,landing:0,stride:0};
 for(const [action,start,duration,strength] of (Object.hasOwn(scores,id)?scores[id]!:scores.tiger!)){
  const u=(t-start)/duration;if(u<=0||u>=1)continue;
  const envelope=quint(u/.23)*quint((1-u)/.25)*strength;
  if(action==='jump'){
   const flight=clamp((u-.28)/.43,0,1);
   result.jump=Math.sin(Math.PI*flight)**2*strength;
   result.anticipation=quint(u/.13)*quint((.28-u)/.13)*strength;
   result.landing=quint((u-.71)/.12)*quint((1-u)/.12)*strength;
  }else if(action==='call'){
   result.call=envelope*(.65+.35*Math.sin(u*Math.PI*4)**2);
  }else{
   result[action]=envelope;
   if(action==='step')result.stride=Math.sin(u*Math.PI*8)*envelope;
  }
 }
 return result;
}
/** Individual secondary behavior rhythms; values are animation tuning, not
 * measured biological rates. The neutral artwork is unchanged. */
const lifeProfiles:Record<string,{blink:readonly number[];blinkWidth:number;breath:number;look:number;ear:number;tail:number;sniff:number}>={
 butterfly:{blink:[],blinkWidth:.2,breath:.12,look:.5,ear:1.4,tail:0,sniff:0},
 vulture:{blink:[6,21,37,44,60,76,98,118,141,167],blinkWidth:.17,breath:.8,look:1.2,ear:0,tail:0,sniff:0},
 tiger:{blink:[7,18,31,42,56,61,79,97,111,126,149,163,173],blinkWidth:.23,breath:1.1,look:1,ear:.9,tail:1,sniff:1},
 frog:{blink:[15,32,48,63,85,101,125,144,165],blinkWidth:.25,breath:.65,look:.55,ear:0,tail:0,sniff:0},
 turtle:{blink:[9,28,46,67,81,102,122,145,169],blinkWidth:.42,breath:.35,look:.72,ear:0,tail:0,sniff:0},
 british_cat:{blink:[6,15,33,46,61,78,94,109,121,140,156,171],blinkWidth:.48,breath:.85,look:1,ear:1.3,tail:.85,sniff:.8},
 doberman:{blink:[5,16,26,38,47,62,73,91,106,120,134,149,162,174],blinkWidth:.2,breath:1.2,look:1.05,ear:1.1,tail:1.15,sniff:1.4},
 owl:{blink:[8,24,39,55,72,94,113,128,148,169],blinkWidth:.28,breath:.7,look:1.45,ear:.25,tail:0,sniff:0},
 fox:{blink:[9,20,36,51,64,78,94,108,123,135,151,167],blinkWidth:.24,breath:.9,look:1.1,ear:1.4,tail:1.1,sniff:1.2}
};
export function animalLifeSignals(id:string,seconds:number,activity=0,rest=0){
 const p=Object.hasOwn(lifeProfiles,id)?lifeProfiles[id]!:lifeProfiles.tiger!,t=loop(seconds),a=t/180*TAU;
 const active=clamp(finite(activity),0,1),quiet=clamp(finite(rest),0,1);
 let blink=0;for(const center of p.blink)blink=Math.max(blink,bell(t,center,p.blinkWidth));
 const breath=(Math.sin(a*36+.22*Math.sin(a*3))+.18*Math.sin(a*72+.4))*.022*p.breath*(1+active*.45-quiet*.25);
 const orient=(.75*Math.sin(a*4+.3)+.25*Math.sin(a*9-.4))*p.look;
 return {blink,breath,orient,ear:p.ear,tail:p.tail,sniff:p.sniff};
}
/** Explicit action phase for a single authored event. The clip must follow the
 * event's actual onset and finish, not an unrelated global modulo clock. */
export function animalActionWindow(id:string,seconds:number,action:Action){
 const t=loop(seconds);
 for(const [kind,start,duration,strength] of (Object.hasOwn(scores,id)?scores[id]!:scores.tiger!)){
  if(kind!==action)continue;
  const u=(t-start)/duration;
  if(u<=0||u>=1)continue;
  return {phase:u,weight:quint(u/.18)*quint((1-u)/.20)*strength};
 }
 return null;
}
export type RigPose={yaw:number;pitch:number;roll:number;breath:number;wind:number;balance:number;blink:number;ear:number;tail:number;wing:number;limb:number;throat:number;lift:number;amount:number;phase:number;rest?:number;stretch?:number;jaw?:number;jump?:number;crouch?:number;stride?:number;groom?:number;sniff?:number;settle?:number;eyeX?:number;eyeY?:number;shake?:number;reach?:number;flight?:number;locomotion?:ReturnType<typeof speciesMotion>;travel?:number;hover?:number;stage?:ReturnType<typeof stageMotion>;inertia?:ReturnType<typeof stageDynamics>;airStretch?:number;actionWindows?:Partial<Record<'jump'|'call'|'stretch'|'groom'|'sit', {phase:number;weight:number}|null>>};
export function rigPose(id:string,seconds:number,intensity:string,gaze=0,attention=0,voice=0,gazeY=0,proximity=0,overlay?:{eyeX:number;eyeY:number;amount:number;curiosity?:number;alert?:number}):RigPose{
 const r=Object.hasOwn(RIGS,id)?RIGS[id]!:RIGS.tiger!;
 const t=loop(seconds),a=t/180*TAU,p=r.phase;
 const amount=intensity==='still'?0:overlay?clamp(finite(overlay.amount),0,1.18):intensity==='low'?.55:intensity==='high'?1.18:1;
 const g=clamp(finite(gaze),-1,1),f=clamp(finite(attention),0,1),v=clamp(finite(voice),0,1);
 const b=behaviorAt(id,t),interest=clamp(finite(proximity),0,1);
 const gy=clamp(finite(gazeY),-1,1),follow=interest*(.68+.32*Math.sin(a*3+p)**2);
 const bird=id==='owl'||id==='vulture'||id==='butterfly';
 const mammal=id==='tiger'||id==='british_cat'||id==='doberman'||id==='fox';
 const scan=.62*Math.sin(a*4+p)+.23*Math.sin(a*7-p)+.15*Math.sin(a*11+.4);
 const posture=.7*Math.sin(a*3+p)+.3*Math.sin(a*8-p);
 const stage=stageMotion(id,t,amount),inertia=stageDynamics(id,t,amount);
 const curiosity=clamp(finite(overlay?.curiosity??0),0,1),alert=clamp(finite(overlay?.alert??0),0,1);
 const groundedAttention=(1-b.jump)*(1-b.call*.7)*(1-stage.walk*.65);
 const life=animalLifeSignals(id,t,Math.max(stage.walk,alert*.4),b.rest),blink=life.blink;
 const twitch=bell(t,25+p,1.1)-bell(t,82+p,1.2)+bell(t,144-p,1.4);
 // Small secondary movements follow each animal's posture, not a global wobble.
 const sniff=(mammal?bell(t,18+p,2.6)+bell(t,96-p,2.9):0)*(.65+.35*Math.sin(a*72+p)**2);
 const shake=(mammal||bird?bell(t,61+p,1.1)+bell(t,140-p,1.4):0)*Math.sin(a*132+p);
 const reach=id==='turtle'?b.stretch*.8+b.inspect*.5:id==='frog'?b.inspect*.4:0;
 const flight=bird?b.jump:0;
 const settled=1-.65*b.rest;
 const locomotion=speciesMotion(id,t,Math.max(b.step,stage.walk*(1-b.rest)),b.rest,b.jump,amount);
 // Lead with the head during turning; the torso and feet follow.
 const direction=stage.direction*Math.sign(r.head.region[0]-160||1),blend=clamp(stage.walk*2,0,1);
 const pivot=clamp(stage.turnRate*2,-1,1);
 for(let j=0;j<locomotion.feet.length;j++){
  const foot=locomotion.feet[j]!,contact=r.feet[j]!;
  const lever=clamp((contact[0]-160)/100,-1,1);
  // Outer foot takes a larger arc; inner foot supports the pivot.
  foot.x*=1+(direction-1)*blend;
  const swing=clamp(-foot.y/Math.max(1,speciesProfile(id).stepY),0,1);
  const plant=plantedFoot(id,t,j,amount);
  const lock=plant.weight*(1-b.rest)*.85;
  foot.x=foot.x*(1-lock)+plant.x*lock;
  foot.x+=pivot*lever*(1.5+2.5*swing)*(1-lock*.7);
  foot.y-=Math.abs(pivot*lever)*2*swing;
  foot.y+=plant.y*swing*lock*.35;
 }
 const motionLoad=clamp(stage.walk*.75,0,1);
 const wingPhase=a*36+.6*Math.sin(a*3)+.3*Math.sin(a*7+p);
 const birdFlap=b.jump*(.35+.65*Math.sin(a*144+p)**2);
 return {
  yaw:((scan*.14+life.orient*.08)*settled*(1-follow*.8)-g*(.09+.29*follow)+b.inspect*.12*Math.sin(a*21)-g*curiosity*.08*groundedAttention)*r.look*amount-stage.heading*.20,
  pitch:(Math.sin(a*6+p)*.055+Math.sin(a*9-p)*.024-f*.025+gy*.17*follow-b.stretch*.13+b.groom*.18-b.call*.08+sniff*.045*life.sniff+shake*.055-alert*.05*groundedAttention)*amount,
  roll:(Math.sin(a*5+p)*.035+Math.sin(a*8)*.018+g*.08*follow+b.inspect*.06*Math.sin(a*15)+shake*.075)*amount,
  breath:life.breath*amount,
  wind:(Math.sin(a*5+p)*.62+Math.sin(a*13-p)*.26+Math.sin(a*29+.7)*.12)*r.wind*amount,
  balance:(posture*2.7+b.stride*3)*amount+clamp(stage.turnRate*4,-2,2),blink:Math.max(blink,b.rest*.33*(1-motionLoad),b.groom*.18*(1-motionLoad))*amount,ear:(twitch*.16+Math.sin(a*17+p)*.018+g*follow*.1+b.call*.08+alert*.08*groundedAttention)*amount*life.ear,
  tail:((Math.sin(a*10+p)*.11+Math.sin(a*17-p)*.045)*settled+b.stride*.16+b.stretch*.14+b.jump*.13+(id==='doberman'?follow*Math.sin(a*36)*.18:0))*amount*life.tail-stage.turnRate*.10,
  wing:(id==='butterfly'?(Math.sin(wingPhase)*.5+.5)*.77*(1-b.rest*.88)+b.rest*.30:bell(t,53+p,5)*.10+bell(t,126-p,6)*.08+b.stretch*.35+birdFlap*.3)*amount,
  limb:(Math.sin(a*4+p)*.07+Math.sin(a*9)*.025+b.stride*.28+b.jump*.2)*amount,
  throat:(Math.sin(a*45+p)*.045+v*.025+(id==='frog'?b.call*.24:0))*amount,
  lift:id==='butterfly'?Math.sin(a*12+p)*2.7*amount:0,amount,phase:a,
  rest:b.rest*amount*(1-motionLoad),stretch:b.stretch*amount*(1-motionLoad*.75),jaw:(mammal||bird?b.call*.85:0)*amount,
  jump:b.jump*(id==='frog'?35:bird?17:24)*Math.min(1,amount),crouch:(b.anticipation+b.landing*.65)*amount,
  stride:b.stride*amount,groom:b.groom*amount*(1-motionLoad),
  sniff:(sniff+curiosity*.35*groundedAttention)*amount*life.sniff,settle:b.rest*amount,eyeX:clamp(finite(overlay?.eyeX??g),-1,1)*follow*amount,eyeY:clamp(finite(overlay?.eyeY??gy),-1,1)*follow*amount,shake:shake*amount,reach:(reach+(id==='turtle'||id==='frog'?curiosity*.45*groundedAttention:0))*amount,flight:flight*amount,locomotion,travel:stage.x,hover:locomotion.hover,stage,inertia,airStretch:b.jump*amount*(id==='frog'?1:bird?.5:.7),
  actionWindows:{jump:animalActionWindow(id,t,'jump'),call:animalActionWindow(id,t,'call'),stretch:animalActionWindow(id,t,'stretch'),groom:animalActionWindow(id,t,'groom'),sit:animalActionWindow(id,t,'rest')}
 };
}
function weight(x:number,y:number,r:Region){
 const d=Math.hypot((x-r[0])/r[2],(y-r[1])/r[3]);return ease((1-d)/.62);
}
function rotation(b:Bone,angle:number){const a=angle*b.strength;return {px:b.pivot[0],py:b.pivot[1],s:Math.sin(a),c:Math.cos(a)-1};}
function rotate(x:number,y:number,b:ReturnType<typeof rotation>){const dx=x-b.px,dy=y-b.py;return [dx*b.c-dy*b.s,dx*b.s+dy*b.c] as const;}
/** Precomputed skin weights, independent of renderer. All coordinates in source
 * pixel space. The original source UVs never change between animation frames. */
type Vertex={x:number;y:number;head:number;chest:number;eye:number;eyes:readonly number[];ear:readonly number[];tail:number;wings:readonly number[];limbs:readonly number[];throat:number;anchor:number;edge:number;torso:number;rear:number;leg:number;jaw:number;nose:number;wingWeight:number;upper:number;legWave:number;footWeights:readonly number[];contactFoot:number};
export function rigVertices(id:string,divisions=28){
 const r=Object.hasOwn(RIGS,id)?RIGS[id]!:RIGS.tiger!;const n=Math.max(8,Math.min(40,Math.round(divisions)));
 const vertices:Vertex[]=[];
 for(let iy=0;iy<=n;iy++)for(let ix=0;ix<=n;ix++){
  const x=ix*320/n,y=iy*320/n;
  const anchors=r.feet.map(([px,py])=>weight(x,y,[px,py,25,18]));
  const anchor=Math.max(0,...anchors),contactFoot=anchor>0?anchors.indexOf(anchor):-1;
  const edge=ease(Math.min(x,y,320-x,320-y)/14);
  const eyes=r.eyes.map(e=>weight(x,y,e)),wings=r.wings?.map(b=>weight(x,y,b.region))??[];
  vertices.push({x,y,head:weight(x,y,r.head.region),chest:weight(x,y,r.chest),eye:Math.max(0,...eyes),eyes,ear:r.ears.map(b=>weight(x,y,b.region)),tail:r.tail?weight(x,y,r.tail.region):0,wings,limbs:r.limbs?.map(b=>weight(x,y,b.region))??[],throat:r.throat?weight(x,y,r.throat):0,anchor,edge,
   torso:weight(x,y,[r.chest[0],r.chest[1],Math.max(90,r.chest[2]*1.65),110]),
   rear:weight(x,y,[r.chest[0]<160?225:85,200,100,90]),leg:weight(x,y,[160,251,145,70]),
   jaw:weight(x,y,[r.head.region[0],r.head.region[1]+r.head.region[3]*.43,r.head.region[2]*.68,r.head.region[3]*.42]),
   nose:weight(x,y,[r.head.region[0],r.head.region[1]+r.head.region[3]*.28,r.head.region[2]*.43,r.head.region[3]*.35]),
   wingWeight:Math.max(0,...wings),upper:Math.pow(1-y/320,1.4),legWave:Math.sin(x*.04),footWeights:r.feet.map(([px,py])=>weight(x,y,[px,py-13,30,48])),contactFoot});
 }
 return {rig:r,vertices,divisions:n,species:speciesProfile(id)};
}
export type RigMesh=ReturnType<typeof rigVertices>;
export function deformRig(mesh:RigMesh,p:RigPose,out=new Float32Array(mesh.vertices.length*2)){
 const r=mesh.rig,sp:SpeciesProfile=mesh.species,loc=p.locomotion;
 const headRotation=rotation(r.head,p.roll+p.pitch*.3),ears=r.ears.map(b=>rotation(b,p.ear)),tailRotation=r.tail?rotation(r.tail,p.tail*sp.tail):null,wings=r.wings?.map(b=>rotation(b,p.wing*sp.wing))??[],limbs=r.limbs?.map(b=>rotation(b,p.limb))??[];
 const wingFold=1-Math.cos(p.wing*1.18),wingSin=Math.sin(p.wing),groomWave=Math.sin(p.phase*30)*3;
 const rest=p.rest??0,stretch=p.stretch??0,crouch=p.crouch??0,jaw=p.jaw??0,groom=p.groom??0;
 const grounded=r.feet.length>0;
 const heading=p.stage?.heading??0,turnSin=Math.sin(heading),turnCos=Math.cos(heading)-1;
 for(let i=0;i<mesh.vertices.length;i++){
  const v=mesh.vertices[i]!,{x,y}=v;let dx=0,dy=0;
  const head=rotate(x,y,headRotation);
  dx+=(head[0]+p.yaw*(y-r.head.pivot[1])*.72-p.yaw*(x-r.head.region[0])*.28)*v.head;
  dy+=(head[1]+p.pitch*(r.head.pivot[1]-y)*.8)*v.head;
  dx+=(x-r.chest[0])*p.breath*v.chest;dy+=(y-r.chest[1])*p.breath*v.chest*.5;
  // A narrow vertical contraction at the eyes, not a dark overlay or a new photo.
  for(let j=0;j<r.eyes.length;j++){const eye=r.eyes[j]!,w=v.eyes[j]!;dy+=(eye[1]-y)*Math.min(.82,p.blink*.82)*w;dx+=(p.eyeX??0)*1.8*w*(1-Math.min(1,p.blink));dy+=(p.eyeY??0)*1.2*w*(1-Math.min(1,p.blink));}
  for(let j=0;j<r.ears.length;j++){const d=rotate(x,y,ears[j]!);dx+=d[0]*v.ear[j]!;dy+=d[1]*v.ear[j]!;}
  if(tailRotation){const d=rotate(x,y,tailRotation);dx+=d[0]*v.tail;dy+=d[1]*v.tail;}
  for(let j=0;j<(r.wings?.length??0);j++){
   const b=r.wings![j]!,w=v.wings[j]!;
   if(r.feet.length){const d=rotate(x,y,wings[j]!);dx+=d[0]*w;dy+=d[1]*w;}
   else{
    // Symmetric foreshortening around the thorax; wing tips lift as they close.
    const horizontal=x-b.pivot[0],vertical=y-b.pivot[1],fold=wingFold;
    dx-=horizontal*fold*w;dy+=(-Math.abs(horizontal)*wingSin*.18+vertical*fold*.08)*w;
   }
  }
  for(let j=0;j<(r.limbs?.length??0);j++){const d=rotate(x,y,limbs[j]!);dx+=d[0]*v.limbs[j]!;dy+=d[1]*v.limbs[j]!;}
  if(r.throat){dx+=(x-r.throat[0])*p.throat*v.throat;dy+=(y-r.throat[1]+8)*p.throat*v.throat;}
  // Anatomically localized postures; planted feet remain anchored. The source
  // texture cannot reveal hidden anatomy, so large joint excursions are bounded.
  const {upper,torso,rear}=v;
  // Local perspective cue: deform the torso and head around their anatomical
  // pivots, not a flat spinning billboard or a mirrored image.
  const turnWeight=Math.max(torso,rear*.7,v.head*.85,v.wingWeight*.65);
  dx+=(x-160)*turnCos*.70*turnWeight+turnSin*(y-r.chest[1])*.20*turnWeight;
  dy+=turnSin*(x-r.chest[0])*.10*turnWeight;
  // Neck and shoulder lead, hindquarters lag slightly as weight transfers.
  dx+=turnSin*(v.head*6-torso*2-rear*3);
  dy+=turnSin*(torso-rear)*2;
  const inertia=p.inertia,air=p.airStretch??0;
  // Acceleration leads the upper body, with a lighter counter-motion at the hips.
  dx+=(inertia?.lean??0)*(-4*v.head-3*torso+2*rear);
  dy+=(inertia?.bank??0)*(x-160)*.035*turnWeight;
  dy-=air*5*(v.head*.7+torso*.6);
  dx+=air*(x-r.chest[0])*.025*Math.max(torso,rear,v.leg);
  if(grounded){
   dy+=rest*(sp.restHip*rear+sp.restShoulder*torso)*.75+crouch*12*Math.max(torso,rear);
   dx+=(x-r.chest[0])*stretch*.085*torso+(x-r.chest[0])*stretch*.035*rear;
   dy-=stretch*(v.head*sp.stretchHead+torso*4+rear*sp.stretchHip);
   dy+=(loc?.hip??0)*rear+(loc?.shoulder??0)*torso;
   dy-=(p.flight??0)*4*v.leg;
  }
  dy+=jaw*sp.call*v.jaw;
  dy-=(p.sniff??0)*1.8*v.nose;
  dx+=(p.reach??0)*Math.sign(r.head.region[0]-r.head.pivot[0])*sp.neck*v.head;
  dy-=(p.reach??0)*5*v.head;
  dx+=(p.shake??0)*2.8*v.head;
  dy+=groom*sp.groom*v.head;
  dx+=groom*groomWave*v.head;
  dx+=p.balance*upper+p.wind*(Math.sin(x*.09+y*.048+p.phase*11)*.48+.4)*(v.head*.35+v.chest*.45+v.tail*.9+v.wingWeight*.9);
  dy+=p.lift;
  const movable=(1-v.anchor)*v.edge;
  let footX=0,footY=0,footTotal=0;
  if(loc)for(let j=0;j<loc.feet.length;j++){const w=v.footWeights[j]??0,foot=loc.feet[j]!;footX+=foot.x*w;footY+=foot.y*w;footTotal+=w;}
  // Feet move independently during swing; outside a gait the original anchors
  // remain exactly stationary. Normalize overlap to avoid double displacement.
  const norm=Math.max(1,footTotal);
  const contact=loc?.feet[v.contactFoot],lock=ease((v.anchor-.7)/.29);
  // A planted foot owns its contact patch. Neighbouring swing feet cannot
  // lift it; only the selected foot's local gait displacement is applied.
  const fx=footX/norm*(1-lock)+(contact?.x??0)*lock;
  const fy=footY/norm*(1-lock)+(contact?.y??0)*lock;
  out[i*2]=x+dx*movable+fx*v.edge;out[i*2+1]=y+dy*movable+fy*v.edge;
 }
 // The first area crossing is computed analytically per triangle.
 // This avoids quantized whole-body snapping from the old 7-step search.
 const n=mesh.divisions,stride=n+1,area=(320/n)**2;
 let safe=1;
 const triangle=(i:number,j:number,k:number)=>{
  const a=mesh.vertices[i]!,b=mesh.vertices[j]!,c=mesh.vertices[k]!;
  const ux=b.x-a.x,uy=b.y-a.y,vx=c.x-a.x,vy=c.y-a.y;
  const dx=out[j*2]!-out[i*2]!-ux,dy=out[j*2+1]!-out[i*2+1]!-uy;
  const ex=out[k*2]!-out[i*2]!-vx,ey=out[k*2+1]!-out[i*2+1]!-vy;
  const linear=ux*ey+dx*vy-uy*ex-dy*vx,quadratic=dx*ey-dy*ex;
  safe=Math.min(safe,rigSafeAreaScale(linear/area,quadratic/area));
 };
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const a=y*stride+x,b=a+1,c=a+stride,d=c+1;triangle(a,b,c);triangle(b,d,c);
 }
 if(safe<1)for(let i=0;i<mesh.vertices.length;i++){
  const v=mesh.vertices[i]!;out[i*2]=v.x+(out[i*2]!-v.x)*safe;out[i*2+1]=v.y+(out[i*2+1]!-v.y)*safe;
 }

 return out;
}
export function rigIndices(n:number){const a=new Uint16Array(n*n*6);let k=0;for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*(n+1)+x;a[k++]=i;a[k++]=i+1;a[k++]=i+n+1;a[k++]=i+1;a[k++]=i+n+2;a[k++]=i+n+1;}return a;}

/** Anatomical ground contacts in atlas coordinates. The shadow stays on the
 * ground when the body rises; lifted paws fade continuously rather than pop. */
export function rigGroundContacts(id:string,pose:RigPose){
 const r=Object.hasOwn(RIGS,id)?RIGS[id]!:RIGS.tiger!;
 const lift=Math.max(0,finite(pose.jump??0));
 const air=1-ease(lift/22);
 return r.feet.map(([x,y],index)=>{
  const foot=pose.locomotion?.feet[index];
  const offset=finite(foot?.x??0);
  const raised=Math.max(0,-finite(foot?.y??0));
  return {x:x+offset,y,opacity:clamp(air*(1-ease(raised/9)),0,1),radius:8+(id==='tiger'||id==='doberman'?3:0)+raised*.15+lift*.06};
 });
}

/** Earliest crossing of the 16% minimum signed area. A(t)/A(0) is
 * 1 + linear*t + quadratic*t*t. Protect the entire displacement interval,
 * even when the final area recovers after an intermediate collapse. */
export function rigSafeAreaScale(linear:number,quadratic:number){
 if(!Number.isFinite(linear)||!Number.isFinite(quadratic))return 0;
 const c=.84;
 if(Math.abs(quadratic)<1e-10)return linear < -c?Math.max(0,Math.min(1,-c/linear-1e-6)):1;
 const vertex=-linear/(2*quadratic);
 if(1+linear+quadratic>=.16&&!(quadratic>0&&vertex>0&&vertex<1&&1+linear*vertex+quadratic*vertex*vertex<.16))return 1;
 const disc=linear*linear-4*quadratic*c;
 if(disc<0)return 1;
 // Stable quadratic formula avoids cancellation near the linear case.
 const q=-.5*(linear+(linear>=0?1:-1)*Math.sqrt(disc));
 let first=Infinity;
 for(const root of [q/quadratic,q!==0?c/q:Infinity])if(root>=0&&root<=1)first=Math.min(first,root);
 return Number.isFinite(first)?Math.max(0,first-1e-6):1;
}
