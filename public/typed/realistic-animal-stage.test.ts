import {describe,it,expect} from 'vitest';
import {speciesProfiles,stageMotion,stageLayout,stageCircuit,plantedFoot,stageDynamics,stanceDuty,gaitCycle} from './realistic-animal-locomotion.ts';
import {rigPose,rigVertices,deformRig,rigGroundContacts,animalLifeSignals,rigSafeAreaScale} from './realistic-animal-rig.ts';
describe('animal stage choreography',()=>{
 for(const id of Object.keys(speciesProfiles)){
  it(id+' travels and turns without teleporting or leaving the stage',()=>{
   const start=stageMotion(id,0);expect(start).toEqual(stageMotion(id,180));
   expect(stageMotion(id,90,0)).toEqual({x:0,depth:0,heading:0,walk:0,direction:0,turnRate:0});
   let maxX=0,maxHeading=0,prev=start;
   for(let i=1;i<=3600;i++){
    const p=stageMotion(id,i/20,1.18);maxX=Math.max(maxX,Math.abs(p.x));maxHeading=Math.max(maxHeading,Math.abs(p.heading));
    expect(Math.abs(p.x-prev.x)).toBeLessThan(12);expect(Math.abs(p.heading-prev.heading)).toBeLessThan(.2);prev=p;
    for(const [w,h] of [[80,80],[320,180],[180,320],[500,500]] as const){
     const g=stageLayout(w,h,false,p,8,35);
     expect(g.x).toBeGreaterThanOrEqual(0);expect(g.y).toBeGreaterThanOrEqual(0);
     expect(g.x+g.size).toBeLessThanOrEqual(w+.001);expect(g.y+g.size).toBeLessThanOrEqual(h+.001);
    }
   }
   expect(maxX).toBeGreaterThan(10);expect(maxHeading).toBeGreaterThan(.2);
   const mesh=rigVertices(id,12);
   for(let t=0;t<180;t+=2)expect(deformRig(mesh,rigPose(id,t,'high',1,1,1,1,1)).every(Number.isFinite)).toBe(true);
  });
 }
 it('traces a full local oval with continuous entry and exit, not a flat sprite spin',()=>{
  for(const [id,start,duration] of [['butterfly',3,8],['tiger',28,7],['turtle',28,6],['british_cat',36,10],['doberman',24,7],['vulture',35,7],['owl',19,8],['fox',27,7]] as const){
   const a=stageCircuit(id,start),b=stageCircuit(id,start+duration);expect(a).toEqual(b);
   let left=0,right=0,depth=0;
   for(let i=0;i<=100;i++){const p=stageCircuit(id,start+duration*i/100);left=Math.min(left,p.x);right=Math.max(right,p.x);depth=Math.max(depth,p.depth);}
   expect(left).toBeLessThan(-10);expect(right).toBeGreaterThan(10);expect(depth).toBeGreaterThan(3);
   const end=stageCircuit(id,start+duration-.001);expect(Math.abs(end.velocity)).toBeLessThan(.01);
  }
 });
 it('uses larger bilateral travel and retains an anatomically bounded pivot',()=>{
  const a=stageMotion('tiger',75);expect(a.x).toBeGreaterThan(40);
  expect(Math.abs(stageMotion('tiger',94,1.18).heading)).toBeLessThanOrEqual(.85);
  const p=rigPose('tiger',76,'normal'),q=rigPose('tiger',76.001,'normal');
  for(let i=0;i<p.locomotion!.feet.length;i++)expect(Math.abs(p.locomotion!.feet[i]!.x-q.locomotion!.feet[i]!.x)).toBeLessThan(.5);
 });
 it('starts moving every species within the first ten seconds',()=>{
  for(const id of Object.keys(speciesProfiles)){
   let distance=0;for(let t=0;t<=10;t+=.1)distance=Math.max(distance,Math.abs(stageMotion(id,t).x));
   expect(distance,id).toBeGreaterThan(10);
  }
 });
 it('uses bounded path-relative stance compensation and smooth swing targets',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const profile=speciesProfiles[id]!;
   for(let j=0;j<profile.phases.length;j++){
    expect(plantedFoot(id,0,j)).toEqual(plantedFoot(id,180,j));
    let previous=plantedFoot(id,2,j);
    for(let i=1;i<=480;i++){
     const p=plantedFoot(id,2+i/60,j);
     expect(Number.isFinite(p.x)&&Number.isFinite(p.y)).toBe(true);
     expect(Math.abs(p.x)).toBeLessThanOrEqual(Math.max(3,profile.stepX*1.6));
     expect(Math.abs(p.x-previous.x)).toBeLessThan(8);
     expect(p.weight).toBeGreaterThanOrEqual(0);expect(p.weight).toBeLessThanOrEqual(1);previous=p;
    }
   }
  }
  const foot=plantedFoot('tiger',4.5,0);
  expect(foot.weight).toBeGreaterThan(0);
  expect(plantedFoot('tiger',4.5,0,0).weight).toBe(0);
  expect(plantedFoot('frog',4.8,0).weight).toBe(0);
 });
 it('uses species-specific support times consistently in gait and path contacts',()=>{
  expect(stanceDuty('turtle')).toBeGreaterThan(stanceDuty('doberman'));
  for(const id of Object.keys(speciesProfiles)){
   const duty=stanceDuty(id),p=speciesProfiles[id]!;
   expect(gaitCycle(duty-.001,duty).contact).toBe(true);
   expect(gaitCycle(duty+.001,duty).contact).toBe(false);
   if(!p.cadence)continue;
   for(let i=0;i<100;i++){const t=i*.097;for(let j=0;j<p.phases.length;j++){
    const expected=gaitCycle(t/180*p.cadence+p.phases[j]!,duty);
    expect(plantedFoot(id,t,j).contact).toBe(expected.contact);
   }}
  }
 });
 it('keeps inertia bounded, periodic and disabled in still mode',()=>{
  for(const id of Object.keys(speciesProfiles)){
   expect(stageDynamics(id,0)).toEqual(stageDynamics(id,180));
   expect(stageDynamics(id,4.2,0)).toEqual({lean:0,bank:0,speed:0});
   let peak=0;for(let t=0;t<180;t+=.1){
    const d=stageDynamics(id,t);peak=Math.max(peak,d.speed);
    for(const n of Object.values(d))expect(Math.abs(n)).toBeLessThanOrEqual(1);
   }
   expect(peak).toBeGreaterThan(.1);
  }
 });
 it('preserves visible roaming even in a square close-up viewport',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const center=stageLayout(200,200,true,stageMotion(id,0));
   let delta=0;
   for(let t=0;t<=10;t+=.1){
    const g=stageLayout(200,200,true,stageMotion(id,t));
    delta=Math.max(delta,Math.abs(g.groundX-center.groundX));
    expect(Math.abs(g.groundX-100)).toBeLessThanOrEqual(15);
   }
   expect(delta,id).toBeGreaterThan(3);
  }
 });
 it('sanitizes unavailable stage dimensions and nonfinite vertical inputs',()=>{
  const p=stageMotion('tiger',5);
  const g=stageLayout(NaN,Infinity,false,p,NaN,Infinity);
  expect(Object.values(g).every(Number.isFinite)).toBe(true);
  expect(g.size).toBe(0);
 });
 it('moves frog only during jumps and holds position between hops',()=>{
  expect(stageMotion('frog',43).x).toBe(0);
  expect(stageMotion('frog',45).x).toBe(28);
  expect(stageMotion('frog',70).x).toBe(28);
  expect(stageMotion('frog',81).x).toBe(-18);
  expect(stageMotion('frog',138).x).toBe(0);
 });
});

