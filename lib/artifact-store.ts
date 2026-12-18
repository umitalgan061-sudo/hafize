import {createHash,randomBytes} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {OwnerCipher} from './envelope-crypto.ts';
import {buildXlsx,XLSX_MIME,type XlsxCell,type XlsxSheet} from '../public/typed/xlsx-write.ts';
import {buildDocx,DOCX_MIME,parseWordDocument} from '../public/typed/docx-write.ts';
import {buildPptx,parsePresentation,PPTX_MIME} from '../public/typed/pptx-write.ts';
import {buildTextArtifact,TEXT_MIME} from './text-artifacts.ts';
import {buildPdf,PDF_MIME} from './pdf-write.ts';
import {buildGeoJson,buildKml,GEO_MIME} from './geo-artifacts.ts';
export type ArtifactFormat='xlsx'|'docx'|'pptx'|'csv'|'md'|'ics'|'pdf'|'geojson'|'kml';
const FORMATS:readonly ArtifactFormat[]=['xlsx','docx','pptx','csv','md','ics','pdf','geojson','kml'];
const mimeFor=(format:ArtifactFormat)=>format==='docx'?DOCX_MIME:format==='pptx'?PPTX_MIME:format==='xlsx'?XLSX_MIME:format==='pdf'?PDF_MIME:format==='geojson'||format==='kml'?GEO_MIME[format]:TEXT_MIME[format];
export type ArtifactReceipt={id:string;name:string;mime:string;size:number;sha256:string;url:string;storage:'temporary-server';verified:true;expiresAt:string;markdown:string};
/** A generated file is deleted 24 hours after it was made (owner's decision, 18 Dec 2026). */
export const ARTIFACT_TTL_MS=24*60*60*1000;
export class ArtifactError extends Error {
 readonly code:string;
 readonly status:number;
 constructor(code:string,status=400){super(code);this.code=code;this.status=status;}
}
const MAX_FILE_BYTES=2*1024*1024,MAX_OWNER_BYTES=8*1024*1024,MAX_TOTAL_BYTES=32*1024*1024,MAX_OWNER_FILES=20;
const FILE_ID=/^file_[a-f0-9]{20}$/;
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function fail(code:string,status=400):never{throw new ArtifactError(code,status);}
function validOwner(ownerId:string){return typeof ownerId==='string'&&ownerId.length>0&&!ownerId.startsWith('connector:');}
function fileName(value:unknown,format:ArtifactFormat){
 if(typeof value!=='string'||value.length>120)fail('ARTIFACT_NAME_INVALID');
 const stem=value.replace(/\.(?:xlsx|docx|pptx|csv|md|ics|pdf|geojson|kml)$/i,'').replace(/[^\p{L}\p{N} _-]/gu,'_').trim().slice(0,80);
 return (stem||'hafize')+'.'+format;
}
export function parseWorkbook(value:unknown):XlsxSheet[]{
 if(typeof value!=='string'||!value.length||value.length>12000)fail('ARTIFACT_WORKBOOK_INVALID');
 let data:unknown;try{data=JSON.parse(value);}catch{fail('ARTIFACT_WORKBOOK_INVALID');}
 if(!Array.isArray(data)||!data.length||data.length>8)fail('ARTIFACT_WORKBOOK_INVALID');
 let count=0;
 return data.map(sheet=>{
  if(!sheet||typeof sheet!=='object'||Array.isArray(sheet)||Object.keys(sheet).some(k=>k!=='name'&&k!=='rows')||typeof sheet.name!=='string'||!Array.isArray(sheet.rows)||sheet.rows.length>1000)fail('ARTIFACT_WORKBOOK_INVALID');
  const rows:XlsxCell[][]=sheet.rows.map((row:unknown)=>{
   if(!Array.isArray(row)||row.length>128)fail('ARTIFACT_WORKBOOK_INVALID');
   count+=row.length;if(count>4000)fail('ARTIFACT_WORKBOOK_INVALID');
   return row.map((cell:unknown):XlsxCell=>{
    if(cell===null||typeof cell==='boolean'||typeof cell==='string'&&cell.length<=4000||typeof cell==='number'&&Number.isFinite(cell))return cell as XlsxCell;
    if(cell&&typeof cell==='object'&&!Array.isArray(cell)&&Object.keys(cell).length===2&&'ratio' in cell&&cell.ratio===true&&'cached' in cell&&typeof cell.cached==='number'&&Number.isFinite(cell.cached))return {ratio:true,cached:cell.cached};
    return fail('ARTIFACT_CELL_INVALID');
   });
  });
  return {name:sheet.name,rows};
 });
}
export function createArtifactStore(db:DatabaseSync,now=()=>Date.now()){
 // Removes every file older than the time limit; an expired file is never served, even before this runs.
 function purgeExpired(){return Number(db.prepare('DELETE FROM generated_artifacts WHERE created_at<=?').run(now()-ARTIFACT_TTL_MS).changes)||0;}
 function read(id:string,ownerId:string,cipher:OwnerCipher){
  if(!FILE_ID.test(id)||!validOwner(ownerId))return null;
  purgeExpired();
  const row=db.prepare('SELECT name,size,sha256,content_enc,format FROM generated_artifacts WHERE id=? AND owner_id=? AND created_at>?').get(id,ownerId,now()-ARTIFACT_TTL_MS) as {name:string;size:number;sha256:string;content_enc:string;format:ArtifactFormat}|undefined;
  if(!row||!FORMATS.includes(row.format)||!row.name.endsWith('.'+row.format))return null;
  try{
   if(!Number.isSafeInteger(row.size)||row.size<1||row.size>MAX_FILE_BYTES||row.content_enc.length>MAX_FILE_BYTES*4)return null;
   const bytes=Buffer.from(cipher.decrypt(row.content_enc),'base64');
   if(bytes.length!==row.size||hash(bytes)!==row.sha256)return null;
   return {name:row.name,size:row.size,sha256:row.sha256,mime:mimeFor(row.format),format:row.format,bytes};
  }catch{return null;}
 }
 function create(ownerId:string,args:Record<string,unknown>,cipher:OwnerCipher,signal?:AbortSignal,format:ArtifactFormat='xlsx'):ArtifactReceipt{
  if(!validOwner(ownerId))fail('ARTIFACT_OWNER_REQUIRED',403);
  if(Object.keys(args).some(k=>!['name','workbookJson'].includes(k)))fail('ARTIFACT_ARGUMENT_INVALID');
  if(!FORMATS.includes(format))fail('ARTIFACT_FORMAT_INVALID');
  const name=fileName(args.name,format);
  signal?.throwIfAborted();
  let bytes:Uint8Array;try{bytes=format==='docx'?buildDocx(parseWordDocument(args.workbookJson)):format==='pdf'?buildPdf(parseWordDocument(args.workbookJson),name.replace(/\.pdf$/,'')):format==='pptx'?buildPptx(parsePresentation(args.workbookJson)):format==='xlsx'?buildXlsx(parseWorkbook(args.workbookJson)):format==='geojson'?buildGeoJson(args.workbookJson):format==='kml'?buildKml(args.workbookJson,name.replace(/\.kml$/,'')):buildTextArtifact(format,args.workbookJson,now());}catch(error){fail(format==='docx'||format==='pdf'?'ARTIFACT_DOCUMENT_INVALID':format==='pptx'?'ARTIFACT_PRESENTATION_INVALID':format==='xlsx'?'ARTIFACT_WORKBOOK_INVALID':String((error as Error).message).startsWith('ARTIFACT_')?(error as Error).message:'ARTIFACT_TEXT_INVALID');}
  if(!bytes.length||bytes.length>MAX_FILE_BYTES)fail('ARTIFACT_TOO_LARGE',413);
  const id='file_'+randomBytes(10).toString('hex'),sha256=hash(bytes);
  const encrypted=cipher.encrypt(Buffer.from(bytes).toString('base64'));
  signal?.throwIfAborted();
  purgeExpired();
  const createdAt=now();
  const result=db.prepare('INSERT INTO generated_artifacts(id,owner_id,name,size,sha256,content_enc,created_at,format) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM generated_artifacts WHERE owner_id=?)<? AND (SELECT COALESCE(SUM(size),0) FROM generated_artifacts WHERE owner_id=?)+?<=? AND (SELECT COALESCE(SUM(size),0) FROM generated_artifacts)+?<=?').run(id,ownerId,name,bytes.length,sha256,encrypted,createdAt,format,ownerId,MAX_OWNER_FILES,ownerId,bytes.length,MAX_OWNER_BYTES,bytes.length,MAX_TOTAL_BYTES);
  if(!result.changes)fail('ARTIFACT_CAPACITY',507);
  const verified=read(id,ownerId,cipher);
  if(!verified||verified.sha256!==sha256)fail('ARTIFACT_READBACK_FAILED',503);
  const url='/api/files/'+id;
  const expires=new Date(createdAt+ARTIFACT_TTL_MS);
  const until=new Intl.DateTimeFormat('tr-TR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Istanbul'}).format(expires);
  return {id,name,mime:mimeFor(format),size:bytes.length,sha256,url,storage:'temporary-server',verified:true,expiresAt:expires.toISOString(),markdown:'['+name+' ('+bytes.length+' bayt)]('+url+') · '+until+' tarihine kadar indirilebilir; sonra silinir. Sunucu yeniden başlarsa daha önce kaybolabilir.'};
 }
 return {create,read,purgeExpired};
}
