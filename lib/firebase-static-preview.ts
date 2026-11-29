import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {staticSitePathAllowed,staticSiteRepositories} from './static-site-workspace.ts';
import {containsSourcePlaintextCredential} from './plaintext-credential-policy.ts';
const SHA=/^[a-f0-9]{40}$/;
const SITE=/^hafize-site-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const API='https://firebasehosting.googleapis.com/v1beta1/';
export class StaticDeliveryError extends Error {
 readonly code:string;
 readonly status:number;
 constructor(code:string,status=400){super(code);this.name='StaticDeliveryError';this.code=code;this.status=status;}
}
const fail=(code:string,status=400):never=>{throw new StaticDeliveryError(code,status);};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail('SITE_PROVIDER_RESPONSE_INVALID',502);
export type SiteTarget={repository:string;siteId:string};
export function previewTargets(value:unknown,allowed:readonly string[]):SiteTarget[]{
 if(typeof value!=='string')return [];
 const entries=value.split(',').map(v=>v.trim().split('='));
 const out:SiteTarget[]=[];
 for(const [repository,siteId,...rest] of entries){
  if(!repository||!siteId||rest.length||!staticSiteRepositories(repository).includes(repository)||!allowed.includes(repository)||siteId.length>30||!SITE.test(siteId))continue;
  out.push({repository,siteId});
 }
 return out.filter(v=>out.filter(r=>r.repository===v.repository||r.siteId===v.siteId).length===1).slice(0,20);
}
export type StaticAsset={path:string;bytes:Buffer};
export function preparePreviewFiles(assets:readonly StaticAsset[],sha:string){
 if(!SHA.test(sha)||!Array.isArray(assets)||assets.length<1||assets.length>200)fail('SITE_BUNDLE_INVALID');
 const files:Record<string,string>=Object.create(null), uploads=new Map<string,Buffer>();
 let total=0;
 for(const asset of assets){
  if(!staticSitePathAllowed(asset.path)||asset.path==='public/hafize-release.json'||asset.path==='public/release.json'||!Buffer.isBuffer(asset.bytes)||asset.bytes.length>1024*1024)fail('SITE_BUNDLE_PATH_OR_SIZE_INVALID');
  if(asset.bytes.includes(0)||containsSourcePlaintextCredential(asset.bytes.toString('utf8'),asset.path))fail('SITE_BUNDLE_CONTENT_BLOCKED',403);
  const path='/'+asset.path.slice(7);
  if(Object.hasOwn(files,path))fail('SITE_BUNDLE_DUPLICATE');
  total+=asset.bytes.length;
  if(total>10*1024*1024)fail('SITE_BUNDLE_TOO_LARGE');
  if(path==='/index.html'&&!asset.bytes.length)fail('SITE_INDEX_MISSING');
  const data=gzipSync(asset.bytes),hash=createHash('sha256').update(data).digest('hex');
  files[path]=hash;uploads.set(hash,data);
 }
 if(!files['/index.html'])fail('SITE_INDEX_MISSING');
 const marker=gzipSync(Buffer.from(JSON.stringify({commit:sha})));
 const hash=createHash('sha256').update(marker).digest('hex');
 files['/hafize-release.json']=hash;uploads.set(hash,marker);
 return {files,uploads,bytes:total,fileCount:assets.length};
}
/** Trusted caller must supply an explicitly configured independent target and
 * a reviewed exact commit bundle. This adapter cannot modify the live channel,
 * create a project, change billing or attach a domain. */
