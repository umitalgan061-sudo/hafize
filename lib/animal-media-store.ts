import {createHash} from 'node:crypto';
import {getAnimalMedia,type MediaAsset} from '../public/typed/animal-media-catalog.ts';
export type MediaKind='photo'|'video';
const MAX_PHOTO=2*1024*1024,MAX_VIDEO=7*1024*1024,MAX_CACHE=28*1024*1024,TTL=6*60*60*1000;
export function animalMediaUrl(asset:MediaAsset){
 const name=asset.file.replaceAll(' ','_'),hash=createHash('md5').update(name).digest('hex'),file=encodeURIComponent(name),path=hash[0]+'/'+hash.slice(0,2)+'/'+file;
 const base='https://upload.wikimedia.org/wikipedia/commons/';
 if(asset.rendition==='original')return base+path;
 if(asset.rendition.endsWith('px'))return 'https://thumb.wikimedia.org/wikipedia/commons/thumb/'+path+'/'+asset.rendition+'-'+file;
 return base+'transcoded/'+path+'/'+file+'.'+asset.rendition+'.vp9.webm';
}
const fail=(code:string,status=503):never=>{throw Object.assign(Error(code),{code,status});};
type Cached={bytes:Buffer;mime:string;until:number;etag:string};
export function createAnimalMediaStore(fetchImpl=globalThis.fetch,now=()=>Date.now()){
 const cache=new Map<string,Cached>(),inFlight=new Map<string,Promise<Cached>>(),failures=new Map<string,number>();let used=0;
 function evict(key:string){const old=cache.get(key);if(old){used-=old.bytes.length;cache.delete(key);}}
 async function download(asset:MediaAsset,kind:MediaKind){
  const max=kind==='photo'?MAX_PHOTO:MAX_VIDEO,mime=kind==='photo'?'image/jpeg':'video/webm';
  const response=await fetchImpl(animalMediaUrl(asset),{redirect:'error',signal:AbortSignal.timeout(18000),headers:{'User-Agent':'HafizeAI/1.0 (https://github.com/umitalgan061-sudo/hafize; animal media; Wikimedia Commons attribution)','Accept':mime}});
  if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()!==mime||!response.body){await response.body?.cancel().catch(()=>{});return fail('ANIMAL_MEDIA_UPSTREAM');}
  const size=Number(response.headers.get('Content-Length')||0);
  if(size>max){await response.body.cancel();return fail('ANIMAL_MEDIA_LIMIT');}
  const reader=response.body.getReader(),chunks:Buffer[]=[];let total=0;
  try{while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>max){await reader.cancel();return fail('ANIMAL_MEDIA_LIMIT');}chunks.push(Buffer.from(part.value));}}finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks,total);
  if(kind==='photo'?!(bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255):!(bytes.length>4&&bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))))return fail('ANIMAL_MEDIA_INVALID');
  return {bytes,mime,until:now()+TTL,etag:'"'+createHash('sha256').update(bytes).digest('hex')+'"'};
 }
 async function get(id:string,kind:string){
  if(kind!=='photo'&&kind!=='video')return fail('ANIMAL_MEDIA_NOT_FOUND',404);
  const asset=getAnimalMedia(id)?.[kind];if(!asset)return fail('ANIMAL_MEDIA_NOT_FOUND',404);
  const key=id+':'+kind,hit=cache.get(key);
  if(hit&&hit.until>now()){cache.delete(key);cache.set(key,hit);return hit;}
  if(hit)evict(key);
  if((failures.get(key)||0)>now())return fail('ANIMAL_MEDIA_RETRY');
  const pending=inFlight.get(key);if(pending)return pending;
  if(inFlight.size>=3)return fail('ANIMAL_MEDIA_BUSY',429);
  const task=download(asset,kind).then(value=>{while(used+value.bytes.length>MAX_CACHE&&cache.size)evict(cache.keys().next().value!);cache.set(key,value);used+=value.bytes.length;failures.delete(key);return value;}).catch(()=>{failures.set(key,now()+60000);return fail('ANIMAL_MEDIA_UNAVAILABLE');}).finally(()=>inFlight.delete(key));
  inFlight.set(key,task);return task;
 }
 return {get};
}
