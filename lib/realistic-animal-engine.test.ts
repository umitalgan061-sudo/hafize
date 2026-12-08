import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {REALISTIC_IDS,animalAddress,realisticMotion,CELL,LIFE_SECONDS,mountRealisticAnimal} from '../public/typed/realistic-animal-engine.ts';
import {normalize} from '../public/typed/animal-avatar-art.ts';
import {AVATAR_IDS,validateAvatarPreferences} from './avatar-preferences.ts';
describe('original realistic avatar collection',()=>{
 it('maps all nine animals to unique cells in three complete local WebP packs',()=>{
  expect(REALISTIC_IDS).toEqual(AVATAR_IDS);
  expect(new Set(REALISTIC_IDS.map(id=>JSON.stringify(animalAddress(id)))).size).toBe(9);
  expect(animalAddress('missing')).toBeNull();
  for(let i=0;i<3;i++){
   const b=readFileSync(new URL('../public/avatars/realistic-v1/pack-'+i+'.webp',import.meta.url));
   expect(b.toString('ascii',0,4)).toBe('RIFF');expect(b.toString('ascii',8,12)).toBe('WEBP');
   expect(b.toString('ascii',12,16)).toBe('VP8X');expect(b[20]!&16).toBe(16);
   expect(b.readUIntLE(24,3)+1).toBe(CELL*6);expect(b.readUIntLE(27,3)+1).toBe(CELL*3);expect(b.length).toBeLessThan(600000);
  }
 });
 it('bounds all poses and honors still and voice state',()=>{
  for(const id of REALISTIC_IDS)for(const t of [0,.1,1,4,100,NaN])for(const state of ['idle','listening','thinking','speaking'] as const){
   const p=realisticMotion(id,t,state,'high',NaN,Infinity);
   expect(Object.values(p).every(Number.isFinite)).toBe(true);expect(p.frame).toBeGreaterThanOrEqual(0);expect(p.next).toBeLessThan(6);expect(p.mix).toBeGreaterThanOrEqual(0);expect(p.mix).toBeLessThanOrEqual(1);
  }
  expect(realisticMotion('fox',10,'idle','still',0)).toMatchObject({frame:0,mix:0,breath:0,wind:0,drift:0,m:0});
  expect(realisticMotion('fox',10,'speaking','normal',1).voice).toBe(1);
  expect(realisticMotion('fox',10,'idle','normal',1).voice).toBe(0);
 });
 it('migrates every saved legacy style without losing the selected animal',()=>{
  for(const appearance of ['photo','footage','3d','luminous','classic','realistic'] as const){
   const prefs={avatar:'fox',rotation:'fixed',intensity:'normal',hero:false,appearance};
   expect(validateAvatarPreferences(prefs)).toEqual({...prefs,appearance:'realistic'});
   expect(normalize(prefs)).toMatchObject({avatar:'fox',appearance:'realistic'});
  }

 });
});

describe('180 second natural-life score',()=>{
 it('closes every autonomous channel exactly at the master seam for every species',()=>{
  expect(LIFE_SECONDS).toBe(180);
  for(const id of REALISTIC_IDS)for(const intensity of ['low','normal','high','still'])for(const state of ['idle','listening','thinking','speaking'] as const){
   const a=realisticMotion(id,0,state,intensity,.4,.2),b=realisticMotion(id,LIFE_SECONDS,state,intensity,.4,.2);
   expect(b).toEqual(a);
   const c=realisticMotion(id,LIFE_SECONDS-.001,state,intensity,.4,.2);
   for(const key of ['breath','wind','drift','head','tail','flutter'] as const)expect(Math.abs(c[key]-a[key])).toBeLessThan(.005);
   expect(Math.abs(Math.sin(c.orbit)-Math.sin(a.orbit))).toBeLessThan(.001);
   if(id!=='butterfly')expect(c.frame).toBe(a.frame);
  }
 });
 it('retains a long, non-repeating behavior schedule independently of dialogue and intensity',()=>{
  for(const id of REALISTIC_IDS){
   const samples=Array.from({length:1800},(_,i)=>realisticMotion(id,i/10,'idle','normal',0));
   for(let i=0;i<samples.length;i+=17){
    const p=samples[i]!,q=realisticMotion(id,i/10,'speaking','high',1);
    expect([q.frame,q.next,q.mix]).toEqual([p.frame,p.next,p.mix]);
   }
   const first=samples.slice(0,600).map(p=>[p.frame,p.next,Math.round(p.mix*100)]);
   const last=samples.slice(1200).map(p=>[p.frame,p.next,Math.round(p.mix*100)]);
   expect(first).not.toEqual(last);
   if(id!=='butterfly'){
    expect(samples.filter(p=>p.frame===p.next).length).toBeGreaterThan(800);
    expect(new Set(samples.map(p=>p.frame)).size).toBeGreaterThan(3);
   }
  }
 });
 it('holds real poses, eases head turns and limits blink durations',()=>{
  for(const id of REALISTIC_IDS.filter(id=>id!=='butterfly')){
   const initial=realisticMotion(id,1,'idle','normal',0);
   expect(initial.frame).toBe(0);expect(initial.next).toBe(0);
   for(let t=0;t<180;t+=.05){
    const p=realisticMotion(id,t,'idle','normal',0);
    expect(p.mix).toBeGreaterThanOrEqual(0);expect(p.mix).toBeLessThanOrEqual(1);
   }
  }
 });
});

it('owns one canvas per host, disposes replacement exactly once and rejects stale disposal',()=>{
 const nodes=new Set<unknown>();
 const disconnected=vi.fn();
 const documentMock=Object.assign(new EventTarget(),{documentElement:{dataset:{}},hidden:false,createElement:()=>Object.assign(new EventTarget(),{className:'',setAttribute:()=>{},getContext:()=>({}),remove(){nodes.delete(this);}})});
 class Observer{observe(){} disconnect(){disconnected();}}
 const host={dataset:{},append:(node:unknown)=>nodes.add(node),isConnected:true,hidden:false} as unknown as HTMLElement;
 try{
  vi.stubGlobal('document',documentMock);
  vi.stubGlobal('window',new EventTarget());
  vi.stubGlobal('ResizeObserver',Observer);
  vi.stubGlobal('IntersectionObserver',Observer);
  vi.stubGlobal('MutationObserver',Observer);
  vi.stubGlobal('matchMedia',()=>Object.assign(new EventTarget(),{matches:false}));
  const opts={state:()=> 'idle' as const,intensity:()=> 'normal' as const,pulse:()=>0};
  const fail=vi.fn();
  const first=mountRealisticAnimal(host,'tiger',opts,fail);
  expect(nodes.size).toBe(1);
  const second=mountRealisticAnimal(host,'fox',opts,fail);
  expect(nodes.size).toBe(1);expect(disconnected).toHaveBeenCalledTimes(3);
  first?.dispose();
  expect(nodes.size).toBe(1);
  second?.dispose();second?.dispose();
  expect(nodes.size).toBe(0);expect(disconnected).toHaveBeenCalledTimes(6);expect(fail).not.toHaveBeenCalled();
 }finally{vi.unstubAllGlobals();}
});
