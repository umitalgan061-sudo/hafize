import {describe,it,expect} from 'vitest';
import {validAnimalAsset,loadVerifiedAnimalAsset,APPROVED_ANIMAL_ASSETS,type AnimalAsset} from './animal-3d-assets.ts';
const asset:AnimalAsset={id:'tiger',path:'/avatars/realistic-3d/tiger.glb',sha256:'a'.repeat(64),bytes:24,author:'Test author',source:'https://example.invalid/model',license:'CC-BY-4.0',clips:['idle','walk']};
describe('3D asset admission and loading',()=>{
 it('keeps the renderer opt-in until actual assets are verified',()=>{
  expect(APPROVED_ANIMAL_ASSETS).toEqual([]);
  expect(validAnimalAsset(asset)).toBe(true);
  expect(validAnimalAsset({...asset,path:'https://example.invalid/tiger.glb'})).toBe(false);
  expect(validAnimalAsset({...asset,bytes:16*1024*1024})).toBe(false);
  expect(validAnimalAsset({...asset,sha256:'unknown'})).toBe(false);
  expect(validAnimalAsset({...asset,clips:['idle']})).toBe(false);
 });
 it('rejects invalid manifests before network access',async()=>{
  const request:typeof fetch=async()=>{throw Error('unexpected network request');};
  await expect(loadVerifiedAnimalAsset({...asset,path:'/other.glb'},undefined,request)).rejects.toThrow('ANIMAL_ASSET_MANIFEST');
 });
 it('rejects oversized, truncated and hash-mismatched responses',async()=>{
  const request=(size:number):typeof fetch=>async()=>new Response(new Uint8Array(size));
  await expect(loadVerifiedAnimalAsset(asset,undefined,request(25))).rejects.toThrow('ANIMAL_ASSET_SIZE');
  await expect(loadVerifiedAnimalAsset(asset,undefined,request(23))).rejects.toThrow('ANIMAL_ASSET_SIZE');
  await expect(loadVerifiedAnimalAsset(asset,undefined,request(24))).rejects.toThrow('ANIMAL_ASSET_HASH');
 });
});
