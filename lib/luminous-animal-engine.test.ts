import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {atlas} from '../public/typed/luminous-animal-atlas.ts';
import {lightPose,advanceLight,limbMotion} from '../public/typed/luminous-animal-engine.ts';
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
 it('migrates every rejected media appearance without losing avatar preferences',()=>{
  const old={avatar:'tiger',rotation:'daily',intensity:'high',hero:true,framing:'full',quality:'ultra',scene:'cinematic'};
  for(const appearance of ['photo','footage','3d','luminous'])expect(normalize({...old,appearance})).toEqual({...old,appearance:'luminous'});
  expect(validateAvatarPreferences({...old,appearance:'luminous'})).toEqual({...old,appearance:'luminous'});
  const settings=readFileSync(new URL('../public/typed/animal-avatar-settings.ts',import.meta.url),'utf8');
  expect(settings).toContain('mountLuminousAnimal');expect(settings).not.toContain('mountPhotographicAnimal');expect(settings).not.toContain('/api/preferences/animal-media');
  const backend=readFileSync(new URL('../lib/hafize-platform.ts',import.meta.url),'utf8');expect(backend).not.toContain("segments[1]==='animal-media'");
 });
});