describe('natural perspective and ground contact',()=>{
 it('keeps a small continuous perspective change without clipping the full-body stage',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const initial=stageMotion(id,0),base=stageLayout(200,200,false,initial).size;
   const nearer=stageLayout(200,200,false,{...initial,depth:15});
   const further=stageLayout(200,200,false,{...initial,depth:-15});
   expect(nearer.size).toBeGreaterThan(base);expect(further.size).toBeLessThan(base);
   expect(nearer.size/base).toBeLessThan(1.04);expect(further.size/base).toBeGreaterThan(.96);
  }
 });
 it('uses anatomical contacts and smoothly fades raised limbs and airborne shadows',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const pose=rigPose(id,0,'still'),rest=rigGroundContacts(id,pose);
   expect(rest.length).toBe(speciesProfiles[id]!.phases.length);
   expect(rest.every(q=>q.opacity===1)).toBe(true);
   expect(rigGroundContacts(id,{...pose,jump:35}).every(q=>q.opacity===0)).toBe(true);
   if(rest.length){
    const locomotion=pose.locomotion!;
    const first=locomotion.feet[0]!;
    const raised=(height:number)=>rigGroundContacts(id,{...pose,locomotion:{...locomotion,feet:[{...first,y:-height,x:3},...locomotion.feet.slice(1)]}})[0]!;
    expect(raised(3).opacity).toBeLessThan(raised(0).opacity);
    expect(raised(6).opacity).toBeLessThan(raised(3).opacity);
    expect(raised(3).x).toBeCloseTo(rest[0]!.x+3);
    expect(raised(3).y).toBe(rest[0]!.y);
   }
  }
 });
});

