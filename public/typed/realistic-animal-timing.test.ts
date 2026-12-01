import {describe,it,expect} from 'vitest';
import {createAnimalTiming,dampAnimal} from './realistic-animal-timing.ts';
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
