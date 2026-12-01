import {describe,it,expect} from 'vitest';
import {speciesProfiles,stageMotion,stageLayout} from './realistic-animal-locomotion.ts';
import {rigPose,rigVertices,deformRig} from './realistic-animal-rig.ts';
describe('animal stage choreography',()=>{
 for(const id of Object.keys(speciesProfiles)){
  it(id+' travels and turns without teleporting or leaving the stage',()=>{
   const start=stageMotion(id,0);expect(start).toEqual(stageMotion(id,180));
   expect(stageMotion(id,90,0)).toEqual({x:0,depth:0,heading:0,walk:0,direction:stageMotion(id,90,0).direction,turnRate:0});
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
 it('moves frog only during jumps and holds position between hops',()=>{
  expect(stageMotion('frog',43).x).toBe(0);
  expect(stageMotion('frog',45).x).toBe(28);
  expect(stageMotion('frog',70).x).toBe(28);
  expect(stageMotion('frog',81).x).toBe(-18);
  expect(stageMotion('frog',138).x).toBe(0);
 });
});
