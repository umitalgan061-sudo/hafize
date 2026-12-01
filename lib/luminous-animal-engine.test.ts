import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {atlas} from '../public/typed/luminous-animal-atlas.ts';
import {lightPose,advanceLight,limbMotion,projectLightPoint,paintInterval} from '../public/typed/luminous-animal-engine.ts';
import {normalize} from '../public/typed/animal-avatar-art.ts';
import {validateAvatarPreferences} from './avatar-preferences.ts';
describe('luminous atelier',()=>{
 it('provides distinct full body outlines and anatomical articulated surfaces for all species',()=>{
  expect(Object.keys(atlas)).toEqual(['vulture','tiger','frog','turtle','british_cat','doberman','owl','fox']);
  const shapes=new Set<string>();
  for(const model of Object.values(atlas)){
   expect(model.layers.length).toBeGreaterThanOrEqual(5);
   expect(model.layers.some(l=>l.joint==='head')).toBe(true);
   for(const part of model.layers){expect(part.outline).toMatch(/^M.+Z$/);expect(part.detail.length).toBeGreaterThan(0);shapes.add(part.outline);}
  }
  expect(shapes.size).toBe(Object.values(atlas).reduce((s,m)=>s+m.layers.length,0));
  expect(atlas.vulture!.layers.some(l=>l.joint==='wingL')).toBe(true);
  expect(atlas.frog!.layers.some(l=>l.joint==='throat')).toBe(true);
  expect(atlas.turtle!.layers.some(l=>l.texture==='shell')).toBe(true);
 });
 it('smooths four voice states and respects motion-off without losing the silhouette',()=>{
  const drive=(state:string)=>{let p=lightPose();for(let i=0;i<90;i++)p=advanceLight(p,state,1/60,1,'normal',1);return p;};
  expect(drive('listening').listen).toBeGreaterThan(.99);
  expect(drive('thinking').think).toBeGreaterThan(.99);
  expect(drive('speaking').speak).toBeGreaterThan(.99);
  expect(drive('speaking').pulse).toBeGreaterThan(.99);
  const wing=atlas.vulture!.layers[0]!;
  const pose=drive('speaking');expect(limbMotion(wing,pose,0)).not.toEqual(limbMotion(wing,{...pose,motion:0},0));
  expect(limbMotion(wing,{...pose,motion:0},0)).toEqual({angle:0,sx:1,sy:1,dx:0,dy:0});
  expect(advanceLight(lightPose(),'speaking',99,1,'still',1).phase).toBe(0);
 });
 it('migrates legacy media preferences to original realistic animation and retains classic option',()=>{
  const old={avatar:'tiger',rotation:'daily',intensity:'high',hero:true,framing:'full',quality:'ultra',scene:'cinematic'};
  for(const appearance of ['photo','footage','3d','luminous'])expect(normalize({...old,appearance})).toEqual({...old,appearance:'realistic'});
  expect(normalize({...old,appearance:'classic'})).toEqual({...old,appearance:'classic'});
  expect(validateAvatarPreferences({...old,appearance:'luminous'})).toEqual({...old,appearance:'luminous'});
  const settings=readFileSync(new URL('../public/typed/animal-avatar-settings.ts',import.meta.url),'utf8');
  expect(settings).toContain('mountLuminousAnimal');expect(settings).toContain('mountRealisticAnimal');expect(settings).not.toContain('mountPhotographicAnimal');expect(settings).not.toContain('/api/preferences/animal-media');
  const backend=readFileSync(new URL('../lib/hafize-platform.ts',import.meta.url),'utf8');expect(backend).not.toContain("segments[1]==='animal-media'");
 });
});

it('projects a curved surface with real depth and independent wing rotation',()=>{const p={...lightPose(),phase:2.1,energy:.7};const center:[number,number]=[160,120],pivot:[number,number]=[154,111];const near=projectLightPoint([90,80,28],p,center,'wingL',pivot,0),far=projectLightPoint([90,80,0],p,center,'wingL',pivot,0);expect(near[2]).not.toBeCloseTo(far[2]);expect(near.every(Number.isFinite)).toBe(true);expect(projectLightPoint([90,80,0],p,center,'wingR',pivot,0)).not.toEqual(far);const staticPose={...p,motion:0};expect(projectLightPoint([90,80,0],staticPose,center,'wingL',pivot,0)).toEqual([90,80,0]);for(const model of Object.values(atlas)){expect(model.eyes!.length).toBeGreaterThan(0);expect(model.layers.reduce((n,l)=>n+(l.fine?.length||0),0)).toBeGreaterThan(5);}});

it('keeps rigid wing attachment fixed and inherits head motion for ears',()=>{
 const p={...lightPose(),phase:2.3,energy:.83,listen:1,speak:1,pulse:1,motion:1.45};
 const center:[number,number]=[160,120],pivot:[number,number]=[154,111];
 const root:[number,number,number]=[...pivot,0];
 expect(projectLightPoint(root,p,center,'wingL',pivot,0)).toEqual(projectLightPoint(root,p,center,'body',pivot,0));
 const dog=atlas.doberman!,head=dog.layers[6]!,ear=dog.layers[7]!,earRoot:[number,number,number]=[...ear.pivot,0];
 expect(ear.parent).toBe('head');
 expect(projectLightPoint(earRoot,p,dog.center,ear.joint,ear.pivot,7,{pivot:head.pivot,index:6})).toEqual(projectLightPoint(earRoot,p,dog.center,'head',head.pivot,6));
 for(const model of Object.values(atlas))expect([...model.order!].sort((a,b)=>a-b)).toEqual(model.layers.map((_,i)=>i));
 for(const id of ['tiger','doberman','fox','frog','turtle'])expect(atlas[id]!.layers.filter(l=>l.joint==='leg')).toHaveLength(4);
 expect(atlas.vulture!.layers.filter(l=>l.joint==='leg')).toHaveLength(2);
});

 it('uses a bounded adaptive paint budget and sanitizes malformed timing and voice pulse',()=>{
  expect(paintInterval('low',0,false)).toBeCloseTo(1000/30);
  expect(paintInterval('high',3,false)).toBeCloseTo(1000/60);
  expect(paintInterval('high',12,false)).toBeCloseTo(1000/45);
  expect(paintInterval('ultra',18,true)).toBeCloseTo(1000/30);
  const p=advanceLight(lightPose(),'constructor',NaN,NaN,'normal',1);expect(Object.values(p).every(Number.isFinite)).toBe(true);
  expect(advanceLight(lightPose(),'speaking',.1,1,'normal',1).phase).toBeGreaterThan(advanceLight(lightPose(),'speaking',.05,1,'normal',1).phase);
 });
