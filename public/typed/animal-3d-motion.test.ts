import {describe,it,expect} from 'vitest';
import {animal3DHeading,animal3DClipWeights,animal3DClipTime,animal3DTurnActivity,animal3DActionTime,mixAnimalQuat,normalizeAnimalQuat} from './animal-3d-motion.ts';
import {animalActionWindow,rigPose} from './realistic-animal-rig.ts';
describe('future 3D animation mixer inputs',()=>{
 it('completes a full turn in each direction with smooth endpoints and exact loop',()=>{
  expect(animal3DHeading(0)).toBe(animal3DHeading(180));
  expect(animal3DHeading(47)).toBeCloseTo(Math.PI*2,10);
  expect(animal3DHeading(140)).toBe(0);
  expect(animal3DHeading(41,true)).toBe(0);
  expect(Math.abs(animal3DHeading(35.01))).toBeLessThan(.00001);
  expect(Math.abs(animal3DHeading(47)-animal3DHeading(46.99))).toBeLessThan(.00001);
 });
 it('preserves normalized clip weights and gives airborne actions precedence',()=>{
  const w=animal3DClipWeights(['idle','walk','jump'],{walk:1,jump:.7});
  expect(w.jump).toBeCloseTo(.7);expect(w.walk).toBeCloseTo(.3);
  expect(Object.values(w).reduce((a,b)=>a+b,0)).toBeCloseTo(1);
  expect(animal3DClipWeights(['idle','walk'],{jump:1,walk:.4}).idle).toBeCloseTo(.6);
  expect(animal3DClipWeights(['walk'],{walk:1})).toEqual({});
 });
 it('interpolates rotations along the shortest arc and normalizes malformed rotations',()=>{
  const q=mixAnimalQuat([0,0,0,1],[0,1,0,0],.5);
  expect(q[1]).toBeCloseTo(Math.SQRT1_2);expect(q[3]).toBeCloseTo(Math.SQRT1_2);
  expect(mixAnimalQuat([0,0,0,1],[0,0,0,-1],.5)).toEqual([0,0,0,1]);
  expect(normalizeAnimalQuat([NaN,0,0,0])).toEqual([0,0,0,1]);
 });
});

describe('3D motion continuity',()=>{
 it('aligns arbitrary animation lengths with the 180-second life loop',()=>{
  for(const duration of [.73,1.7,2.13,7.9,181]){
   expect(animal3DClipTime(0,duration)).toBe(animal3DClipTime(180,duration));
   expect(animal3DClipTime(180.2,duration)).toBeCloseTo(animal3DClipTime(.2,duration),8);
   for(let t=0;t<180;t+=.137){const c=animal3DClipTime(t,duration);expect(c).toBeGreaterThanOrEqual(0);expect(c).toBeLessThan(duration);}
  }
  expect(animal3DClipTime(20,NaN)).toBe(0);
 });
 it('provides smooth stepping during both full turns, never at rest',()=>{
  for(const [a,b] of [[35,47],[125,140]] as const){
   expect(animal3DTurnActivity(a)).toBe(0);expect(animal3DTurnActivity(b)).toBe(0);
   expect(animal3DTurnActivity((a+b)/2)).toBe(1);
   expect(animal3DTurnActivity(a+.001)).toBeLessThan(.00001);
   expect(animal3DTurnActivity(b-.001)).toBeLessThan(.00001);
  }
  expect(animal3DTurnActivity(41,true)).toBe(0);
 });
});

describe('single-action event synchronization',()=>{
 it('starts, samples and finishes jump clips in the authored event window',()=>{
  const start=108,duration=2.3;
  expect(animalActionWindow('tiger',start,'jump')).toBeNull();
  const mid=animalActionWindow('tiger',start+duration*.5,'jump')!;
  expect(mid.phase).toBeCloseTo(.5);expect(mid.weight).toBeCloseTo(.8);
  expect(animal3DActionTime(start+duration*.5,1.7,mid)).toBeCloseTo(.85);
  expect(animalActionWindow('tiger',start+duration+.01,'jump')).toBeNull();
  expect(rigPose('tiger',start+duration*.5,'normal').actionWindows?.jump).toEqual(mid);
  expect(animalActionWindow('tiger',start+duration*.5+180,'jump')?.phase).toBeCloseTo(mid.phase);
 });
 it('keeps continuous locomotion periodic, but does not restart one-shot clips mid-event',()=>{
  expect(animal3DActionTime(123,1.7,{phase:.9,weight:.7})).toBeCloseTo(1.53);
  expect(animal3DActionTime(123,1.7,{phase:1,weight:0})).toBeCloseTo(1.7);
  expect(animal3DActionTime(180,1.7,null)).toBe(0);
  expect(animal3DActionTime(123,NaN,{phase:.5,weight:1})).toBe(0);
  expect(animalActionWindow('frog',4.9,'jump')?.phase).toBeCloseTo(.5);
 });
});
