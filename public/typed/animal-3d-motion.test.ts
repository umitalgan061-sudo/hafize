import {describe,it,expect} from 'vitest';
import {animal3DHeading,animal3DClipWeights,mixAnimalQuat,normalizeAnimalQuat} from './animal-3d-motion.ts';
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
