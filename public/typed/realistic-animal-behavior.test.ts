import {describe,it,expect} from 'vitest';
import {gaitCycle,speciesMotion,speciesProfiles} from './realistic-animal-locomotion.ts';
import {RIGS,behaviorAt,rigPose,rigVertices,deformRig} from './realistic-animal-rig.ts';
describe('living rig behavior',()=>{
 const ids=Object.keys(RIGS);
 it('wraps all channels at the 180-second seam and keeps still mode neutral',()=>{
  for(const id of ids){
   expect(rigPose(id,0,'normal')).toEqual(rigPose(id,180,'normal'));
   expect(behaviorAt(id,0)).toEqual(behaviorAt(id,180));
   const still=rigPose(id,53,'still',1,1,1,1,1);
   for(const v of Object.values(still))if(typeof v==='number')expect(Number.isFinite(v)).toBe(true);
   const mesh=rigVertices(id,12),out=deformRig(mesh,still);
   for(let i=0;i<mesh.vertices.length;i++){
    expect(out[i*2]).toBeCloseTo(mesh.vertices[i]!.x,4);
    expect(out[i*2+1]).toBeCloseTo(mesh.vertices[i]!.y,4);
   }
   expect(still.jump).toBe(0);
  }
 });
 it('uses species-specific actions and grounded jump preparation',()=>{
  expect(behaviorAt('tiger',55).call).toBeGreaterThan(.5);
  expect(behaviorAt('tiger',17).rest).toBeGreaterThan(.5);
  expect(behaviorAt('tiger',39).stretch).toBeGreaterThan(.5);
  expect(behaviorAt('frog',43.25).anticipation).toBeGreaterThan(0);
  expect(behaviorAt('frog',43.85).jump).toBeGreaterThan(.8);
  expect(behaviorAt('frog',44.45).landing).toBeGreaterThan(0);
  for(let t=0;t<180;t+=.25)expect(behaviorAt('turtle',t).jump).toBe(0);
 });
 it('tracks nearby pointers on both axes without changing choreography',()=>{
  const left=rigPose('tiger',20,'normal',-1,0,0,-1,1);
  const right=rigPose('tiger',20,'normal',1,0,0,1,1);
  expect(left.yaw).toBeGreaterThan(right.yaw);
  expect(right.pitch).toBeGreaterThan(left.pitch);
  expect(left.rest).toEqual(right.rest);
  expect(left.jump).toEqual(right.jump);
 });
 it('adds species-specific secondary reactions and safe precomputed weights',()=>{
  const turtle=rigPose('turtle',82,'normal',0,0,0,0,0);
  expect(turtle.reach).toBeGreaterThan(0);
  expect(rigPose('tiger',20,'normal',1,0,0,1,1).eyeX).toBeGreaterThan(0);
  expect(rigPose('tiger',20,'normal',1,0,0,1,0).eyeX).toBe(0);
  expect(rigPose('turtle',20,'still',1,1,1,1,1).reach).toBe(0);
  for(const id of ids){
   const mesh=rigVertices(id,40);
   for(const v of mesh.vertices){
    for(const w of [v.torso,v.rear,v.leg,v.jaw,v.nose,v.wingWeight,v.upper,...v.eyes]){
     expect(w).toBeGreaterThanOrEqual(0);expect(w).toBeLessThanOrEqual(1);
    }
   }
  }
 });
 it('distinguishes nine species and maintains smooth stance/swing cycles',()=>{
  expect(Object.keys(speciesProfiles).sort()).toEqual(ids.sort());
  expect(gaitCycle(0)).toEqual(gaitCycle(1));
  expect(gaitCycle(.3).y).toBe(0);
  expect(gaitCycle(.81).y).toBeCloseTo(1,5);
  expect(gaitCycle(.62).x).toBeCloseTo(-1,5);
  for(const id of ids){
   const a=speciesMotion(id,12,1,0,0,1);
   expect(a).toEqual(speciesMotion(id,192,1,0,0,1));
   const still=speciesMotion(id,12,1,0,0,0);
   expect(still.feet.every(f=>Math.abs(f.x)+Math.abs(f.y)===0)).toBe(true);
   expect(still.hover).toBe(0);
   expect(a.feet.length).toBe(RIGS[id]!.feet.length);
  }
  expect(speciesProfiles.turtle!.cadence).toBeLessThan(speciesProfiles.doberman!.cadence);
  expect(speciesProfiles.doberman!.restHip).toBeGreaterThan(speciesProfiles.turtle!.restHip);
 });
 it('keeps every sampled mesh finite and non-inverted at high intensity',()=>{
  for(const id of ids){
   const mesh=rigVertices(id,12),n=mesh.divisions,stride=n+1;
   for(let t=0;t<180;t+=2){
    const out=deformRig(mesh,rigPose(id,t,'high',Math.sin(t),1,1,Math.cos(t),1));
    expect(out.every(Number.isFinite)).toBe(true);
    const area=(a:number,b:number,c:number)=>(out[b*2]!-out[a*2]!)*(out[c*2+1]!-out[a*2+1]!)-(out[b*2+1]!-out[a*2+1]!)*(out[c*2]!-out[a*2]!);
    let min=Infinity;
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
     const a=y*stride+x,b=a+1,c=a+stride,d=c+1;min=Math.min(min,area(a,b,c),area(b,d,c));
    }
    expect(min).toBeGreaterThan(0);
   }
  }
 });
});
