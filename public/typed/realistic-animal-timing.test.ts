import {describe,it,expect} from 'vitest';
import {createAnimalTiming,dampAnimal,animalSpring,createAnimalReaction,motionIntensity} from './realistic-animal-timing.ts';
describe('animal timing',()=>{
 it('tracks elapsed time independent of requested frame rate',()=>{
  for(const hz of [30,60,120]){
   const timing=createAnimalTiming();let total=0;
   for(let i=0;i<=hz*10;i++)total+=timing.sample(i*1000/hz)?.dt??0;
   expect(total).toBeCloseTo(10,1);
  }
 });
 it('does not jump after resume or stall',()=>{
  const t=createAnimalTiming();expect(t.sample(0)?.dt).toBe(0);expect(t.sample(10000)?.dt).toBe(.15);
  t.reset();expect(t.sample(20000)?.dt).toBe(0);expect(t.sample(NaN)).toBeNull();
 });
 it('changes frame budget only after sustained load and recovers gradually',()=>{
  const t=createAnimalTiming();
  for(let i=0;i<9;i++)t.record(20);expect(t.fps).toBe(60);
  t.record(20);expect(t.fps).toBe(30);
  for(let i=0;i<50;i++)t.record(1);expect(t.fps).toBe(30);
  for(let i=0;i<100;i++)t.record(1);expect(t.fps).toBe(60);
 });
 it('smooths input consistently across frame rates',()=>{
  const sample=(hz:number)=>{let v=0;for(let i=0;i<hz;i++)v=dampAnimal(v,1,1/hz,2.8);return v;};
  expect(sample(30)).toBeCloseTo(sample(60),10);
  expect(dampAnimal(.25,1,0,2.8)).toBe(.25);
 });
});

describe('natural reaction mixer',()=>{
 it('keeps spring velocity continuous and matches integration across frame rates',()=>{
  const sample=(hz:number)=>{let p=0,v=0;for(let i=0;i<hz;i++){const s=animalSpring(p,v,1,1/hz,4.2);p=s.position;v=s.velocity;}return [p,v];};
  const a=sample(30),b=sample(60);expect(a[0]).toBeCloseTo(b[0]!,10);expect(a[1]).toBeCloseTo(b[1]!,10);
  const r=animalSpring(.4,.5,-1,0,4.2);expect(r.position).toBeCloseTo(.4,10);expect(r.velocity).toBeCloseTo(.5,10);
 });
 it('moves the eyes first, then follows with the neck, without abrupt intensity changes',()=>{
  const mixer=createAnimalReaction();mixer.reset(1);
  const first=mixer.update(1/60,1,-1,1,0,0,motionIntensity('low'));
  expect(first.eyeX).toBeGreaterThan(first.x);expect(first.eyeY).toBeLessThan(first.y);
  expect(first.amount).toBeGreaterThan(.55);expect(first.amount).toBeLessThan(1);
  let last=first;for(let i=0;i<240;i++)last=mixer.update(1/60,1,-1,1,0,0,.55);
  expect(last.x).toBeCloseTo(1,3);expect(last.amount).toBeCloseTo(.55,3);
 });
 it('prioritizes conversation focus over cursor and resets immediately for accessibility',()=>{
  const mixer=createAnimalReaction();
  let state=mixer.update(0,0,0,0,0,0,1);
  for(let i=0;i<360;i++)state=mixer.update(1/60,1,0,1,1,1,1);
  expect(state.x).toBeLessThan(.6);expect(state.voice).toBeCloseTo(1,3);
  mixer.reset(0);state=mixer.update(0,0,0,0,0,0,0);
  expect(state).toEqual({x:0,y:0,eyeX:0,eyeY:0,interest:0,voice:0,focus:0,amount:0,curiosity:0,alert:0});
 });
});
