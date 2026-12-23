import {defaultBrowserWorkerAdmission} from './browser-worker-admission.ts';
import {createHmac} from 'node:crypto';
import {HttpRuntimeError} from './http-runtime.ts';
import {publicWebUrl,cbsWebUrl} from '../browser-worker/policy.mjs';

// The owner's live tab on the separate cloud worker, for the general web.
// Off unless BOTH services say so: this app with HAFIZE_CLOUD_GENERAL_WEB=owner-only
// and the worker with HAFIZE_BROWSER_WORKER_GENERAL_WEB=owner-only (its /health
// then reports generalWeb:true). The caller (server route) admits the owner
// only. The worker's egress proxy keeps private networks, loopback, cloud
// metadata and DNS rebinding out, exactly as on the owner's own computer.
// This module only forwards a fixed set of shared-tab operations; it never
// accepts a selector, script, CDP method or arbitrary URL scheme.
type Principal={ownerId:string;sessionId:string};
export const CLOUD_SHARED_OPS=Object.freeze(['open','agent','control','input','frame','navigate','history','tab','close']);
const BLANK='hafize:yeni-sekme';
const MAX_BODY=2_100_000;
const ERRORS=new Set(['BROWSER_BUSY','BROWSER_STARTING','BROWSER_OCCUPIED','BROWSER_RECOVERING','BROWSER_OPERATION_TIMEOUT','BROWSER_COMMAND_TIMEOUT','BROWSER_MEMORY_PRESSURE','BROWSER_SESSION_EXPIRED','BROWSER_TARGET_NOT_ALLOWED','BROWSER_TARGET_CHANGED','BROWSER_INPUT_INVALID','BROWSER_REQUEST_INVALID','BROWSER_CONTROL_CHANGED','BROWSER_STALE_DOCUMENT','BROWSER_COMMAND_EXPIRED','BROWSER_APPROVAL_EXPIRED','BROWSER_APPROVAL_REQUIRED','BROWSER_NAVIGATION_REFUSED','BROWSER_TAB_LIMIT','BROWSER_SENSITIVE_PAGE']);
const fail=(code:string,status:number)=>new HttpRuntimeError(code,status);
/** Shape gate before anything reaches the worker; the worker checks every field again and the host after DNS. */
export type CloudBrowserMode='off'|'general-web'|'cbs-only';
export function validCloudRequest(body:unknown,mode:CloudBrowserMode='general-web'):body is Record<string,unknown>{
  if(!body||typeof body!=='object'||Array.isArray(body))return false;
  const b=body as Record<string,unknown>;
  if(!CLOUD_SHARED_OPS.includes(String(b.op)))return false;
  if(JSON.stringify(b).length>4000)return false;
  if(b.op==='open')return b.url===BLANK&&Object.keys(b).length===2;
  if(typeof b.id!=='string'||!/^[a-f0-9-]{36}$/.test(b.id))return false;
  if(b.op==='navigate'||(b.op==='tab'&&b.action==='open'))return (mode==='cbs-only'?cbsWebUrl(b.url):mode==='general-web'?publicWebUrl(b.url):null)!==null;
  return true;
}
export function cloudGeneralWebEnabled(env:NodeJS.ProcessEnv){return env.HAFIZE_CLOUD_GENERAL_WEB==='owner-only';}
export function cloudCbsOnlyEnabled(env:NodeJS.ProcessEnv){return env.HAFIZE_CLOUD_CBS_ONLY==='owner-only'&& !cloudGeneralWebEnabled(env);}
export function cloudBrowserMode(env:NodeJS.ProcessEnv):CloudBrowserMode{return cloudGeneralWebEnabled(env)?'general-web':cloudCbsOnlyEnabled(env)?'cbs-only':'off';}