export function createFirebasePreviewPublisher(options:{targets:readonly SiteTarget[];getAccessToken:()=>Promise<string>;fetchImpl?:typeof fetch}){
 const fetchImpl=options.fetchImpl??globalThis.fetch;
 const active=new Set<string>();
 return async (input:{repository:string;sha:string;assets:readonly StaticAsset[];signal?:AbortSignal})=>{
  const target=options.targets.find(v=>v.repository===input.repository);
  if(!target||!SITE.test(target.siteId)||target.siteId.length>30||!staticSiteRepositories(input.repository).includes(input.repository))return fail('SITE_PREVIEW_TARGET_NOT_CONFIGURED',403);
  if(active.has(target.siteId))return fail('SITE_PREVIEW_BUSY',409);
  const bundle=preparePreviewFiles(input.assets,input.sha);
  active.add(target.siteId);
  try{
   input.signal?.throwIfAborted();
   const credential=await options.getAccessToken();
   if(typeof credential!=='string'||credential.length<10||/[\r\n]/.test(credential))return fail('SITE_PREVIEW_CREDENTIAL_NOT_CONFIGURED',503);
   const site='sites/'+target.siteId,channel='hafize-'+input.sha.slice(0,16),channelName=site+'/channels/'+channel;
   const request=async(method:string,url:string,body?:unknown,bytes?:Buffer)=>{
    input.signal?.throwIfAborted();
    const r=await fetchImpl(url,{method,redirect:'error',headers:{Authorization:'Bearer '+credential,'Content-Type':bytes?'application/octet-stream':'application/json'},...(bytes?{body:new Uint8Array(bytes)}:body===undefined?{}:{body:JSON.stringify(body)}),signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
    if(!r.ok){await r.body?.cancel().catch(()=>{});return fail('SITE_PREVIEW_PROVIDER_HTTP',r.status);}
    if(bytes){await r.body?.cancel().catch(()=>{});return {};}
    return obj(await r.json());
   };
   const verifyMarker=async(url:URL)=>{
    try {
     const result=await fetchImpl(url.origin+'/hafize-release.json?commit='+input.sha,{method:'GET',redirect:'error',cache:'no-store',signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
     if(!result.ok||!result.body){await result.body?.cancel().catch(()=>{});return false;}
     const reader=result.body.getReader();let total=0;const chunks:Uint8Array[]=[];
     try{while(true){const next=await reader.read();if(next.done)break;total+=next.value.length;if(total>256){await reader.cancel();return false;}chunks.push(next.value);}
      return obj(JSON.parse(Buffer.concat(chunks,total).toString('utf8'))).commit===input.sha;
     }finally{reader.releaseLock();}
    }catch{return false;}
   };
   let channelDoc:Record<string,unknown>,existing=false;
   try{channelDoc=await request('GET',API+channelName);existing=true;}
   catch(error){if(!(error instanceof StaticDeliveryError)||error.status!==404)throw error;
    channelDoc=await request('POST',API+site+'/channels?channelId='+channel,{ttl:'86400s'});
   }
   if(channelDoc.name!==channelName||typeof channelDoc.url!=='string')return fail('SITE_PREVIEW_CHANNEL_MISMATCH',502);
   const url=new URL(channelDoc.url);
   if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||!url.hostname.startsWith(target.siteId+'--'+channel+'-')||!url.hostname.endsWith('.web.app')||url.hostname.split('.').length!==3)return fail('SITE_PREVIEW_URL_INVALID',502);
   if(existing){
    const release=channelDoc.release;
    if(!release||!await verifyMarker(url))return fail('SITE_PREVIEW_EXISTING_CHANNEL_UNVERIFIED',409);
    const receipt=obj(release),versionName=obj(receipt.version).name;
    if(typeof receipt.name!=='string'||!receipt.name.startsWith(channelName+'/releases/')||typeof versionName!=='string'||!versionName.startsWith(site+'/versions/'))return fail('SITE_PREVIEW_EXISTING_CHANNEL_UNVERIFIED',409);
    return {repository:input.repository,sha:input.sha,previewUrl:url.origin,channel,versionName,releaseName:receipt.name,releaseAccepted:true,markerVerified:true,productionPublished:false,recoveredExisting:true,expiresAt:typeof channelDoc.expireTime==='string'?channelDoc.expireTime:null};
   }
   const version=await request('POST',API+site+'/versions',{config:{headers:[{glob:'**',headers:{'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()'}}]}});
   const versionName=version.name;
   if(typeof versionName!=='string'||!versionName.startsWith(site+'/versions/')||!/^[-a-zA-Z0-9_]+$/.test(versionName.slice((site+'/versions/').length)))return fail('SITE_PREVIEW_VERSION_MISMATCH',502);
   const populated=await request('POST',API+versionName+':populateFiles',{files:bundle.files});
   const uploadUrl='https://upload-firebasehosting.googleapis.com/upload/'+versionName+'/files';
   if(populated.uploadUrl!==uploadUrl||!Array.isArray(populated.uploadRequiredHashes)||populated.uploadRequiredHashes.length>bundle.uploads.size)return fail('SITE_PREVIEW_UPLOAD_RESPONSE_INVALID',502);
   const hashes=new Set<string>();
   for(const hash of populated.uploadRequiredHashes){
    if(typeof hash!=='string'||!bundle.uploads.has(hash)||hashes.has(hash))return fail('SITE_PREVIEW_UPLOAD_RESPONSE_INVALID',502);
    hashes.add(hash);
   }
   for(const hash of hashes)await request('POST',uploadUrl+'/'+hash,undefined,bundle.uploads.get(hash)!);
   const finalized=await request('PATCH',API+versionName+'?update_mask=status',{status:'FINALIZED'});
   if(finalized.name!==versionName||finalized.status!=='FINALIZED')return fail('SITE_PREVIEW_NOT_FINALIZED',502);
   const release=await request('POST',API+channelName+'/releases?versionName='+encodeURIComponent(versionName),{type:'DEPLOY'});
   if(typeof release.name!=='string'||!release.name.startsWith(channelName+'/releases/')||obj(release.version).name!==versionName)return fail('SITE_PREVIEW_RELEASE_UNVERIFIED',502);
   // The release response is not proof that the CDN has propagated it. Never
   // send the Firebase credential to the public site.
   const markerVerified=await verifyMarker(url);
   return {repository:input.repository,sha:input.sha,previewUrl:url.origin,channel,versionName,releaseName:release.name,releaseAccepted:true,markerVerified,productionPublished:false,expiresAt:typeof channelDoc.expireTime==='string'?channelDoc.expireTime:null};
  }finally{active.delete(target.siteId);}
 };
}
