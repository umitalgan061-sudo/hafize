import {preparePreviewFiles,StaticDeliveryError,type StaticAsset,type SiteTarget} from './firebase-static-preview.ts';
import {staticSiteRepositories} from './static-site-workspace.ts';
const API='https://firebasehosting.googleapis.com/v1beta1/';
const SHA=/^[a-f0-9]{40}$/;
const VERSION=/^[a-zA-Z0-9_-]{1,100}$/;
const SITE=/^hafize-site-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const fail=(code:string,status=409):never=>{throw new StaticDeliveryError(code,status);};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail('SITE_LIVE_PROVIDER_INVALID',502);
async function boundedBody(r:Response,limit:number){
 if(!r.body)return fail('SITE_LIVE_PROVIDER_INVALID',502);
 const reader=r.body.getReader();let total=0;const parts:Uint8Array[]=[];
 try{for(;;){const next=await reader.read();if(next.done)break;total+=next.value.length;if(total>limit){await reader.cancel();return fail('SITE_LIVE_RESPONSE_TOO_LARGE',502);}parts.push(next.value);}return Buffer.concat(parts,total);}
 finally{reader.releaseLock();}
}
/** Separate opt-in production path. Only exact configured independent sites,
 * a reviewed main commit and existing matching preview supplied by the caller.
 * No arbitrary URL, domain, project, rollback, or billing mutation. */
