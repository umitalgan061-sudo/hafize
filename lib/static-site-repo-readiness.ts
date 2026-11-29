import {StaticDeliveryError} from './firebase-static-preview.ts';
import {staticSiteRepositories} from './static-site-workspace.ts';
const SHA=/^[a-f0-9]{40}$/;
export async function inspectSiteRepository(input:{repository:string;allowedRepositories:readonly string[];fetchImpl:typeof fetch;signal?:AbortSignal}){
 if(!staticSiteRepositories(input.repository).includes(input.repository)||!input.allowedRepositories.includes(input.repository))throw new StaticDeliveryError('SITE_REPO_NOT_CONFIGURED',403);
 const base='https://api.github.com/repos/'+input.repository;
 const request=async(path:string)=>{
  const r=await input.fetchImpl(base+path,{method:'GET',redirect:'error',headers:{Accept:'application/vnd.github+json','User-Agent':'Hafize-AI','X-GitHub-Api-Version':'2022-11-28'},signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  if(!r.ok){await r.body?.cancel().catch(()=>{});throw new StaticDeliveryError('SITE_REPO_PROVIDER_HTTP',r.status);}
  return await r.json() as Record<string,any>;
 };
 const metadata=await request('');
 if(metadata.full_name?.toLowerCase()!==input.repository||metadata.archived===true||metadata.disabled===true)throw new StaticDeliveryError('SITE_REPO_IDENTITY_OR_STATE_INVALID',409);
 if(metadata.default_branch!=='main')return {repository:input.repository,readable:true,mainReady:false,sha:null,writeVerified:false,reason:'SITE_REPO_MAIN_REQUIRED'};
 try{
  const main=await request('/git/ref/heads/main');
  if(main.ref!=='refs/heads/main'||main.object?.type!=='commit'||typeof main.object?.sha!=='string'||!SHA.test(main.object.sha))throw new StaticDeliveryError('SITE_REPO_MAIN_RESPONSE_INVALID',502);
  return {repository:input.repository,readable:true,mainReady:true,sha:main.object.sha,writeVerified:false,reason:null};
 }catch(error){
  if(error instanceof StaticDeliveryError&&error.status===404)return {repository:input.repository,readable:true,mainReady:false,sha:null,writeVerified:false,reason:'SITE_REPO_INITIALIZE_MAIN'};
  throw error;
 }
}
