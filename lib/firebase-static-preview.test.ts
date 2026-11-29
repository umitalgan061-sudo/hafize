import {describe,it,expect,vi} from 'vitest';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createFirebasePreviewPublisher,preparePreviewFiles,previewTargets} from './firebase-static-preview.ts';
import {loadStaticSiteBundle} from './static-site-bundle.ts';
const repository='umitalgan061-sudo/dis-hekimi-muayenehane',siteId='hafize-site-dental',sha='a'.repeat(40);
const assets=[{path:'public/index.html',bytes:Buffer.from('<html lang="tr"><title>Demo</title></html>')}];
const targets=[{repository,siteId}];
describe('isolated Firebase preview',()=>{
 it('accepts only distinct dedicated repository and site mappings',()=>{
  expect(previewTargets(repository+'='+siteId,[repository])).toEqual(targets);
  expect(previewTargets(repository+'=hafize-ua',[repository])).toEqual([]);
  expect(previewTargets(repository+'='+siteId+','+repository+'='+siteId,[repository])).toEqual([]);
 });
 it('creates gzip SHA256 bundle and server-owned release marker',()=>{
  const b=preparePreviewFiles(assets,sha);
  for(const hash of Object.values(b.files))expect(createHash('sha256').update(b.uploads.get(hash)!).digest('hex')).toBe(hash);
  expect(JSON.parse(gunzipSync(b.uploads.get(b.files['/hafize-release.json']!)!).toString())).toEqual({commit:sha});
  expect(()=>preparePreviewFiles([{path:'public/../index.html',bytes:Buffer.from('x')}],sha)).toThrow();
  expect(()=>preparePreviewFiles([...assets,{path:'public/hafize-release.json',bytes:Buffer.from('x')}],sha)).toThrow();
  expect(()=>preparePreviewFiles([],sha)).toThrow();
 });
 it('creates and releases only a preview channel, without forwarding credentials to public URL',async()=>{
  const channel='hafize-'+sha.slice(0,16),channelName='sites/'+siteId+'/channels/'+channel,versionName='sites/'+siteId+'/versions/version1';
  const preview='https://'+siteId+'--'+channel+'-test.web.app';
  const calls:{url:string;method?:string;auth:string|null}[]=[];
  const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
   const u=String(url),method=init?.method;
   calls.push({url:u,method,auth:new Headers(init?.headers).get('Authorization')});
   if(u.startsWith(preview))return Response.json({commit:sha});
   if(method==='GET'&&u.endsWith(channelName))return new Response('',{status:404});
   if(u.includes('channels?'))return Response.json({name:channelName,url:preview,expireTime:'2026-11-30T00:00:00Z'});
   if(u.endsWith('/versions'))return Response.json({name:versionName});
   if(u.endsWith(':populateFiles'))return Response.json({uploadUrl:'https://upload-firebasehosting.googleapis.com/upload/'+versionName+'/files',uploadRequiredHashes:Object.values(preparePreviewFiles(assets,sha).files)});
   if(u.startsWith('https://upload-firebasehosting.googleapis.com/'))return new Response('');
   if(method==='PATCH')return Response.json({name:versionName,status:'FINALIZED'});
   if(u.includes('/releases?'))return Response.json({name:channelName+'/releases/release1',version:{name:versionName}});
   throw Error('Unexpected request');
  });
  const publish=createFirebasePreviewPublisher({targets,getAccessToken:async()=> 'mock-test-credential',fetchImpl});
  expect(await publish({repository,sha,assets})).toMatchObject({previewUrl:preview,markerVerified:true,releaseAccepted:true,productionPublished:false});
  expect(calls.at(-1)?.auth).toBeNull();
  expect(calls.filter(c=>c.url.includes('/releases?'))).toHaveLength(1);
  expect(calls.some(c=>c.url.includes('/channels/live')||c.url.includes('/sites/'+siteId+'/releases?'))).toBe(false);
 });
 it('rejects an unconfigured repo before credential or network calls',async()=>{
  const getAccessToken=vi.fn(async()=> 'mock-test-credential'),fetchImpl=vi.fn();
  await expect(createFirebasePreviewPublisher({targets,getAccessToken,fetchImpl})({repository:'other/site',sha,assets})).rejects.toMatchObject({code:'SITE_PREVIEW_TARGET_NOT_CONFIGURED'});
  expect(getAccessToken).not.toHaveBeenCalled();expect(fetchImpl).not.toHaveBeenCalled();
 });
 it('never follows provider-controlled upload redirects or unknown hashes',async()=>{
  const channel='hafize-'+sha.slice(0,16),channelName='sites/'+siteId+'/channels/'+channel,versionName='sites/'+siteId+'/versions/version1';
  const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
   expect(init?.redirect).toBe('error');
   const u=String(url);
   if(init?.method==='GET'&&u.endsWith(channelName))return new Response('',{status:404});
   if(u.includes('channels?'))return Response.json({name:channelName,url:'https://'+siteId+'--'+channel+'-test.web.app'});
   if(u.endsWith('/versions'))return Response.json({name:versionName});
   return Response.json({uploadUrl:'https://example.com/steal',uploadRequiredHashes:[]});
  });
  await expect(createFirebasePreviewPublisher({targets,getAccessToken:async()=> 'mock-test-credential',fetchImpl})({repository,sha,assets})).rejects.toMatchObject({code:'SITE_PREVIEW_UPLOAD_RESPONSE_INVALID'});
  expect(fetchImpl).toHaveBeenCalledTimes(4);
 });
 it('verifies every Git blob against exact tree and size before returning a bundle',async()=>{
  const bytes=assets[0]!.bytes,blobSha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),treeSha='b'.repeat(40);
  let tamper=false;
  const fetchImpl=vi.fn(async(url:URL|string)=>{
   const u=String(url);
   if(u.includes('/git/commits/'))return Response.json({sha,tree:{sha:treeSha}});
   if(u.includes('/git/trees/'))return Response.json({sha:treeSha,truncated:false,tree:[{path:'public/index.html',mode:'100644',type:'blob',sha:blobSha,size:bytes.length}]});
   return Response.json({sha:blobSha,encoding:'base64',size:bytes.length,content:(tamper?Buffer.from('x'):bytes).toString('base64')});
  });
  const input={repository,sha,allowedRepositories:[repository],fetchImpl};
  expect(await loadStaticSiteBundle(input)).toEqual(assets);
  tamper=true;
  await expect(loadStaticSiteBundle(input)).rejects.toMatchObject({code:'SITE_GITHUB_BLOB_MISMATCH'});
 });
});

it('reconciles an already released exact commit without another provider mutation',async()=>{
 const channel='hafize-'+sha.slice(0,16),channelName='sites/'+siteId+'/channels/'+channel,versionName='sites/'+siteId+'/versions/version1';
 const preview='https://'+siteId+'--'+channel+'-test.web.app';
 let valid=true;
 const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
  expect(init?.method).toBe('GET');
  if(String(url).startsWith(preview)){expect(new Headers(init?.headers).has('Authorization')).toBe(false);return Response.json({commit:valid?sha:'b'.repeat(40)});}
  return Response.json({name:channelName,url:preview,release:{name:channelName+'/releases/r1',version:{name:versionName}}});
 });
 const publish=createFirebasePreviewPublisher({targets,getAccessToken:async()=> 'mock-test-credential',fetchImpl});
 expect(await publish({repository,sha,assets})).toMatchObject({recoveredExisting:true,markerVerified:true});
 valid=false;
 await expect(publish({repository,sha,assets})).rejects.toMatchObject({code:'SITE_PREVIEW_EXISTING_CHANNEL_UNVERIFIED'});
 expect(fetchImpl).toHaveBeenCalledTimes(4);
});
