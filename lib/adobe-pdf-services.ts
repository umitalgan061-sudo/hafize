import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'https://pdf-services.adobe.io';
export const ADOBE_PDF_MAX_BYTES = 8 * 1024 * 1024;
const OUTPUT_LIMIT = 20 * 1024 * 1024;
const PDF = 'application/pdf';
const officeTypes: Record<string,string> = {
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};
const createTypes: Record<string,string> = {...officeTypes, jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',txt:'text/plain'};
type FileInput = {name:string;data:string};
type JobInput = {operation: string; files: FileInput[]; consent: true};
type PdfOutput = {bytes:Buffer;mime:string;name:string};
export class AdobePdfError extends Error {
  constructor(readonly code:string, readonly status = 502){super(code);this.name='AdobePdfError';}
}
function fail(code:string,status=502):never{throw new AdobePdfError(code,status);}
function apiUrl(value:unknown):string{
  if(typeof value!=='string')fail('ADOBE_INVALID_JOB_URL');
  const url=new URL(value,BASE);
  if(url.origin!==BASE||url.username||url.password||!/^\/operation\/[a-z]+\/[^/]+\/status$/.test(url.pathname))fail('ADOBE_INVALID_JOB_URL');
  return url.href;
}
function storageUrl(value:unknown):string{
  if(typeof value!=='string')fail('ADOBE_INVALID_ASSET_URL');
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||!/(^|\.)(amazonaws\.com|blob\.core\.windows\.net)$/.test(url.hostname))fail('ADOBE_INVALID_ASSET_URL');
  return url.href;
}
function check(r:Response,code:string){
  if(!r.ok)fail(r.status===429?'ADOBE_QUOTA_OR_RATE_LIMIT':r.status===401||r.status===403?'ADOBE_AUTH_FAILED':code,r.status===429?429:502);
}
async function json(r:Response,code:string):Promise<Record<string,any>>{
  check(r,code);
  const result=await r.json();
  if(!result||typeof result!=='object'||Array.isArray(result))fail(code);
  return result as Record<string,any>;
}
function validate(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('ADOBE_INVALID_INPUT',400);
  const input=raw as Partial<JobInput>;
  if(input.consent!==true)fail('ADOBE_UPLOAD_CONSENT_REQUIRED',400);
  const operation=input.operation;
  if(typeof operation!=='string'||!['compress','combine','create','docx','xlsx','pptx','ocr'].includes(operation))fail('ADOBE_UNSUPPORTED_OPERATION',400);
  if(!Array.isArray(input.files)||input.files.length<(operation==='combine'?2:1)||input.files.length>(operation==='combine'?5:1))fail('ADOBE_FILE_COUNT',400);
  let total=0;
  const files=input.files.map(file=>{
    if(!file||typeof file.name!=='string'||file.name.length>255||typeof file.data!=='string'||file.data.length>Math.ceil(ADOBE_PDF_MAX_BYTES/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(file.data))fail('ADOBE_INVALID_FILE',400);
    const ext=file.name.split('.').pop()?.toLowerCase()||'';
    const mime=operation==='create'?createTypes[ext]:ext==='pdf'?PDF:undefined;
    if(!mime)fail('ADOBE_UNSUPPORTED_FILE_TYPE',400);
    const bytes=Buffer.from(file.data,'base64');
    total+=bytes.length;
    if(!bytes.length||total>ADOBE_PDF_MAX_BYTES)fail('ADOBE_FILE_SIZE_LIMIT',413);
    if(mime===PDF&&!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))fail('ADOBE_INVALID_PDF',400);
    return {mime,bytes};
  });
  return {operation,files};
}
async function boundedBytes(response:Response){
  check(response,'ADOBE_DOWNLOAD_FAILED');
  if(Number(response.headers.get('content-length'))>OUTPUT_LIMIT||!response.body)fail('ADOBE_OUTPUT_SIZE_LIMIT');
  const reader=response.body.getReader();let total=0;const chunks:Buffer[]=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>OUTPUT_LIMIT){await reader.cancel();fail('ADOBE_OUTPUT_SIZE_LIMIT');}chunks.push(Buffer.from(value));}}
  finally{reader.releaseLock();}
  if(!total)fail('ADOBE_EMPTY_OUTPUT');
  return Buffer.concat(chunks,total);
}
export function createAdobePdfServices({env=process.env,fetchImpl=globalThis.fetch,pollDelayMs=1500}:{env?:NodeJS.ProcessEnv;fetchImpl?:typeof fetch;pollDelayMs?:number}={}){
  const clientId=env.PDF_SERVICES_CLIENT_ID?.trim()||'';
  const secret=env.PDF_SERVICES_CLIENT_SECRET?.trim()||'';
  const configured=Boolean(clientId&&secret);
  let cachedToken='', expiresAt=0, busy=false;
  async function token(signal:AbortSignal){
    if(!configured)fail('ADOBE_NOT_CONFIGURED',503);
    if(cachedToken&&expiresAt>Date.now())return cachedToken;
    const result=await json(await fetchImpl(BASE+'/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:secret}),signal,redirect:'error'}),'ADOBE_TOKEN_FAILED');
    if(typeof result.access_token!=='string'||!result.access_token)fail('ADOBE_TOKEN_FAILED');
    cachedToken=result.access_token;
    expiresAt=Date.now()+Math.max(0,Math.min(Number(result.expires_in)||300,3600)-60)*1000;
    return cachedToken;
  }
  async function verify(signal=AbortSignal.timeout(15000)){
    await token(signal);
    return {configured:true,authenticated:true};
  }
  async function run(raw:unknown,externalSignal?:AbortSignal):Promise<PdfOutput>{
    const {operation,files}=validate(raw);
    if(busy)fail('ADOBE_BUSY',429);
    busy=true;
    const signal=AbortSignal.any([AbortSignal.timeout(85000),...(externalSignal?[externalSignal]:[])]);
    try{
      const access=await token(signal);
      const headers={'x-api-key':clientId,authorization:'Bearer '+access,'content-type':'application/json'};
      const ids:string[]=[];
      for(const file of files){
        const asset=await json(await fetchImpl(BASE+'/assets',{method:'POST',headers,body:JSON.stringify({mediaType:file.mime}),signal,redirect:'error'}),'ADOBE_ASSET_FAILED');
        if(typeof asset.assetID!=='string'||!asset.assetID)fail('ADOBE_ASSET_FAILED');
        const uploaded=await fetchImpl(storageUrl(asset.uploadUri),{method:'PUT',headers:{'content-type':file.mime},body:new Uint8Array(file.bytes),signal,redirect:'error'});
        check(uploaded,'ADOBE_UPLOAD_FAILED');await uploaded.body?.cancel();ids.push(asset.assetID);
      }
      const route=({compress:'compresspdf',combine:'combinepdf',create:'createpdf',ocr:'ocr',docx:'exportpdf',xlsx:'exportpdf',pptx:'exportpdf'} as Record<string,string>)[operation];
      const payload=operation==='combine'?{assets:ids.map(assetID=>({assetID}))}:operation in officeTypes?{assetID:ids[0],targetFormat:operation}:{assetID:ids[0]};
      const submitted=await fetchImpl(BASE+'/operation/'+route,{method:'POST',headers,body:JSON.stringify(payload),signal,redirect:'error'});
      check(submitted,'ADOBE_JOB_FAILED');
      const location=apiUrl(submitted.headers.get('location'));await submitted.body?.cancel();
      for(let i=0;i<45;i++){
        const status=await json(await fetchImpl(location,{headers,signal,redirect:'error'}),'ADOBE_STATUS_FAILED');
        if(status.status==='done'){
          const uri=storageUrl(status.asset?.downloadUri??status.downloadUri);
          const bytes=await boundedBytes(await fetchImpl(uri,{signal,redirect:'error'}));
          const mime=officeTypes[operation]||PDF;
          if(mime===PDF&&!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))fail('ADOBE_INVALID_OUTPUT');
          if(mime!==PDF&&bytes.subarray(0,2).toString()!=='PK')fail('ADOBE_INVALID_OUTPUT');
          return {bytes,mime,name:'hafize-adobe.'+(officeTypes[operation]?operation:'pdf')};
        }
        if(status.status==='failed'||status.status==='error')fail('ADOBE_PROCESSING_FAILED');
        if(status.status!=='in progress'&&status.status!=='in_progress'&&status.status!=='running'&&status.status!=='pending')fail('ADOBE_UNKNOWN_STATUS');
        await sleep(pollDelayMs,undefined,{signal});
      }
      fail('ADOBE_TIMEOUT',504);
    }catch(error){
      if(error instanceof AdobePdfError){if(error.code==='ADOBE_AUTH_FAILED'){cachedToken='';expiresAt=0;}throw error;}
      if(signal.aborted)fail('ADOBE_TIMEOUT',504);
      fail('ADOBE_CONNECTION_FAILED');
    }finally{busy=false;}
  }
  return Object.freeze({configured,verify,run});
}
