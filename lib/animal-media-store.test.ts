import {describe,it,expect,vi} from 'vitest';
import {animalMedia,getAnimalMedia,sourcePage,licensePage} from '../public/typed/animal-media-catalog.ts';
import {animalMediaUrl,createAnimalMediaStore} from './animal-media-store.ts';
import {validateAvatarPreferences} from './avatar-preferences.ts';
const jpeg=Uint8Array.from([255,216,255,224,1,2,255,217]),webm=Uint8Array.from([0x1a,0x45,0xdf,0xa3,1,2]);
describe('real animal media catalog',()=>{
 it('has all eight actual animal photo sources and seven licensed videos',()=>{
  expect(Object.keys(animalMedia)).toEqual(['vulture','tiger','frog','turtle','british_cat','doberman','owl','fox']);
  expect(Object.values(animalMedia).filter(v=>v.video)).toHaveLength(7);
  for(const media of Object.values(animalMedia))for(const asset of [media.photo,media.video].filter(Boolean)){
   expect(sourcePage(asset!)).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
   expect(licensePage(asset!)).toMatch(/^https:\/\/creativecommons\.org\/(?:licenses\/(?:by|by-sa)\/[234]\.0|publicdomain\/zero\/1\.0)\/$/);
   expect(new URL(animalMediaUrl(asset!)).hostname).toMatch(/^(?:thumb|upload)\.wikimedia\.org$/);
  }
  expect(animalMediaUrl(animalMedia.tiger!.photo)).toBe('https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3f/Walking_tiger_female.jpg/960px-Walking_tiger_female.jpg');
  expect(animalMediaUrl(animalMedia.british_cat!.photo)).toBe('https://upload.wikimedia.org/wikipedia/commons/6/67/British_Shorthair_golden_shaded_cat.jpg');
  expect(getAnimalMedia('__proto__')).toBeUndefined();
 });
 it('migrates old preference records to Living Rig and rejects invalid appearance fields',()=>{
  const base={avatar:'tiger',rotation:'fixed',intensity:'normal',hero:false};
  expect(validateAvatarPreferences(base)).toEqual(base);
  for(const appearance of ['photo','footage','3d'])expect(validateAvatarPreferences({...base,appearance})).toMatchObject({appearance:'realistic'});
  expect(()=>validateAvatarPreferences({...base,appearance:'external-url'})).toThrow('AVATAR_PREFERENCES_INVALID');
 });
});
describe('bounded media proxy',()=>{
 it('shares concurrent loads and returns only verified media types',async()=>{
  const fetcher=vi.fn(async(url:unknown)=>String(url).endsWith('.webm')?new Response(webm,{headers:{'Content-Type':'video/webm'}}):new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}}));
  const store=createAnimalMediaStore(fetcher as typeof fetch);
  const [a,b]=await Promise.all([store.get('tiger','photo'),store.get('tiger','photo')]);
  expect(a.bytes.equals(Buffer.from(jpeg))).toBe(true);expect(a).toBe(b);expect(fetcher).toHaveBeenCalledTimes(1);
  expect((await store.get('tiger','video')).mime).toBe('video/webm');expect(fetcher).toHaveBeenCalledTimes(2);
  for(const [id,kind] of [['__proto__','photo'],['tiger','https://example.org'],['doberman','video']])await expect(store.get(id!,kind!)).rejects.toMatchObject({status:404});
  expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it('rejects HTML and oversized payloads and cools down failed sources',async()=>{
  const fetcher=vi.fn(async()=>new Response('<html>bad</html>',{headers:{'Content-Type':'image/jpeg'}}));
  const store=createAnimalMediaStore(fetcher as typeof fetch);
  await expect(store.get('frog','photo')).rejects.toMatchObject({code:'ANIMAL_MEDIA_UNAVAILABLE'});
  await expect(store.get('frog','photo')).rejects.toMatchObject({code:'ANIMAL_MEDIA_RETRY'});
  expect(fetcher).toHaveBeenCalledTimes(1);
  const huge=createAnimalMediaStore((async()=>new Response(jpeg,{headers:{'Content-Type':'image/jpeg','Content-Length':String(3*1024*1024)}})) as typeof fetch);
  await expect(huge.get('frog','photo')).rejects.toMatchObject({code:'ANIMAL_MEDIA_UNAVAILABLE'});
 });
});
