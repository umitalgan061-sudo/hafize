import {describe,it,expect,vi} from 'vitest';
import {inspectSiteRepository} from './static-site-repo-readiness.ts';
const repository='umitalgan061-sudo/site-dental',sha='a'.repeat(40);
describe('static repository preflight',()=>{
 it('reads exact main and does not claim write access',async()=>{
  const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
   expect(init?.method).toBe('GET');
   return Response.json(String(url).endsWith('/main')?{ref:'refs/heads/main',object:{type:'commit',sha}}:{full_name:repository,default_branch:'main'});
  });
  expect(await inspectSiteRepository({repository,allowedRepositories:[repository],fetchImpl})).toMatchObject({readable:true,mainReady:true,sha,writeVerified:false});
 });
 it('distinguishes uninitialized main from repo access failure',async()=>{
  const fetchImpl=vi.fn(async(url:URL|string)=>String(url).endsWith('/main')?new Response('',{status:404}):Response.json({full_name:repository,default_branch:'main'}));
  expect(await inspectSiteRepository({repository,allowedRepositories:[repository],fetchImpl})).toMatchObject({readable:true,mainReady:false,reason:'SITE_REPO_INITIALIZE_MAIN'});
  await expect(inspectSiteRepository({repository,allowedRepositories:[repository],fetchImpl:async()=>new Response('',{status:404})})).rejects.toMatchObject({code:'SITE_REPO_PROVIDER_HTTP',status:404});
 });
 it('blocks unconfigured repositories without network',async()=>{
  const fetchImpl=vi.fn();
  await expect(inspectSiteRepository({repository,allowedRepositories:[],fetchImpl})).rejects.toMatchObject({code:'SITE_REPO_NOT_CONFIGURED'});
  expect(fetchImpl).not.toHaveBeenCalled();
 });
});
