import {createHash} from 'node:crypto';
import {inspectStaticSiteTree} from './static-site-check.ts';
import {StaticDeliveryError,type StaticAsset} from './firebase-static-preview.ts';
const SHA=/^[a-f0-9]{40}$/;
const obj=(value:unknown):Record<string,unknown>=>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new StaticDeliveryError('SITE_GITHUB_RESPONSE_INVALID',502);
 return value as Record<string,unknown>;
};
export async function loadStaticSiteBundle(input:{repository:string;sha:string;allowedRepositories:readonly string[];fetchImpl:typeof fetch;signal?:AbortSignal}):Promise<StaticAsset[]>{
 if(!input.allowedRepositories.includes(input.repository)||!/^umitalgan061-sudo\/[a-z0-9-]+$/.test(input.repository))throw new StaticDeliveryError('SITE_PREVIEW_REPO_NOT_CONFIGURED',403);
 if(!SHA.test(input.sha))throw new StaticDeliveryError('SITE_PREVIEW_EXACT_SHA_REQUIRED');
 const base='https://api.github.com/repos/'+input.repository;
 async function get(path:string,limit:number){
  input.signal?.throwIfAborted();
  const res=await input.fetchImpl(base+path,{method:'GET',redirect:'error',headers:{Accept:'application/vnd.github+json','User-Agent':'Hafize-AI','X-GitHub-Api-Version':'2022-11-28'},signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
  if(!res.ok){await res.body?.cancel().catch(()=>{});throw new StaticDeliveryError('SITE_GITHUB_HTTP',res.status);}
  if(!res.body)throw new StaticDeliveryError('SITE_GITHUB_RESPONSE_INVALID',502);
  const reader=res.body.getReader();let count=0;const chunks:Uint8Array[]=[];
  try{
   while(true){const next=await reader.read();if(next.done)break;count+=next.value.length;if(count>limit){await reader.cancel();throw new StaticDeliveryError('SITE_GITHUB_RESPONSE_TOO_LARGE',502);}chunks.push(next.value);}
   return obj(JSON.parse(Buffer.concat(chunks,count).toString('utf8')));
  }finally{reader.releaseLock();}
 }
 const commit=await get('/git/commits/'+input.sha,256*1024),treeSha=obj(commit.tree).sha;
 if(commit.sha!==input.sha||typeof treeSha!=='string'||!SHA.test(treeSha))throw new StaticDeliveryError('SITE_GITHUB_COMMIT_MISMATCH',502);
 const tree=await get('/git/trees/'+treeSha+'?recursive=1',4*1024*1024);
 if(tree.sha!==treeSha||!inspectStaticSiteTree(tree).inventoryReady||!Array.isArray(tree.tree))throw new StaticDeliveryError('SITE_PREVIEW_INVENTORY_FAILED',409);
 const rows=tree.tree.map(obj).filter(v=>typeof v.path==='string'&&v.path.startsWith('public/')&&v.type==='blob');
 const assets:StaticAsset[]=[];
 for(const row of rows){
  if(typeof row.sha!=='string'||!SHA.test(row.sha))throw new StaticDeliveryError('SITE_GITHUB_BLOB_INVALID',502);
  const blob=await get('/git/blobs/'+row.sha,2*1024*1024);
  if(blob.sha!==row.sha||blob.encoding!=='base64'||typeof blob.content!=='string')throw new StaticDeliveryError('SITE_GITHUB_BLOB_INVALID',502);
  const bytes=Buffer.from(blob.content.replace(/\s/g,''),'base64');
  const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(bytes.length!==row.size||bytes.length!==blob.size||hash!==row.sha)throw new StaticDeliveryError('SITE_GITHUB_BLOB_MISMATCH',502);
  assets.push({path:String(row.path),bytes});
 }
 return assets;
}
