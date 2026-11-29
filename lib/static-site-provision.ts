import {StaticDeliveryError,type SiteTarget} from './firebase-static-preview.ts';
const API='https://firebasehosting.googleapis.com/v1beta1/';
const PROJECT=/^[1-9][0-9]{5,19}$/;
const SITE=/^hafize-site-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function staticHostingProject(value:unknown):string|null{
 return typeof value==='string'&&PROJECT.test(value.trim())?value.trim():null;
}
/** Dedicated, owner-configured Firebase project number. Never accepts a model
 * supplied project, arbitrary site ID, default site, billing or delete action. */
export function createStaticSiteProvisioner(options:{projectNumber:string;targets:readonly SiteTarget[];getAccessToken:()=>Promise<string>;fetchImpl?:typeof fetch}){
 const project=staticHostingProject(options.projectNumber);
 const fetchImpl=options.fetchImpl??fetch;
 const active=new Set<string>();
 return async(input:{repository:string;create:boolean;signal?:AbortSignal})=>{
  const target=options.targets.find(t=>t.repository===input.repository);
  if(!project||!target||!SITE.test(target.siteId)||target.siteId.length>30)throw new StaticDeliveryError('SITE_PROVISION_TARGET_NOT_CONFIGURED',403);
  const siteId=target.siteId;
  if(active.has(target.siteId))throw new StaticDeliveryError('SITE_PROVISION_BUSY',409);
  active.add(target.siteId);
  try{
   const credential=await options.getAccessToken();
   const parent='projects/'+project+'/sites',name=parent+'/'+target.siteId;
   async function request(method:'GET'|'POST',path:string){
    input.signal?.throwIfAborted();
    const response=await fetchImpl(API+path,{method,redirect:'error',headers:{Authorization:'Bearer '+credential,Accept:'application/json','Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({labels:{managed_by:'hafize_static_sites'}})}:{}),signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw new StaticDeliveryError('SITE_PROVISION_PROVIDER_HTTP',response.status);}
    const value=await response.json() as Record<string,unknown>;
    if(!value||value.name!==name||value.type!=='USER_SITE'||value.defaultUrl!=='https://'+siteId+'.web.app')throw new StaticDeliveryError('SITE_PROVISION_IDENTITY_MISMATCH',502);
    return {repository:input.repository,projectNumber:project,siteId,defaultUrl:value.defaultUrl,siteExists:true,productionPublished:false};
   }
   try{return {...await request('GET',name),created:false};}
   catch(error){
    if(!(error instanceof StaticDeliveryError)||error.status!==404)throw error;
    if(!input.create)return {repository:input.repository,projectNumber:project,siteId:target.siteId,siteExists:false,created:false,productionPublished:false};
   }
   // On timeout/409 do not repeat the mutation. A later call starts with GET.
   await request('POST',parent+'?siteId='+target.siteId);
   return {...await request('GET',name),created:true};
  }finally{active.delete(target.siteId);}
 };
}