export function createFirebaseLivePublisher(options:{targets:readonly SiteTarget[];getAccessToken:()=>Promise<string>;fetchImpl?:typeof fetch}){
 const fetchImpl=options.fetchImpl??fetch;
 const active=new Set<string>();
 function targetFor(repository:string){
  const t=options.targets.find(x=>x.repository===repository);
  if(!t||!staticSiteRepositories(repository).includes(repository)||!SITE.test(t.siteId)||t.siteId.length>30)return fail('SITE_LIVE_TARGET_NOT_CONFIGURED',403);
  return t;
 }
 async function session(repository:string,signal?:AbortSignal){
  const t=targetFor(repository),site='sites/'+t.siteId,live=site+'/channels/live',origin='https://'+t.siteId+'.web.app';
  signal?.throwIfAborted();
  const credential=await options.getAccessToken();
  if(typeof credential!=='string'||credential.length<10||/\s/.test(credential))return fail('SITE_LIVE_CREDENTIAL_INVALID',503);
  const timeout=(ms:number)=>signal?AbortSignal.any([signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms);
  async function request(method:string,path:string,body?:unknown,bytes?:Buffer){
   signal?.throwIfAborted();
   const url=bytes?'https://upload-firebasehosting.googleapis.com/upload/'+path:API+path;
   const r=await fetchImpl(url,{method,redirect:'error',headers:{Authorization:'Bearer '+credential,Accept:'application/json','Content-Type':bytes?'application/octet-stream':'application/json'},...(bytes?{body:new Uint8Array(bytes)}:body===undefined?{}:{body:JSON.stringify(body)}),signal:timeout(20000)});
   if(!r.ok){await r.body?.cancel().catch(()=>{});return fail('SITE_LIVE_PROVIDER_HTTP',r.status);}
   if(bytes){await r.body?.cancel().catch(()=>{});return {};}
   return record(JSON.parse((await boundedBody(r,512*1024)).toString('utf8')));
  }
  function versionId(name:unknown){
   if(typeof name!=='string'||!name.startsWith(site+'/versions/'))return fail('SITE_LIVE_VERSION_INVALID',502);
   const id=name.slice((site+'/versions/').length);
   if(!VERSION.test(id))return fail('SITE_LIVE_VERSION_INVALID',502);
   return id;
  }
  async function getLive(){
   const doc=await request('GET',live);
   if(doc.name!==live||typeof doc.url!=='string'||new URL(doc.url).href!==origin+'/')return fail('SITE_LIVE_CHANNEL_MISMATCH',502);
   if(!doc.release)return {versionId:null,releaseName:null};
   const release=record(doc.release);
   if(release.type==='SITE_DISABLE')return fail('SITE_LIVE_DISABLED_MANUAL_REVIEW');
   if(typeof release.name!=='string'||!(release.name.startsWith(live+'/releases/')||release.name.startsWith(site+'/releases/')))return fail('SITE_LIVE_RELEASE_INVALID',502);
   return {versionId:versionId(record(release.version).name),releaseName:release.name};
  }
  async function publicProof(base:string,sha:string,index:Buffer){
   try{
    const marker=await fetchImpl(base+'/hafize-release.json?commit='+sha,{method:'GET',redirect:'error',cache:'no-store',signal:timeout(10000)});
    if(!marker.ok){await marker.body?.cancel().catch(()=>{});return false;}
    if(record(JSON.parse((await boundedBody(marker,256)).toString('utf8'))).commit!==sha)return false;
    const page=await fetchImpl(base+'/?commit='+sha,{method:'GET',redirect:'error',cache:'no-store',signal:timeout(10000)});
    if(!page.ok||!page.headers.get('content-type')?.includes('text/html')){await page.body?.cancel().catch(()=>{});return false;}
    return (await boundedBody(page,1024*1024)).equals(index);
   }catch{return false;}
  }
  async function matchVersion(id:string,files:Record<string,string>){
   const name=site+'/versions/'+id;
   const version=await request('GET',name);
   if(version.name!==name||version.status!=='FINALIZED')return false;
   const listed=await request('GET',name+'/files?pageSize=1000');
   if(listed.nextPageToken||!Array.isArray(listed.files)||listed.files.length!==Object.keys(files).length)return false;
   const seen=new Set<string>();
   for(const raw of listed.files){
    const entry=record(raw);
    if(typeof entry.path!=='string'||seen.has(entry.path)||!Object.hasOwn(files,entry.path)||entry.hash!==files[entry.path]||entry.status!=='ACTIVE')return false;
    seen.add(entry.path);
   }
   return true;
  }
  return {t,site,live,origin,request,versionId,getLive,publicProof,matchVersion};
 }
 async function inspect(repository:string,signal?:AbortSignal){
  const s=await session(repository,signal),current=await s.getLive();
  return {repository,siteId:s.t.siteId,url:s.origin,currentVersion:current.versionId??'EMPTY',releaseName:current.releaseName,publishedContentVerified:false};
 }
 async function publish(input:{repository:string;sha:string;expectedVersion:string;assets:readonly StaticAsset[];verifyMain:()=>Promise<boolean>;signal?:AbortSignal}){
  const t=targetFor(input.repository);
  if(!SHA.test(input.sha)||!(input.expectedVersion==='EMPTY'||VERSION.test(input.expectedVersion)))return fail('SITE_LIVE_INVALID_ARGUMENTS',400);
  if(active.has(t.siteId))return fail('SITE_LIVE_BUSY');
  const bundle=preparePreviewFiles(input.assets,input.sha),index=input.assets.find(a=>a.path==='public/index.html')!.bytes;
  active.add(t.siteId);
  try{
   if(!await input.verifyMain())return fail('SITE_LIVE_MAIN_MOVED');
   const s=await session(input.repository,input.signal),current=await s.getLive();
   if(current.versionId&&await s.publicProof(s.origin,input.sha,index)&&await s.matchVersion(current.versionId,bundle.files)){
    return {repository:input.repository,sha:input.sha,url:s.origin,versionId:current.versionId,releaseName:current.releaseName,releaseAccepted:true,productionPublished:true,recoveredExisting:true,previousVersion:null};
   }
   if((current.versionId??'EMPTY')!==input.expectedVersion)return fail('SITE_LIVE_EXPECTED_VERSION_MISMATCH');
   const channel='hafize-'+input.sha.slice(0,16),previewName=s.site+'/channels/'+channel;
   const preview=await s.request('GET',previewName);
   if(preview.name!==previewName||typeof preview.url!=='string'||!preview.release)return fail('SITE_LIVE_PREVIEW_REQUIRED');
   const previewUrl=new URL(preview.url);
   if(previewUrl.protocol!=='https:'||previewUrl.username||previewUrl.password||previewUrl.port||previewUrl.pathname!=='/'||previewUrl.search||previewUrl.hash||!previewUrl.hostname.startsWith(t.siteId+'--'+channel+'-')||!previewUrl.hostname.endsWith('.web.app')||previewUrl.hostname.split('.').length!==3)return fail('SITE_LIVE_PREVIEW_INVALID',502);
   const previewRelease=record(preview.release);
   if(typeof previewRelease.name!=='string'||!previewRelease.name.startsWith(previewName+'/releases/'))return fail('SITE_LIVE_PREVIEW_INVALID',502);
   const previewId=s.versionId(record(previewRelease.version).name);
   if(!await s.matchVersion(previewId,bundle.files)||!await s.publicProof(previewUrl.origin,input.sha,index))return fail('SITE_LIVE_PREVIEW_NOT_VERIFIED');
   // Create a separate production version, rather than copying the preview's
   // noindex policy to the live channel.
   const created=await s.request('POST',s.site+'/versions',{config:{headers:[{glob:'**',headers:{'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=()'}}]},labels:{managed_by:'hafize_static_sites',git_commit:input.sha}});
   const id=s.versionId(created.name),name=s.site+'/versions/'+id;
   const populated=await s.request('POST',name+':populateFiles',{files:bundle.files});
   if(populated.uploadUrl!=='https://upload-firebasehosting.googleapis.com/upload/'+name+'/files'||!Array.isArray(populated.uploadRequiredHashes)||populated.uploadRequiredHashes.length>bundle.uploads.size)return fail('SITE_LIVE_UPLOAD_INVALID',502);
   const hashes=new Set<string>();
   for(const hash of populated.uploadRequiredHashes){if(typeof hash!=='string'||!bundle.uploads.has(hash)||hashes.has(hash))return fail('SITE_LIVE_UPLOAD_INVALID',502);hashes.add(hash);}
   for(const hash of hashes)await s.request('POST',name+'/files/'+hash,undefined,bundle.uploads.get(hash)!);
   const finalized=await s.request('PATCH',name+'?update_mask=status',{status:'FINALIZED'});
   if(finalized.name!==name||finalized.status!=='FINALIZED'||!await s.matchVersion(id,bundle.files))return fail('SITE_LIVE_VERSION_NOT_VERIFIED',502);
   // Recheck both authorities just before release. Provider has no atomic CAS
   // release endpoint, so an independent external writer must not race us.
   const last=await s.getLive();
   if(last.versionId!==current.versionId||last.releaseName!==current.releaseName||!await input.verifyMain())return fail('SITE_LIVE_STATE_MOVED');
   const released=await s.request('POST',s.live+'/releases?versionName='+encodeURIComponent(name),{type:'DEPLOY'});
   if(typeof released.name!=='string'||!(released.name.startsWith(s.live+'/releases/')||released.name.startsWith(s.site+'/releases/'))||record(released.version).name!==name)return fail('SITE_LIVE_RELEASE_UNCERTAIN',502);
   const confirmed=await s.getLive();
   const verified=confirmed.versionId===id&&confirmed.releaseName===released.name&&await s.publicProof(s.origin,input.sha,index);
   return {repository:input.repository,sha:input.sha,url:s.origin,versionId:id,releaseName:released.name,releaseAccepted:true,productionPublished:verified,recoveredExisting:false,previousVersion:current.versionId};
  }finally{active.delete(t.siteId);}
 }
 return {inspect,publish};
}
