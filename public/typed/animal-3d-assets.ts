import {inspectAnimalGlb} from '../../lib/animal-glb-admission.ts';
import type {AnimalClip} from './animal-3d-motion.ts';
export type AnimalAsset={id:string;path:string;sha256:string;bytes:number;author:string;source:string;license:'CC0-1.0'|'CC-BY-4.0';clips:readonly AnimalClip[]};
const MAX=15*1024*1024;
const IDS=new Set(['butterfly','vulture','tiger','frog','turtle','british_cat','doberman','owl','fox']);
/** Intentionally empty until the exact model binary and visual review exist. */
export const APPROVED_ANIMAL_ASSETS:readonly AnimalAsset[]=Object.freeze([]);
export function validAnimalAsset(asset:AnimalAsset){
 return IDS.has(asset.id)&&asset.path==='/avatars/realistic-3d/'+asset.id+'.glb'&&/^[a-f0-9]{64}$/.test(asset.sha256)&&Number.isInteger(asset.bytes)&&asset.bytes>0&&asset.bytes<=MAX&&!!asset.author.trim()&&/^https:\/\//.test(asset.source)&&['CC0-1.0','CC-BY-4.0'].includes(asset.license)&&asset.clips.includes('idle')&&asset.clips.includes(asset.id==='butterfly'?'fly':asset.id==='frog'?'jump':'walk');
}
export async function loadVerifiedAnimalAsset(asset:AnimalAsset,signal?:AbortSignal,request=fetch){
 if(!validAnimalAsset(asset))throw Error('ANIMAL_ASSET_MANIFEST');
 const response=await request(asset.path,{signal,redirect:'error',credentials:'same-origin'});
 if(!response.ok||!response.body)throw Error('ANIMAL_ASSET_HTTP');
 const reader=response.body.getReader(),bytes=new Uint8Array(asset.bytes);let offset=0;
 try{
  while(true){
   const chunk=await reader.read();if(chunk.done)break;
   if(offset+chunk.value.length>bytes.length){await reader.cancel();throw Error('ANIMAL_ASSET_SIZE');}
   bytes.set(chunk.value,offset);offset+=chunk.value.length;
  }
 }finally{reader.releaseLock();}
 if(offset!==bytes.length)throw Error('ANIMAL_ASSET_SIZE');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
 if(digest!==asset.sha256)throw Error('ANIMAL_ASSET_HASH');
 const structure=inspectAnimalGlb(bytes,asset.clips);
 if(!structure.accepted)throw Error('ANIMAL_ASSET_'+structure.reason);
 return {bytes,structure,asset};
}
