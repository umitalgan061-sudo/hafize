import {describe,it,expect} from 'vitest';
import {createAnimalReaction,animalReactionProfile} from './realistic-animal-timing.ts';
import {rigPose} from './realistic-animal-rig.ts';
import {speciesProfiles} from './realistic-animal-locomotion.ts';
describe('species-specific sensory response',()=>{
 it('responds more slowly in turtles than in foxes',()=>{
  const turtle=createAnimalReaction('turtle'),fox=createAnimalReaction('fox');
  const a=turtle.update(.1,1,0,1,0,0,1),b=fox.update(.1,1,0,1,0,0,1);
  expect(b.eyeX).toBeGreaterThan(a.eyeX);expect(b.x).toBeGreaterThan(a.x);
  expect(animalReactionProfile('owl').neck).toBeGreaterThan(animalReactionProfile('turtle').neck);
 });
 it('notices an approaching pointer, gradually inspects, then releases',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const r=createAnimalReaction(id);let a=r.update(.1,1,0,1,0,0,1);
   expect(a.alert).toBeGreaterThan(0);
   for(let i=0;i<180;i++)a=r.update(1/60,1,0,1,0,0,1);
   expect(a.curiosity).toBeGreaterThan(.8);
   const peak=a.curiosity;
   for(let i=0;i<360;i++)a=r.update(1/60,0,0,0,0,0,1);
   expect(a.curiosity).toBeLessThan(peak*.1);expect(Math.abs(a.x)).toBeLessThan(.02);
  }
 });
 it('sanitizes malformed inputs and still mode suppresses interactive posture',()=>{
  for(const id of Object.keys(speciesProfiles)){
   const r=createAnimalReaction(id);r.reset(NaN);
   expect(Object.values(r.update(.1,NaN,Infinity,NaN,Infinity,NaN,Infinity)).every(Number.isFinite)).toBe(true);
   const p=rigPose(id,7,'still',1,1,1,1,1,{eyeX:1,eyeY:1,amount:1,curiosity:1,alert:1});
   expect(p.amount).toBe(0);expect(p.sniff).toBe(0);expect(p.reach).toBe(0);expect(p.ear).toBe(0);
  }
 });
});
