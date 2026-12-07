import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {RETAKE_REPOSITORY,retakeSourcePathAllowed} from './owner-project-catalog.ts';
import type {GitHubReceipt} from './github-run-evidence.ts';
const SHA=/^[a-f0-9]{40}$/i;
const ORIGIN='https://retake06-ua.web.app/';
const MAX_BYTES=96*1024;
type Expected={path:string;sha:string};
/** Only verified file receipts for the actual delivered branch. No user URL,
 * raw content or untrusted model claims enter the network verifier. */
export function retakePublishedTargets(receipts:readonly GitHubReceipt[],branch:string):Expected[]{
 const targets=new Map<string,string>();
 for(const r of receipts){
  if(r.kind!=='file'||r.repository!==RETAKE_REPOSITORY||r.branch!==branch)continue;
  if(!r.path||!r.blobSha||!SHA.test(r.blobSha)||!retakeSourcePathAllowed(r.path)||!/^(?:src\/|assets\/|icons\/|index\.html$|app\.js$|styles\.css$|sw\.js$)/.test(r.path))return [];
  targets.set(r.path,r.blobSha.toLowerCase());
 }
 return targets.size<=32?[...targets].map(([path,sha])=>({path,sha})):[];
}
async function matches(target:Expected,signal:AbortSignal,send:typeof fetch):Promise<boolean>{
 const url=ORIGIN+target.path.split('/').map(encodeURIComponent).join('/')+'?hafize_verify='+Date.now();
 try{
  const res=await send(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),redirect:'error',cache:'no-store',headers:{'Cache-Control':'no-cache'}});
  if(!res.ok||!res.body){await res.body?.cancel().catch(()=>{});return false;}
  if(Number(res.headers.get('content-length')||0)>MAX_BYTES){await res.body.cancel().catch(()=>{});return false;}
  const reader=res.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>MAX_BYTES)return false;chunks.push(next.value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=Buffer.concat(chunks,size);
  return createHash('sha1').update('blob '+size+'\0').update(bytes).digest('hex')===target.sha;
 }catch{return false;}
}
/** Poll only public bytes of changed files, not an invented release marker.
 * No claim that unrelated assets or a full deployment were verified. */
export async function verifyRetakePublishedFiles(targets:readonly Expected[],signal:AbortSignal,opts:{send?:typeof fetch;attempts?:number;pause?:(signal:AbortSignal)=>Promise<unknown>}={}){
 const send=opts.send??fetch,attempts=Math.min(21,Math.max(1,opts.attempts??21)),pause=opts.pause??(s=>delay(10000,undefined,{signal:s}));
 const expected=targets.length;
 if(!expected||expected>32||new Set(targets.map(t=>t.path)).size!==expected||targets.some(t=>!retakeSourcePathAllowed(t.path)||!SHA.test(t.sha)||! /^(?:src\/|assets\/|icons\/|index\.html$|app\.js$|styles\.css$|sw\.js$)/.test(t.path)))return {verified:false,expected,matched:0};
 const bounded=AbortSignal.any([signal,AbortSignal.timeout(240000)]);
 let matched=0;
 for(let attempt=0;attempt<attempts&&!bounded.aborted;attempt++){
  matched=0;
  for(let i=0;i<targets.length&&!bounded.aborted;i+=4){
   const results=await Promise.all(targets.slice(i,i+4).map(t=>matches(t,bounded,send)));
   matched+=results.filter(Boolean).length;
  }
  if(matched===expected&&!bounded.aborted)return {verified:true,expected,matched};
  if(attempt+1<attempts&&!bounded.aborted)try{await pause(bounded);}catch{break;}
 }
 return {verified:false,expected,matched};
}
