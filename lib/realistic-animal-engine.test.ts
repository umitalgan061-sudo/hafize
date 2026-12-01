import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {REALISTIC_IDS,animalAddress,realisticMotion,CELL} from '../public/typed/realistic-animal-engine.ts';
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
 it('migrates saved preferences without losing avatar and preserves explicit classic mode',()=>{
  expect(normalize({avatar:'fox',appearance:'luminous'})).toMatchObject({avatar:'fox',appearance:'realistic'});
  for(const appearance of ['realistic','classic'] as const){const prefs={avatar:'fox',rotation:'fixed',intensity:'normal',hero:false,appearance};expect(validateAvatarPreferences(prefs)).toEqual(prefs);expect(normalize(prefs).appearance).toBe(appearance);}
 });
});
