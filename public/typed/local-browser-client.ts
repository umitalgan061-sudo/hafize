import {validRemoteFrame,type RemoteRequest} from './remote-browser-viewport.ts';
export const LOCAL_BROWSER_ENDPOINT='http://127.0.0.1:18787/v1/local';
const MAX_BODY=2100000;
const LOCAL_CODES=new Set(['LOCAL_PAIRING_REQUIRED','LOCAL_CHROMIUM_MISSING','LOCAL_RATE_LIMIT','BROWSER_BUSY','BROWSER_STARTING','BROWSER_OCCUPIED','BROWSER_RECOVERING','BROWSER_OPERATION_TIMEOUT','BROWSER_COMMAND_TIMEOUT','BROWSER_MEMORY_PRESSURE','BROWSER_SESSION_EXPIRED','BROWSER_TARGET_NOT_ALLOWED','BROWSER_TARGET_CHANGED','BROWSER_INPUT_INVALID','BROWSER_REQUEST_INVALID','BROWSER_TEXT_FIELD_REQUIRED','BROWSER_NAVIGATION_FAILED','BROWSER_NETWORK_BLOCKED','BROWSER_NETWORK_TUNNEL_FAILED','BROWSER_NETWORK_CERTIFICATE','BROWSER_NETWORK_DNS','BROWSER_FRAME_INVALID','BROWSER_WORKER_FAILED']);
function fail(code:string){return Object.assign(new Error(code),{code});}
export function normalizeLocalPairingCode(raw:string):string|null{
 const value=raw.trim().toLowerCase();
 return /^[a-f0-9]{64}$/.test(value)?value:null;
}
export function createLocalBrowserClient(raw:string,{fetcher=fetch,scope=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')}:{fetcher?:typeof fetch;scope?:string}={}){
 const pairing=normalizeLocalPairingCode(raw);
 if(!pairing||!/^[a-f0-9]{64}$/.test(scope))throw fail('LOCAL_PAIRING_INVALID');
 let disposed=false,enabled=false;
 async function exchange(body:Record<string,unknown>,signal:AbortSignal,timeout:number){
  if(disposed)throw fail('LOCAL_PAIRING_REQUIRED');
  if(!(enabled&&body.op==='exercise')&&!['probe','open','frame','input','close'].includes(String(body.op)))throw fail('BROWSER_REQUEST_INVALID');
  let response:Response;
  try{
   response=await fetcher(LOCAL_BROWSER_ENDPOINT,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json','Authorization':'Bearer '+pairing,'X-Browser-Scope':scope},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])});
  }catch{throw fail('LOCAL_BROWSER_UNREACHABLE');}
  if(Number(response.headers.get('content-length'))>MAX_BODY){await response.body?.cancel();throw fail('BROWSER_FRAME_INVALID');}
  const reader=response.body?.getReader();if(!reader)throw fail('BROWSER_FRAME_INVALID');
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>MAX_BODY){await reader.cancel();throw fail('BROWSER_FRAME_INVALID');}chunks.push(value);}}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  let result:Record<string,unknown>;
  try{result=JSON.parse(new TextDecoder().decode(bytes));if(!result||typeof result!=='object'||Array.isArray(result))throw Error('invalid');}catch{throw fail('BROWSER_FRAME_INVALID');}
  if(!response.ok){const code=String(result.error||'');throw fail(LOCAL_CODES.has(code)?code:'BROWSER_WORKER_FAILED');}
  if(body.op==='probe'){if(result.ok!==true||result.protocol!==1||result.mode!=='local-companion')throw fail('LOCAL_CHROMIUM_MISSING');enabled=result.handoffTest===1;return true;}
  if(body.op==='exercise')return result;
  if(body.op==='close'){if(result.closed!==true)throw fail('BROWSER_WORKER_FAILED');return {closed:true};}
  if(!validRemoteFrame(result))throw fail('BROWSER_FRAME_INVALID');
  if(body.op!=='open'&&result.id!==body.id)throw fail('BROWSER_FRAME_INVALID');
  return result;
 }
 const request:RemoteRequest=(body,signal)=>exchange(body,signal,50000);
 async function exercise(kind:string,previous:Record<string,unknown>|undefined,fields:Record<string,unknown>,signal:AbortSignal){
  if(!enabled||disposed)throw fail('LOCAL_PAIRING_REQUIRED');
  const ref=previous?{id:previous.id,generation:previous.generation,revision:previous.revision}:{};
  const result=await exchange({...fields,...ref,op:'exercise',kind,actionId:crypto.randomUUID(),expires:Date.now()+12000},signal,13000) as Record<string,unknown>;
  if(kind==='stop'&&result.closed===true)return result;
  const phases:Record<string,string>={start:'waiting',take:'manual',edit:'manual',return:'approval',approve:'verified'};
  if(result.phase!==phases[kind]||typeof result.id!=='string'||!/^[a-f0-9-]{36}$/.test(result.id)||
     previous&&result.id!==previous.id||result.revision!==Number(previous?.revision??0)+1||
     result.generation!==Number(previous?.generation??1)+(['take','return'].includes(kind)?1:0)||
     typeof result.city!=='string'||!/^[a-zA-ZçğıöşüÇĞİÖŞÜ ]{1,40}$/.test(result.city)||
     !['Tümü','Otel'].includes(String(result.filter))||kind==='return'&&typeof result.approval!=='string'||
     result.verified!==(kind==='approve')||typeof result.image!=='string'||!/^\/9j\/[a-zA-Z0-9+/=]+$/.test(result.image))throw fail('BROWSER_FRAME_INVALID');
  return result;
 }
 return Object.freeze({exercise,canExercise:()=>enabled&&!disposed,probe:(signal:AbortSignal)=>exchange({op:'probe'},signal,6000),request,dispose(){disposed=true;}});
}
export type LocalBrowserClient=ReturnType<typeof createLocalBrowserClient>;
