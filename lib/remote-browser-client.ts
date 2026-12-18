import {createHmac} from 'node:crypto';
import {HttpRuntimeError} from './http-runtime.ts';
type Principal={ownerId:string;sessionId:string};
export type WorkerHealth={configured:boolean;reachable:boolean;ms?:number;ok?:boolean;protocol?:number|null;commit?:string|null;source?:string|null};
const ALLOWED_ERRORS=new Set(['BROWSER_BUSY','BROWSER_STARTING','BROWSER_OCCUPIED','BROWSER_RECOVERING','BROWSER_OPERATION_TIMEOUT','BROWSER_COMMAND_TIMEOUT','BROWSER_MEMORY_PRESSURE','BROWSER_SESSION_EXPIRED','BROWSER_TARGET_NOT_ALLOWED','BROWSER_TARGET_CHANGED','BROWSER_INPUT_INVALID','BROWSER_REQUEST_INVALID','BROWSER_NAVIGATION_FAILED','BROWSER_NETWORK_BLOCKED','BROWSER_NETWORK_TUNNEL_FAILED','BROWSER_NETWORK_CERTIFICATE','BROWSER_NETWORK_DNS','BROWSER_FRAME_INVALID','BROWSER_WORKER_FAILED']);
export function createRemoteBrowserClient(env:NodeJS.ProcessEnv,fetcher:typeof fetch=fetch,now:()=>number=()=>performance.now()){
 const origin=String(env.HAFIZE_BROWSER_WORKER_ORIGIN||'');
 const token=String(env.HAFIZE_BROWSER_WORKER_TOKEN||'');
 const configured=/^https:\/\/hafize-browser-worker(?:-[a-z0-9]+)?\.onrender\.com$/.test(origin)&&/^[a-f0-9]{64}$/.test(token);
 // One cold start at a time; pressure/failure backoff is process-local and demand-driven.
 // Existing frame/input/close operations and manual health checks are never blocked by this gate.
 let opening=false;
 let openBlockedUntil=0;
 let openBlockedCode='BROWSER_WORKER_UNREACHABLE';
 async function execute(principal:Principal,body:Record<string,unknown>,signal?:AbortSignal):Promise<unknown>{
  if(!configured)throw new HttpRuntimeError('BROWSER_WORKER_NOT_CONFIGURED',503);
  if(!principal.ownerId||!principal.sessionId||principal.ownerId.startsWith('connector:'))throw new HttpRuntimeError('AUTH_REQUIRED',403);
  if(!['open','frame','input','close'].includes(String(body.op)))throw new HttpRuntimeError('BROWSER_REQUEST_INVALID',400);
  if(body.op!=='open')return executeRequest(principal,body,signal);
  if(signal?.aborted)throw new HttpRuntimeError('BROWSER_WORKER_UNREACHABLE',503);
  if(opening)throw new HttpRuntimeError('BROWSER_STARTING',429);
  if(now()<openBlockedUntil)throw new HttpRuntimeError(openBlockedCode,503);
  opening=true;
  try{return await executeRequest(principal,body,signal);}
  catch(error){
   if(!signal?.aborted&&error instanceof HttpRuntimeError&&['BROWSER_MEMORY_PRESSURE','BROWSER_WORKER_UNREACHABLE'].includes(error.code)){
    openBlockedCode=error.code;
    openBlockedUntil=now()+60000;
   }
   throw error;
  }finally{opening=false;}
 }
 async function executeRequest(principal:Principal,body:Record<string,unknown>,signal?:AbortSignal):Promise<unknown>{
  // Neither raw owner identifiers nor session credentials are sent to the worker.
  const scope=createHmac('sha256',token).update(JSON.stringify([principal.ownerId,principal.sessionId])).digest('hex');
  const owner=createHmac('sha256',token).update(JSON.stringify(['browser-owner-v2',principal.ownerId])).digest('hex');
  let response:Response;
  try{response=await fetcher(origin+'/v1/session',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-Browser-Scope':scope,'X-Browser-Owner':owner},body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(50000)]):AbortSignal.timeout(50000)});}
  catch{throw new HttpRuntimeError('BROWSER_WORKER_UNREACHABLE',503);}
  const max=2100000;
  if(Number(response.headers.get('content-length'))>max){await response.body?.cancel();throw new HttpRuntimeError('BROWSER_FRAME_INVALID',502);}
  const reader=response.body?.getReader();if(!reader)throw new HttpRuntimeError('BROWSER_WORKER_FAILED',502);
  const chunks:Uint8Array[]=[];let total=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;if(value){total+=value.byteLength;if(total>max){await reader.cancel();throw new HttpRuntimeError('BROWSER_FRAME_INVALID',502);}chunks.push(value);}}}
  catch(error){if(error instanceof HttpRuntimeError)throw error;throw new HttpRuntimeError('BROWSER_WORKER_UNREACHABLE',503);}
  finally{reader.releaseLock();}
  let result:Record<string,unknown>;
  try{result=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!result||typeof result!=='object'||Array.isArray(result))throw Error('shape');}catch{throw new HttpRuntimeError('BROWSER_WORKER_FAILED',502);}
  if(!response.ok){const code=String(result.error||'');throw new HttpRuntimeError(ALLOWED_ERRORS.has(code)?code:'BROWSER_WORKER_FAILED',response.status>=400&&response.status<=599?response.status:502);}
  if(body.op==='close'){if(result.closed!==true)throw new HttpRuntimeError('BROWSER_WORKER_FAILED',502);return {closed:true};}
  if(result.mode!=='remote-interactive'||typeof result.id!=='string'||!/^[a-f0-9-]{36}$/.test(result.id)||typeof result.url!=='string'||result.width!==1100||result.height!==800||typeof result.seq!=='number'||!Number.isSafeInteger(result.seq)||typeof result.image!=='string'||result.image.length>2000000||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(result.image))throw new HttpRuntimeError('BROWSER_FRAME_INVALID',502);
  let url:URL;try{url=new URL(result.url);}catch{throw new HttpRuntimeError('BROWSER_FRAME_INVALID',502);}
  if(url.protocol!=='https:'||url.hostname!=='kentrehberi.ankara.bel.tr'||url.port||url.username||url.password)throw new HttpRuntimeError('BROWSER_TARGET_CHANGED',403);
  return {id:result.id,url:url.href,width:result.width,height:result.height,seq:result.seq,image:result.image,mode:result.mode};
 }
 // Owner-started check of the separately deployed worker: public /health only,
 // no token sent. A sleeping free worker may take close to a minute to wake.
 async function health(signal?:AbortSignal):Promise<WorkerHealth>{
  if(!configured)return {configured:false,reachable:false};
  const started=Date.now();
  let response:Response;
  try{response=await fetcher(origin+'/health',{method:'GET',redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(70000)]):AbortSignal.timeout(70000)});}
  catch{return {configured:true,reachable:false};}
  const ms=Date.now()-started;
  let body:Record<string,unknown>={};
  try{const text=await response.text();if(text.length<=4096){const parsed=JSON.parse(text);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))body=parsed;}}catch{}
  if(!response.ok||body.mode!=='isolated-browser-worker')return {configured:true,reachable:false,ms};
  return {configured:true,reachable:true,ms,ok:body.ok===true,protocol:Number.isSafeInteger(body.protocol)?body.protocol as number:null,commit:typeof body.commit==='string'&&/^[a-f0-9]{40}$/.test(body.commit)?body.commit:null,source:typeof body.source==='string'&&/^sha256:[a-f0-9]{16}$/.test(body.source)?body.source:null};
 }
 return Object.freeze({configured,execute,health});
}
