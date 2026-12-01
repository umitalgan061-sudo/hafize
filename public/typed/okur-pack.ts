// Okur v1.0 by Ahmet Hakan Beşel: code Apache-2.0, weights CC BY 4.0.
// Fixed upstream browser export; see THIRD_PARTY_NOTICES.md.
const base='https://huggingface.co/spaces/ahakan/okur-tts/resolve/4556cb4/models/';
const cacheName='hafize-okur-v1';
export const okurFiles=[
  ['text.6a21984ac693.onnx',5114579],
  ['sample.3c2a91ee5faa.onnx',10987695],
  ['decoder.8f42fa31155e.onnx',7102508],
  ['frontend.1f03663afe58.wasm',1284903]
] as const;
const files=okurFiles;
export const okurPack={key:'tr-okur-v1',name:'Okur Türkçe · 48 kHz',lang:'tr_TR',family:'tr',langName:'Türkçe',country:'Türkiye',quality:'medium',speakers:1,size:files.reduce((n,f)=>n+f[1],0),path:'okur-v1',url:base+files[0][0],configUrl:'https://huggingface.co/spaces/ahakan/okur-tts/resolve/4556cb4/models.json',source:'ahakan/okur-tts',license:'CC BY 4.0 · kod Apache-2.0'};
export async function verifyOkurAsset(path:string,size:number,bytes:ArrayBuffer){
  if(bytes.byteLength!==size)throw Error('VOICE_DOWNLOAD_INCOMPLETE');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(!hash.startsWith(path.split('.')[1]??'!'))throw Error('VOICE_ASSET_INTEGRITY');
}
export async function okurDownloaded():Promise<boolean>{
  if(typeof caches==='undefined')return false;
  try{const c=await caches.open(cacheName);return (await Promise.all(files.map(async ([p,size])=>Number((await c.match(base+p))?.headers.get('content-length'))===size))).every(Boolean);}catch{return false;}
}
export async function downloadOkur(progress:(value:number)=>void,signal?:AbortSignal){
  const c=await caches.open(cacheName);let total=0;
  for(const [path,size] of files){
    signal?.throwIfAborted();
    const url=base+path,hit=await c.match(url);
    if(hit){try{await verifyOkurAsset(path,size,await hit.arrayBuffer());total+=size;progress(total/okurPack.size);continue;}catch{await c.delete(url);}}
    const res=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!res.ok||!res.body)throw Error('VOICE_DOWNLOAD_FAILED');
    const reader=res.body.getReader();const bytes=new Uint8Array(size);let length=0;
    try{for(;;){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break;
      if(length+value.byteLength>size)throw Error('VOICE_DOWNLOAD_INCOMPLETE');
      bytes.set(value,length);length+=value.byteLength;progress(Math.min(.99,(total+length)/okurPack.size));
    }}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    if(length!==size)throw Error('VOICE_DOWNLOAD_INCOMPLETE');
    await verifyOkurAsset(path,size,bytes.buffer);signal?.throwIfAborted();
    await c.put(url,new Response(bytes,{headers:{'content-length':String(size)}}));total+=size;
  }
  signal?.throwIfAborted();progress(1);
}
type Audio={pcm:Float32Array;sampleRate:number};
type Pending={resolve:(a:Audio)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>};
let worker:Worker|undefined,sequence=0,initialization:Promise<void>|undefined;
const tasks=new Map<number,Pending>();
function reset(){
  worker?.terminate();worker=undefined;initialization=undefined;
  for(const t of tasks.values()){clearTimeout(t.timer);t.reject(Error('VOICE_ENGINE_STOPPED'));}tasks.clear();
}
function send(payload:Record<string,unknown>,transfer:Transferable[]=[]):Promise<Audio>{
  if(!worker){
    worker=new Worker('/typed-build/okur-worker.js',{type:'module'});
    worker.onerror=reset;
    worker.onmessage=({data})=>{
      const task=tasks.get(data.id);if(!task)return;
      tasks.delete(data.id);clearTimeout(task.timer);
      if(data.error)task.reject(Error(String(data.error)));else task.resolve(data);
    };
  }
  const id=++sequence;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(reset,45_000);tasks.set(id,{resolve,reject,timer});
    try{worker!.postMessage({id,...payload},transfer);}catch{reset();}
  });
}
async function init(){
  if(!await okurDownloaded())throw Error('VOICE_NOT_DOWNLOADED');
  const c=await caches.open(cacheName);
  const assets=await Promise.all(files.map(async ([p,size])=>{
    const res=await c.match(base+p);if(!res)throw Error('VOICE_NOT_DOWNLOADED');
    const bytes=await res.arrayBuffer();await verifyOkurAsset(p,size,bytes);return bytes;
  }));
  await send({type:'load',assets},assets);
}
export async function synthesizeOkur(_speaker:number,text:string,rate:number):Promise<Audio>{
  initialization??=init().catch(e=>{reset();throw e;});
  await initialization;
  const result=await send({type:'run',text,rate});
  if(!(result.pcm instanceof Float32Array)||!result.pcm.length||result.sampleRate!==48000)throw Error('VOICE_EMPTY_OUTPUT');
  return result;
}
export async function deleteOkur(){reset();await caches.delete(cacheName);}
