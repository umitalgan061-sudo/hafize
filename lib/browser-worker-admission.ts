import {HttpRuntimeError} from './http-runtime.ts';

// Demand-driven admission for the ONE configured browser worker. No timers,
// probing, automatic retries, or changes to the worker's own memory guard.
export function createBrowserWorkerAdmission(now:()=>number=()=>performance.now()){
 let opening=false, blockedUntil=0, blockedCode='BROWSER_WORKER_UNREACHABLE';
 async function open<T>(request:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
  if(signal?.aborted)throw new HttpRuntimeError('BROWSER_WORKER_UNREACHABLE',503);
  if(opening)throw new HttpRuntimeError('BROWSER_STARTING',429);
  if(now()<blockedUntil)throw new HttpRuntimeError(blockedCode,503);
  opening=true;
  try{return await request();}
  catch(error){
   if(!signal?.aborted&&error instanceof HttpRuntimeError&&['BROWSER_MEMORY_PRESSURE','BROWSER_WORKER_UNREACHABLE'].includes(error.code)){
    blockedCode=error.code;blockedUntil=now()+60_000;
   }
   throw error;
  }finally{opening=false;}
 }
 return Object.freeze({open});
}
const processAdmission=createBrowserWorkerAdmission();
// Production callers share a process budget; injected fetchers in tests get
// isolated gates by default, or can explicitly share one.
export function defaultBrowserWorkerAdmission(fetcher:typeof fetch){
 return fetcher===fetch?processAdmission:createBrowserWorkerAdmission();
}