describe('species-specific life rhythms',()=>{
 it('keeps every life rhythm periodic and finite even at invalid input',()=>{
  for(const id of Object.keys(speciesProfiles)){
   expect(animalLifeSignals(id,0)).toEqual(animalLifeSignals(id,180));
   expect(animalLifeSignals(id,NaN,NaN,Infinity)).toEqual(animalLifeSignals(id,0));
   for(let t=0;t<180;t+=.5){const a=animalLifeSignals(id,t,1,0);expect(Object.values(a).every(Number.isFinite)).toBe(true);expect(a.blink).toBeGreaterThanOrEqual(0);expect(a.blink).toBeLessThanOrEqual(1);}
  }
 });
 it('uses different blinking, breathing and sensory rhythms for each animal',()=>{
  expect(animalLifeSignals('butterfly',6).blink).toBe(0);
  expect(animalLifeSignals('british_cat',6).blink).toBe(1);
  expect(animalLifeSignals('tiger',7).blink).toBe(1);
  expect(animalLifeSignals('turtle',7).blink).toBe(0);
  expect(animalLifeSignals('doberman',1).sniff).toBeGreaterThan(animalLifeSignals('british_cat',1).sniff);
  expect(Math.abs(animalLifeSignals('tiger',1,1).breath)).toBeGreaterThan(Math.abs(animalLifeSignals('tiger',1,0,1).breath));
  expect(rigPose('tiger',7,'still',1,1,1).blink).toBe(0);
 });
});

describe('continuous anatomical mesh safety',()=>{
 it('limits linear and quadratic collapse before the first crossing, including recovery at the endpoint',()=>{
  expect(rigSafeAreaScale(0,0)).toBe(1);
  expect(rigSafeAreaScale(-2,0)).toBeCloseTo(.42,5);
  expect(rigSafeAreaScale(0,-2)).toBeCloseTo(Math.sqrt(.42),5);
  const recovered=rigSafeAreaScale(-5,5);
  expect(recovered).toBeLessThan(.5);
  expect(1-5*recovered+5*recovered*recovered).toBeGreaterThanOrEqual(.16);
  expect(rigSafeAreaScale(NaN,0)).toBe(0);
 });
 it('maintains positive signed triangle areas under combined high intensity and attention',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const mesh=rigVertices(id,16),n=mesh.divisions,w=n+1,minimum=(320/n)**2*.1599;
   for(const t of [3.8,5.5,19,36,53,79,94,108,132,145,169]){
    const a=deformRig(mesh,rigPose(id,t,'high',1,1,1,1,1,{eyeX:1,eyeY:1,amount:1.18,curiosity:1,alert:1}));
    const area=(i:number,j:number,k:number)=>(a[j*2]!-a[i*2]!)*(a[k*2+1]!-a[i*2+1]!)-(a[j*2+1]!-a[i*2+1]!)*(a[k*2]!-a[i*2]!);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*w+x;expect(area(i,i+1,i+w)).toBeGreaterThanOrEqual(minimum);expect(area(i+1,i+w+1,i+w)).toBeGreaterThanOrEqual(minimum);}
   }
  }
 });
});