export function createCloudSharedBrowser(env:NodeJS.ProcessEnv,fetcher:typeof fetch=fetch,admission=defaultBrowserWorkerAdmission(fetcher)){
  const origin=String(env.HAFIZE_BROWSER_WORKER_ORIGIN||'');
  const token=String(env.HAFIZE_BROWSER_WORKER_TOKEN||'');
  const configured=/^https:\/\/hafize-browser-worker(?:-[a-z0-9]+)?\.onrender\.com$/.test(origin)&&/^[a-f0-9]{64}$/.test(token);
  const mode=cloudBrowserMode(env);
  const enabled=configured&&mode!=='off';
  const generalWebEnabled=enabled&&mode==='general-web';
  const cbsOnlyEnabled=enabled&&mode==='cbs-only';
  async function execute(principal:Principal,body:unknown,signal?:AbortSignal):Promise<Record<string,unknown>>{
    if(!enabled)throw fail('CLOUD_GENERAL_WEB_DISABLED',503);
    if(!principal.ownerId||!principal.sessionId||principal.ownerId.startsWith('connector:'))throw fail('AUTH_REQUIRED',403);
    if(!validCloudRequest(body,mode))throw fail('BROWSER_REQUEST_INVALID',400);
    // The owner's browser clock may differ from the worker's; the worker accepts a command for 15 s, so this server
    // (same clock source as the worker) restates the deadline.
    const sent=body.op==='agent'?{...body,expires:Date.now()+12_000}:body;
    const request=()=>executeRequest(principal,sent,signal);
    return body.op==='open'?admission.open(request,signal):request();
  }
  async function executeRequest(principal:Principal,body:Record<string,unknown>,signal?:AbortSignal):Promise<Record<string,unknown>>{
    // Same derivation as the map viewer, so one owner holds one worker slot; raw ids never leave this app.
    const scope=createHmac('sha256',token).update(JSON.stringify([principal.ownerId,principal.sessionId])).digest('hex');
    const owner=createHmac('sha256',token).update(JSON.stringify(['browser-owner-v2',principal.ownerId])).digest('hex');
    let response:Response;
    try{response=await fetcher(origin+'/v1/session',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-Browser-Scope':scope,'X-Browser-Owner':owner,'X-Browser-Purpose':mode==='cbs-only'?'owner-cbs-only':'owner-general-web'},body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(50_000)]):AbortSignal.timeout(50_000)});}
    catch{throw fail('BROWSER_WORKER_UNREACHABLE',503);}
    if(Number(response.headers.get('content-length'))>MAX_BODY){await response.body?.cancel();throw fail('BROWSER_FRAME_INVALID',502);}
    const reader=response.body?.getReader();if(!reader)throw fail('BROWSER_WORKER_FAILED',502);
    const chunks:Uint8Array[]=[];let total=0;
    try{for(;;){const {value,done}=await reader.read();if(done)break;if(value){total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();throw fail('BROWSER_FRAME_INVALID',502);}chunks.push(value);}}}
    catch(error){if(error instanceof HttpRuntimeError)throw error;throw fail('BROWSER_WORKER_UNREACHABLE',503);}
    finally{reader.releaseLock();}
    let result:Record<string,unknown>;
    try{result=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!result||typeof result!=='object'||Array.isArray(result))throw Error('shape');}catch{throw fail('BROWSER_WORKER_FAILED',502);}
    if(!response.ok){const code=String(result.error||'');throw fail(ERRORS.has(code)?code:'BROWSER_WORKER_FAILED',response.status>=400&&response.status<=599?response.status:502);}
    const b=body as Record<string,unknown>;
    if(b.op==='close'){if(result.closed!==true)throw fail('BROWSER_WORKER_FAILED',502);return {closed:true};}
    // A control answer is the control state alone (who holds the tab, generation, approval); it names no session.
    if(b.op==='control'){if((result.controller!=='agent'&&result.controller!=='user')||!Number.isSafeInteger(result.generation))throw fail('BROWSER_FRAME_INVALID',502);return {controller:result.controller,generation:result.generation,approval:result.approval??null};}
    // A shared-tab answer always names its session; the panel checks the rest of the shape again.
    if(typeof result.id!=='string'||!/^[a-f0-9-]{36}$/.test(result.id)||(b.op!=='open'&&result.id!==b.id))throw fail('BROWSER_FRAME_INVALID',502);
    return result;
  }
  return Object.freeze({configured,enabled,mode,generalWebEnabled,cbsOnlyEnabled,execute});
}
