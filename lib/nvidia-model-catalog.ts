/** Cached NVIDIA model catalog for the model picker (audit finding 14).
 * The picker used to call NVIDIA /models on every page load with no timeout, occupying the
 * shared NVIDIA request slot and spending provider requests. The list changes rarely, so a
 * confirmed list is kept for hours; a failed refresh keeps serving the last good list and
 * retries after a short pause. Nothing here claims a model works: it only lists ids. */
export const MODEL_CATALOG_TTL_MS=6*60*60_000;
export const MODEL_CATALOG_RETRY_MS=5*60_000;
export const MODEL_CATALOG_TIMEOUT_MS=5_000;
const MAX_MODELS=1000;
// Retrieval and scoring models cannot hold a chat; offering them in a chat picker only produces errors.
const NON_CHAT=/(?:^|[\/_.-])(?:embed[a-z0-9-]*|rerank[a-z0-9-]*|retriever|nemoretriever[a-z0-9-]*|reward)(?:$|[\/_.-])/i;
export function isChatCandidate(id:string){return !NON_CHAT.test(id);}

type Fetcher=(signal:AbortSignal)=>Promise<Response>;
export type ModelCatalogResult={models:string[];source:'live'|'cache'|'stale'|'unavailable'};

export function createNvidiaModelCatalog({fetchList,now=Date.now,ttlMs=MODEL_CATALOG_TTL_MS,retryMs=MODEL_CATALOG_RETRY_MS,timeoutMs=MODEL_CATALOG_TIMEOUT_MS}:{fetchList:Fetcher;now?:()=>number;ttlMs?:number;retryMs?:number;timeoutMs?:number}){
 let good:{models:string[];at:number}|null=null;
 let failedAt=-Infinity;
 let inflight:Promise<string[]|null>|null=null;
 let stats={live:0,cache:0,stale:0,unavailable:0,refreshFailures:0};
 async function refresh(){
  try{
   const response=await fetchList(AbortSignal.timeout(timeoutMs));
   if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('MODEL_LIST_HTTP');}
   const payload=JSON.parse(await response.text()) as {data?:unknown};
   if(!Array.isArray(payload?.data))throw Error('MODEL_LIST_INVALID');
   const ids=[...new Set(payload.data.map(item=>(item as {id?:unknown})?.id).filter((id):id is string=>typeof id==='string'&&id.length>0&&id.length<=200))].slice(0,MAX_MODELS);
   if(!ids.length)throw Error('MODEL_LIST_EMPTY');
   good={models:ids,at:now()};failedAt=-Infinity;
   return ids;
  }catch{failedAt=now();stats.refreshFailures++;return null;}
 }
 async function list():Promise<ModelCatalogResult>{
  const t=now();
  if(good&&t-good.at>=0&&t-good.at<ttlMs){stats.cache++;return {models:good.models,source:'cache'};}
  const recentlyFailed=t-failedAt>=0&&t-failedAt<retryMs;
  if(!recentlyFailed){
   inflight??=refresh().finally(()=>{inflight=null;});
   const fresh=await inflight;
   if(fresh){stats.live++;return {models:fresh,source:'live'};}
  }
  if(good){stats.stale++;return {models:good.models,source:'stale'};}
  stats.unavailable++;return {models:[],source:'unavailable'};
 }
 /** Whether a confirmed list holds this chat model. Synchronous and never fetches: a request must not wait on the catalog. */
 const known=(id:string)=>Boolean(good?.models.includes(id))&&isChatCandidate(id);
 const status=()=>({cached:Boolean(good),ageMs:good?Math.max(0,now()-good.at):null,count:good?.models.length??0,...stats});
 return Object.freeze({list,status,known});
}
