import {describe,it,expect,vi} from 'vitest';
import {inspectStaticSiteTree,checkStaticSiteCommit} from './static-site-check.ts';
const sha='a'.repeat(40),treeSha='b'.repeat(40),repository='umitalgan061-sudo/site-dental';
const file=(path:string,size=20,mode='100644')=>({path,size,mode,type:'blob'});
describe('static website immutable inventory',()=>{
 it('reports a bounded valid static inventory, never a deployed website',()=>{
  expect(inspectStaticSiteTree({truncated:false,tree:[file('README.md'),file('public/index.html'),file('public/style.css')]})).toMatchObject({fileCount:2,bytes:40,inventoryReady:true,contentValidated:false,browserTested:false,deployed:false});
 });
 it('fails closed on incomplete trees, missing/empty index, symlinks and sensitive paths',()=>{
  expect(inspectStaticSiteTree({truncated:true,tree:[file('public/index.html',0),file('public/evil.js',20,'120000'),file('public/token.json')]})).toMatchObject({inventoryReady:false,problems:expect.arrayContaining(['TREE_INCOMPLETE','EMPTY_INDEX_HTML','UNSUPPORTED_PUBLIC_ENTRY'])});
  expect(inspectStaticSiteTree({truncated:false,tree:[]})).toMatchObject({inventoryReady:false,problems:['INDEX_HTML_MISSING']});
 });
 it('reads the exact commit and exact tree using GET only',async()=>{
  const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
   expect(init?.method).toBe('GET');
   expect(new URL(String(url)).origin).toBe('https://api.github.com');
   return new Response(JSON.stringify(String(url).includes('/git/commits/')?{sha,tree:{sha:treeSha}}:{sha:treeSha,truncated:false,tree:[file('public/index.html')]}));
  });
  expect(await checkStaticSiteCommit({repository,sha,fetchImpl,token:''})).toMatchObject({sha,treeSha,inventoryReady:true});
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  await expect(checkStaticSiteCommit({repository,sha:'main',fetchImpl,token:''})).rejects.toMatchObject({code:'INVALID_GITHUB_REF'});
  expect(fetchImpl).toHaveBeenCalledTimes(2);
 });
});
