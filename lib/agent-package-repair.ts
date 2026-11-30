/** Version-only repair, never executes npm or code from a repository.
 * Fixed public registry origin; no credentials, arbitrary URLs, scripts,
 * new dependencies or major upgrades. Unknown ranges fail closed. */
const sections=['dependencies','devDependencies','optionalDependencies','peerDependencies'] as const;
type Version={major:number;minor:number;patch:number;text:string};
type Change={name:string;from:string;to:string};
type Failure={name:string;reason:'unsupported_range'|'registry_unavailable'|'no_compatible_release'};
type Result={content:string|null;changes:Change[];failures:Failure[];checked:number;status:'repaired'|'unchanged'|'blocked'};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const packageName=(v:string)=>v.length<=214&&/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(v)&&!v.split('/').some(x=>['__proto__','constructor','prototype'].includes(x));
function version(value:string):Version|null{
 const m=value.match(/^(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})$/);
 return m?{major:Number(m[1]),minor:Number(m[2]),patch:Number(m[3]),text:value}:null;
}
const compare=(a:Version,b:Version)=>a.major-b.major||a.minor-b.minor||a.patch-b.patch;
function sameLine(v:Version,b:Version,op:string){
 return v.major===b.major&&(op==='^'&&b.major>0||v.minor===b.minor)&&(op!=='^'||b.major!==0||b.minor!==0||v.patch===b.patch);
}
function matches(v:Version,b:Version,op:string){
 return op?compare(v,b)>=0&&sameLine(v,b,op):compare(v,b)===0;
}
export function isPackageManifest(path:string){return /^(?:[A-Za-z0-9_-]+\/)*package\.json$/.test(path);}
export function packageVersionRepairRequested(request:unknown){
 if(typeof request!=='string')return false;
 const s=request.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
 return /\b(?:npm|etarget|mediapipe|dependency|dependencies|bagimlilik)\w*/.test(s)&&/\b(?:surum|version|etarget|registry|kayit)\w*/.test(s)&&/\b(?:duzelt|gider|onar|dogrula|repair|fix|verify)\w*/.test(s);
}
async function releases(name:string,fetchImpl:typeof fetch,signal:AbortSignal):Promise<Version[]|null>{
 try{
  const response=await fetchImpl(new URL(encodeURIComponent(name),'https://registry.npmjs.org/'),{method:'GET',redirect:'error',cache:'no-store',headers:{Accept:'application/vnd.npm.install-v1+json'},signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
  if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});return null;}
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let bytes=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4*1024*1024){await reader.cancel();return null;}chunks.push(value);}}finally{reader.releaseLock();}
  const payload:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!object(payload)||payload.name!==name||!object(payload.versions))return null;
  return Object.entries(payload.versions).slice(0,20000).flatMap(([key,v])=>{const parsed=version(key);return parsed&&object(v)&&v.name===name&&v.version===key&&!v.deprecated?[parsed]:[];}).sort(compare);
 }catch{return null;}
}
/** A valid existing range is left untouched. An impossible range can be
 * repaired only to a verified non-deprecated stable release on the same
 * major (and minor for zero-major/tilde/exact). Pin the actual version.
 * All changed entries are derived from the registry, never from model text. */
export async function repairPackageVersions(source:string,{fetchImpl=globalThis.fetch,signal=AbortSignal.timeout(90_000)}:{fetchImpl?:typeof fetch;signal?:AbortSignal}={}):Promise<Result>{
 const result:Result={content:null,changes:[],failures:[],checked:0,status:'blocked'};
 if(Buffer.byteLength(source)>48_000)return result;
 let manifest:unknown;try{manifest=JSON.parse(source);}catch{return result;}
 if(!object(manifest))return result;
 const entries:{section:typeof sections[number];name:string;range:string}[]=[];
 for(const section of sections){
  const deps=manifest[section];if(deps===undefined)continue;if(!object(deps))return result;
  for(const [name,range] of Object.entries(deps)){
   if(!packageName(name)||typeof range!=='string'||entries.length>=24)return result;
   entries.push({section,name,range});
  }
 }
 const cache=new Map<string,Promise<Version[]|null>>();
 // Keep registry traffic bounded: batches of three, no dependency installation.
 for(let i=0;i<entries.length;i+=3){
  if(signal.aborted)return result;
  await Promise.all(entries.slice(i,i+3).map(async entry=>{
   const m=entry.range.match(/^([~^]?)(\d+\.\d+\.\d+)$/),base=m?version(m[2]!):null;
   if(!m||!base){result.failures.push({name:entry.name,reason:'unsupported_range'});return;}
   let task=cache.get(entry.name);
   if(!task){task=releases(entry.name,fetchImpl,signal);cache.set(entry.name,task);}
   const versions=await task;
   if(!versions?.length){result.failures.push({name:entry.name,reason:'registry_unavailable'});return;}
   result.checked++;
   if(versions.some(v=>matches(v,base,m[1]!)))return;
   const replacement=versions.filter(v=>sameLine(v,base,m[1]!)).at(-1);
   if(!replacement){result.failures.push({name:entry.name,reason:'no_compatible_release'});return;}
   (manifest[entry.section] as Record<string,unknown>)[entry.name]=replacement.text;
   result.changes.push({name:entry.name,from:entry.range,to:replacement.text});
  }));
 }
 if(signal.aborted||result.failures.length)return result;
 result.status=result.changes.length?'repaired':'unchanged';
 if(result.changes.length)result.content=JSON.stringify(manifest,null,2)+'\n';
 return result;
}
