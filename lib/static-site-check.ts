import {staticSitePathAllowed} from './static-site-workspace.ts';
import {GitHubReadError} from './github-read.ts';
const SHA=/^[a-f0-9]{40}$/i;
const object=(v:unknown):Record<string,unknown>=>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw new GitHubReadError('INVALID_GITHUB_RESPONSE',502);
 return v as Record<string,unknown>;
};
export function inspectStaticSiteTree(raw:unknown) {
 const tree=object(raw);
 if(!Array.isArray(tree.tree)||typeof tree.truncated!=='boolean')throw new GitHubReadError('INVALID_GITHUB_RESPONSE',502);
 const problems=new Set<string>();
 if(tree.truncated||tree.tree.length>5000)problems.add('TREE_INCOMPLETE');
 const paths=new Set<string>();
 let bytes=0, fileCount=0;
 for(const item of tree.tree.slice(0,5000)){
  const entry=object(item);
  if(typeof entry.path!=='string')throw new GitHubReadError('INVALID_GITHUB_RESPONSE',502);
  const path=entry.path;
  if(path!=='public'&&!path.startsWith('public/'))continue;
  if(entry.type==='tree'&&entry.mode==='040000')continue;
  fileCount++;
  if(entry.type!=='blob'||entry.mode!=='100644'||!staticSitePathAllowed(path)){
   problems.add('UNSUPPORTED_PUBLIC_ENTRY');continue;
  }
  if(paths.has(path))problems.add('DUPLICATE_PUBLIC_ENTRY');
  paths.add(path);
  if(typeof entry.size!=='number'||!Number.isSafeInteger(entry.size)||entry.size<0){problems.add('UNKNOWN_FILE_SIZE');continue;}
  bytes+=entry.size;
  if(path==='public/index.html'&&entry.size===0)problems.add('EMPTY_INDEX_HTML');
  if(entry.size>1024*1024)problems.add('FILE_TOO_LARGE');
 }
 if(!paths.has('public/index.html'))problems.add('INDEX_HTML_MISSING');
 if(fileCount>200||bytes>10*1024*1024)problems.add('SITE_LIMIT_EXCEEDED');
 return {fileCount,bytes,entrypointPresent:paths.has('public/index.html'),problems:[...problems],inventoryReady:problems.size===0,scope:'public/',contentValidated:false,browserTested:false,deployed:false};
}
export async function checkStaticSiteCommit(input:{repository:string;sha:unknown;fetchImpl:typeof fetch;token:string;signal?:AbortSignal}){
 if(typeof input.sha!=='string'||!SHA.test(input.sha))throw new GitHubReadError('INVALID_GITHUB_REF');
 const sha=input.sha.toLowerCase();
 const base='https://api.github.com/repos/'+input.repository.split('/').map(encodeURIComponent).join('/');
 const get=async(path:string)=>{
  input.signal?.throwIfAborted();
  const r=await input.fetchImpl(base+path,{method:'GET',redirect:'error',headers:{Accept:'application/vnd.github+json','User-Agent':'Hafize-AI','X-GitHub-Api-Version':'2022-11-28',...(input.token?{Authorization:'Bearer '+input.token}:{})},signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  if(!r.ok){await r.body?.cancel().catch(()=>{});throw new GitHubReadError('GITHUB_READ_FAILED',r.status);}
  return object(await r.json());
 };
 const commit=await get('/git/commits/'+sha);
 const tree=object(commit.tree);
 if(commit.sha!==sha||typeof tree.sha!=='string'||!SHA.test(tree.sha))throw new GitHubReadError('INVALID_GITHUB_RESPONSE',502);
 const result=await get('/git/trees/'+tree.sha+'?recursive=1');
 if(result.sha!==tree.sha)throw new GitHubReadError('INVALID_GITHUB_RESPONSE',502);
 return {repository:input.repository,sha,treeSha:tree.sha,...inspectStaticSiteTree(result),note:'Exact commit inventory only. Not HTML content, browser, accessibility, CI or publication evidence.'};
}
