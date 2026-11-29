import {describe,it,expect,vi} from 'vitest';
import {createStaticSiteProvisioner,staticHostingProject} from './static-site-provision.ts';
const repository='umitalgan061-sudo/dis-hekimi-muayenehane',siteId='hafize-site-dental',projectNumber='123456789012';
const name='projects/'+projectNumber+'/sites/'+siteId;
const site={name,type:'USER_SITE',defaultUrl:'https://'+siteId+'.web.app'};
function fixture(exists=false){
 const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
  expect(new URL(String(url)).origin).toBe('https://firebasehosting.googleapis.com');
  expect(init?.redirect).toBe('error');
  if(init?.method==='POST'){expect(String(url)).toContain('/projects/'+projectNumber+'/sites?siteId='+siteId);exists=true;return Response.json(site);}
  expect(String(url)).toContain(name);
  return exists?Response.json(site):new Response('',{status:404});
 });
 const getAccessToken=vi.fn(async()=> 'mock-access-value');
 const run=createStaticSiteProvisioner({projectNumber,targets:[{repository,siteId}],getAccessToken,fetchImpl});
 return {run,fetchImpl,getAccessToken};
}
describe('dedicated static site provisioning',()=>{
 it('accepts numeric Firebase project identity only',()=>{
  expect(staticHostingProject(projectNumber)).toBe(projectNumber);
  for(const bad of ['projelerim-8fecd','../other','',null])expect(staticHostingProject(bad)).toBeNull();
 });
 it('does not create on status checks, creates once and verifies with a second GET',async()=>{
  const {run,fetchImpl}=fixture();
  expect(await run({repository,create:false})).toMatchObject({siteExists:false,created:false});
  expect(await run({repository,create:true})).toMatchObject({siteExists:true,created:true,productionPublished:false});
  expect(await run({repository,create:true})).toMatchObject({siteExists:true,created:false});
  expect(fetchImpl.mock.calls.map(([,i])=>i?.method)).toEqual(['GET','GET','POST','GET','GET']);
 });
 it('blocks other repositories before contacting a provider',async()=>{
  const {run,fetchImpl,getAccessToken}=fixture();
  await expect(run({repository:'umitalgan061-sudo/hafize',create:true})).rejects.toMatchObject({code:'SITE_PROVISION_TARGET_NOT_CONFIGURED'});
  expect(fetchImpl).not.toHaveBeenCalled();expect(getAccessToken).not.toHaveBeenCalled();
 });
 it('never creates after denied access or identity mismatch',async()=>{
  for(const response of [new Response('',{status:403}),Response.json({...site,type:'DEFAULT_SITE'}),Response.json({...site,name:'projects/999999/sites/'+siteId})]){
   const fetchImpl=vi.fn(async()=>response);
   const run=createStaticSiteProvisioner({projectNumber,targets:[{repository,siteId}],getAccessToken:async()=> 'mock-access-value',fetchImpl});
   await expect(run({repository,create:true})).rejects.toBeDefined();
   expect(fetchImpl).toHaveBeenCalledTimes(1);
  }
 });
});
