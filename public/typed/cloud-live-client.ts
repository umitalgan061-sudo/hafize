// The owner's live tab on the separate cloud browser worker, through Hafize's
// own server (/api/browser/cloud: owner session, CSRF, narrow operation list).
// It speaks the same shared-tab protocol as the local companion, so the live
// tab UI is the same; it only ever opens the empty tab and public https pages.
import {MAX_SHARED_TABS,SHARED_BLANK,sharedWebUrl,validControl,validSharedFrame,validView,type LiveTabClient,type SharedControl,type SharedFrame,type SharedView} from './local-browser-client.ts';
import type {RemoteAction} from './remote-browser-viewport.ts';
export type CloudPost=(body:Record<string,unknown>,signal:AbortSignal,timeoutMs:number)=>Promise<unknown>;
/** A GET of the same route: whether general web is on for this owner, answered without waking the worker. */
export type CloudProbe=(signal:AbortSignal)=>Promise<unknown>;
export type CloudTransport={post:CloudPost;probe:CloudProbe};
const UUID=/^[a-f0-9-]{36}$/;
function cbsOnlyUrl(value:unknown):boolean{
 if(typeof value!=='string'||value.length>2048)return false;
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='cbs.ankara.bel.tr'&&!u.port&&!u.username&&!u.password&&(u.pathname==='/tarimsalcbs'||u.pathname.startsWith('/tarimsalcbs/'));}catch{return false;}
}
const CODES=/^(?:BROWSER_[A-Z_]+|CLOUD_GENERAL_WEB_DISABLED|CLOUD_BROWSER_OWNER_REQUIRED|AUTH_REQUIRED|RATE_LIMITED|TIMEOUT|NETWORK_ERROR)$/;
function fail(code:string){return Object.assign(new Error(code),{code});}
export function createCloudLiveClient({post,probe}:CloudTransport){
 let mode:'off'|'general-web'|'cbs-only'='off',disposed=false;
 const web=()=>mode!=='off';
 const allowedUrl=(value:unknown)=>mode==='cbs-only'?cbsOnlyUrl(value):mode==='general-web'&&sharedWebUrl(value);
 async function call(body:Record<string,unknown>,signal:AbortSignal,timeout:number){
  if(disposed)throw fail('CLOUD_GENERAL_WEB_DISABLED');
  if(!web())throw fail('CLOUD_GENERAL_WEB_DISABLED');
  if(body.op!=='open'&&!(typeof body.id==='string'&&UUID.test(body.id)))throw fail('BROWSER_REQUEST_INVALID');
  if(body.op==='navigate'&&!allowedUrl(body.url)||body.op==='tab'&&body.action==='open'&&!allowedUrl(body.url))throw fail('BROWSER_REQUEST_INVALID');
  try{return await post(body,signal,timeout);}
  catch(error){const code=String((error as {code?:unknown})?.code||'');throw fail(CODES.test(code)?code:'BROWSER_WORKER_FAILED');}
 }
 async function frame(body:Record<string,unknown>,signal:AbortSignal,timeout:number){
  const r=await call(body,signal,timeout) as SharedFrame;
  if(!validSharedFrame(r,true)||body.op!=='open'&&r.id!==body.id)throw fail('BROWSER_FRAME_INVALID');
  return r;
 }
 const shared=Object.freeze({
  open:(signal:AbortSignal)=>frame({op:'open',url:SHARED_BLANK},signal,55000),
  navigate:(id:string,url:string,signal:AbortSignal)=>frame({op:'navigate',id,url},signal,45000),
  history:(id:string,direction:'back'|'forward'|'reload',signal:AbortSignal)=>frame({op:'history',id,direction},signal,45000),
  tab:(id:string,change:{action:'open';url:string}|{action:'switch'|'close';index:number},signal:AbortSignal)=>frame({op:'tab',id,...change},signal,45000),
  frame:(id:string,signal:AbortSignal)=>frame({op:'frame',id,active:true},signal,30000),
  input:(id:string,action:RemoteAction,signal:AbortSignal)=>frame({op:'input',id,action},signal,30000),
  control:async(id:string,kind:'take'|'return'|'approve'|'deny',signal:AbortSignal,approval?:string)=>{
   const r=await call({op:'control',id,kind,...(approval?{approval}:{})},signal,15000);
   if(!validControl(r))throw fail('BROWSER_FRAME_INVALID');return r as SharedControl;
  },
  agent:async(id:string,seen:{generation:number;revision:string|null},action:Record<string,unknown>,signal:AbortSignal)=>{
   const r=await call({op:'agent',id,generation:seen.generation,revision:seen.revision,actionId:crypto.randomUUID(),expires:Date.now()+12000,action},signal,25000);
   if(!validView(r,true)||(r as SharedView).id!==id)throw fail('BROWSER_FRAME_INVALID');return r as SharedView;
  },
  close:async(id:string)=>{const r=await call({op:'close',id},AbortSignal.timeout(10000),10000) as {closed?:unknown};if(r?.closed!==true)throw fail('BROWSER_WORKER_FAILED');return {closed:true};},
 });
 const client:LiveTabClient&{probe:(signal:AbortSignal)=>Promise<boolean>;dispose:()=>void}={
  engine:'cloud',shared:shared as unknown as LiveTabClient['shared'],
  canExercise:()=>web()&&!disposed,canBrowseWeb:()=>web()&&!disposed,maxTabs:()=>web()&&!disposed?MAX_SHARED_TABS:1,
  // The server answers this without waking the free worker.
  async probe(signal){
   if(disposed)return false;
   let r:{ok?:unknown;generalWeb?:unknown;cbsOnly?:unknown};
   try{r=await probe(signal) as typeof r;}catch{mode='off';return false;}
   mode=r?.ok===true&&r.generalWeb===true?'general-web':r?.ok===true&&r.cbsOnly===true?'cbs-only':'off';return web();
  },
  dispose(){disposed=true;},
 };
 return Object.freeze(client);
}
export type CloudLiveClient=ReturnType<typeof createCloudLiveClient>;
