import {describe,it,expect,vi} from 'vitest';
import {models,type Vec} from '../public/typed/kinetic-animal-models.ts';
import {initialPose,stepPose,articulate,project,buildMeshes,mountKineticAnimal,type Dialogue} from '../public/typed/kinetic-animal-engine.ts';
describe('kinetic animal geometry',()=>{
 it('authors every non-butterfly model with bounded mesh topology and unique anatomy',()=>{
  expect(Object.keys(models)).toEqual(['vulture','tiger','frog','turtle','british_cat','doberman','owl','fox']);
  const counts=new Set<number>();
  for(const model of Object.values(models)){
   const mesh=buildMeshes(model,'normal');counts.add(mesh.reduce((s,m)=>s+m.faces.length,0));
   expect(mesh.length).toBeGreaterThan(7);
   const total=mesh.reduce((s,m)=>s+m.faces.length,0);
   expect(total).toBeLessThan(5000);
   for(const m of mesh){expect(m.vertices.every(v=>v.every(Number.isFinite))).toBe(true);expect(m.faces.every(f=>f.indices.every(i=>i>=0&&i<m.vertices.length))).toBe(true);}
   expect(buildMeshes(model,'low').reduce((s,m)=>s+m.faces.length,0)).toBeLessThan(total);
  }
  expect(counts.size).toBeGreaterThan(4);
 });
 it('smoothly converges on actual voice states with bounded frame deltas',()=>{
  const base=initialPose(),states:Dialogue[]=['idle','listening','thinking','speaking'];
  const result=states.map(state=>{let p=base;for(let i=0;i<120;i++)p=stepPose(p,state,1/60,state==='speaking'?1:0,'normal');return p;});
  expect(result[1]!.attention).toBeGreaterThan(.9);
  expect(result[2]!.thought).toBeGreaterThan(.99);
  expect(result[3]!.speech).toBeGreaterThan(.99);
  expect(result[3]!.pulse).toBeGreaterThan(.99);
  expect(stepPose(base,'speaking',999,1,'high').phase).toBeLessThan(.2);
  expect(stepPose(base,'speaking',1,1,'still').phase).toBe(0);
 });
 it('moves actual joint vertices independently and leaves static mode unmoved',()=>{
  let p=initialPose();for(let i=0;i<90;i++)p=stepPose(p,'speaking',1/30,.9,'normal');
  const vertex:Vec=[.6,.4,.2],pivot:Vec=[.1,.1,.1];
  const wing=articulate(vertex,'wingR',pivot,p),jaw=articulate(vertex,'jaw',pivot,p);
  expect(wing).not.toEqual(jaw);
  expect(jaw[1]).toBeGreaterThan(vertex[1]);
  expect(Math.hypot(...wing.map((x,i)=>x-pivot[i]!))).toBeCloseTo(Math.hypot(...vertex.map((x,i)=>x-pivot[i]!)),8);
  const still=articulate(vertex,'wingR',pivot,{...p,motion:0});
  still.forEach((v,i)=>expect(v).toBeCloseTo(vertex[i]!,9));
  for(const model of Object.values(models))expect(project(vertex,p,model).every(Number.isFinite)).toBe(true);
 });
});
describe('kinetic canvas lifecycle',()=>{
 it('draws every species and shares one RAF loop, recovers from context loss, stops on dispose',()=>{
  const frames=new Map<number,FrameRequestCallback>();let serial=0;
  const listeners=new Map<string,EventListener>();const ctx={setTransform:vi.fn(),clearRect:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),closePath:vi.fn(),stroke:vi.fn(),fill:vi.fn(),arc:vi.fn()};
  const document={hidden:false,documentElement:{dataset:{theme:'dark'}},addEventListener:vi.fn(),removeEventListener:vi.fn()};
  const media={matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()};
  const win={addEventListener:vi.fn(),removeEventListener:vi.fn()};
  const fakeHost=()=>{const events=new Map<string,EventListener>();const canvas={className:'',width:0,height:0,setAttribute:vi.fn(),getContext:()=>ctx,addEventListener:(n:string,f:EventListener)=>events.set(n,f),remove:vi.fn()};return {host:{hidden:false,dataset:{} as Record<string,string>,ownerDocument:{createElement:()=>canvas},append:vi.fn(),getBoundingClientRect:()=>({width:240,height:188})},events,canvas};};
  vi.stubGlobal('document',document);vi.stubGlobal('window',win);vi.stubGlobal('matchMedia',()=>media);vi.stubGlobal('devicePixelRatio',1);
  vi.stubGlobal('MutationObserver',class {observe(){}disconnect(){}});
  vi.stubGlobal('ResizeObserver',undefined);vi.stubGlobal('IntersectionObserver',undefined);
  vi.stubGlobal('requestAnimationFrame',(f:FrameRequestCallback)=>{frames.set(++serial,f);return serial;});vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));
  const mounted:NonNullable<ReturnType<typeof mountKineticAnimal>>[]=[];
  try{
   const holders=Object.keys(models).map(id=>{const h=fakeHost();const renderer=mountKineticAnimal(h.host as unknown as HTMLElement,id,{state:()=> 'speaking',intensity:()=> 'normal',pulse:()=>.5});expect(renderer).not.toBeNull();mounted.push(renderer!);expect(h.host.dataset.kineticReady).toBe('true');return h;});
   expect(ctx.fill.mock.calls.length).toBeGreaterThan(1000);expect(frames.size).toBe(1);
   const h=holders[0]!;h.events.get('contextlost')!({preventDefault(){}} as Event);expect(h.host.dataset.kineticReady).toBeUndefined();
   h.events.get('contextrestored')!({} as Event);expect(h.host.dataset.kineticReady).toBe('true');
   const next=[...frames.values()];frames.clear();next.forEach(f=>f(50));expect(frames.size).toBe(1);
   document.hidden=true;mounted.forEach(v=>v.sync());expect(frames.size).toBe(0);
   document.hidden=false;mounted.forEach(v=>v.sync());expect(frames.size).toBe(1);
  }finally{mounted.forEach(v=>v.dispose());vi.unstubAllGlobals();}
  expect(frames.size).toBe(0);
 });
});
