import {describe,it,expect,vi} from 'vitest';
import {createFirebaseLivePublisher} from './firebase-static-live.ts';
import {preparePreviewFiles} from './firebase-static-preview.ts';
const repository='umitalgan061-sudo/site-dental',siteId='hafize-site-dental',sha='a'.repeat(40);
const site='sites/'+siteId,live=site+'/channels/live',preview=site+'/channels/hafize-'+sha.slice(0,16);
const origin='https://'+siteId+'.web.app',previewOrigin='https://'+siteId+'--hafize-'+sha.slice(0,16)+'-abc.web.app';
const assets=[{path:'public/index.html',bytes:Buffer.from('<!doctype html><html><title>Test</title></html>')}];
const files=preparePreviewFiles(assets,sha).files;
function fixture(options:{current?:string;previewValid?:boolean;move?:boolean;publicReady?:boolean}={}){
 let current=options.current??null,gets=0;
 const calls:{url:string;method:string;body:unknown}[]=[];
 const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
  const u=new URL(String(url)),method=init?.method??'GET';
  expect(init?.redirect).toBe('error');
  const path=u.pathname.replace('/v1beta1/','');
  if(u.hostname.endsWith('.web.app')){
   expect(new Headers(init?.headers).has('Authorization')).toBe(false);
   const ready=u.origin===previewOrigin?options.previewValid!==false:current==='vnew'&&options.publicReady!==false;
   if(!ready)return new Response('',{status:404});
   return u.pathname==='/hafize-release.json'?Response.json({commit:sha}):new Response(assets[0]!.bytes.toString(),{headers:{'content-type':'text/html'}});
  }
  expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer mock-token-value');
  const body=typeof init?.body==='string'?JSON.parse(init.body):null;
  calls.push({url:String(url),method,body});
  if(method==='GET'&&path===live){gets++;if(options.move&&gets===2)current='external';return Response.json({name:live,url:origin,...(current?{release:{name:live+'/releases/r-'+current,version:{name:site+'/versions/'+current}}}:{})});}
  if(method==='GET'&&path===preview)return Response.json({name:preview,url:previewOrigin,release:{name:preview+'/releases/rp',version:{name:site+'/versions/vpreview'}}});
  if(method==='GET'&&path.endsWith('/files'))return Response.json({files:Object.entries(files).map(([path,hash])=>({path,hash,status:'ACTIVE'}))});
  if(method==='GET'&&path.includes('/versions/'))return Response.json({name:path,status:'FINALIZED'});
  if(method==='POST'&&path===site+'/versions')return Response.json({name:site+'/versions/vnew'});
  if(method==='POST'&&path.endsWith(':populateFiles'))return Response.json({uploadUrl:'https://upload-firebasehosting.googleapis.com/upload/'+site+'/versions/vnew/files',uploadRequiredHashes:Object.values(files)});
  if(u.hostname==='upload-firebasehosting.googleapis.com')return new Response('');
  if(method==='PATCH')return Response.json({name:site+'/versions/vnew',status:'FINALIZED'});
  if(method==='POST'&&path===live+'/releases'){current='vnew';return Response.json({name:live+'/releases/r-vnew',version:{name:site+'/versions/vnew'}});}
  throw Error('unexpected '+method+' '+u.href);
 });
 const service=createFirebaseLivePublisher({targets:[{repository,siteId}],getAccessToken:async()=> 'mock-token-value',fetchImpl});
 return {service,calls,fetchImpl,input:{repository,sha,assets,expectedVersion:options.current??'EMPTY',verifyMain:async()=>true}};
}
describe('independent production site release',()=>{
 it('verifies preview content and exact main, deploys new config, verifies public live index and release',async()=>{
  const f=fixture();
  expect(await f.service.publish(f.input)).toMatchObject({productionPublished:true,releaseAccepted:true,versionId:'vnew',url:origin});
  const version=f.calls.find(x=>x.method==='POST'&&x.url.endsWith('/versions'));
  expect(JSON.stringify(version?.body)).not.toContain('noindex');
  expect(f.calls.filter(x=>x.method==='POST'&&x.url.includes('/channels/live/releases'))).toHaveLength(1);
  expect(await f.service.publish(f.input)).toMatchObject({productionPublished:true,recoveredExisting:true});
  expect(f.calls.filter(x=>x.method==='POST'&&x.url.includes('/channels/live/releases'))).toHaveLength(1);
 });
 it('blocks a missing preview proof before any provider mutation',async()=>{
  const f=fixture({previewValid:false});
  await expect(f.service.publish(f.input)).rejects.toMatchObject({code:'SITE_LIVE_PREVIEW_NOT_VERIFIED'});
  expect(f.calls.every(x=>x.method==='GET')).toBe(true);
 });
 it('rejects wrong live version before mutation and stops when the live channel moves',async()=>{
  const f=fixture({current:'old'});
  await expect(f.service.publish({...f.input,expectedVersion:'EMPTY'})).rejects.toMatchObject({code:'SITE_LIVE_EXPECTED_VERSION_MISMATCH'});
  expect(f.calls.every(x=>x.method==='GET')).toBe(true);
  const moved=fixture({move:true});
  await expect(moved.service.publish(moved.input)).rejects.toMatchObject({code:'SITE_LIVE_STATE_MOVED'});
  expect(moved.calls.some(x=>x.method==='POST'&&x.url.includes('/channels/live/releases'))).toBe(false);
 });
 it('distinguishes release acceptance from CDN verification and rejects stale main',async()=>{
  const f=fixture({publicReady:false});
  expect(await f.service.publish(f.input)).toMatchObject({releaseAccepted:true,productionPublished:false});
  const stale=fixture();
  await expect(stale.service.publish({...stale.input,verifyMain:async()=>false})).rejects.toMatchObject({code:'SITE_LIVE_MAIN_MOVED'});
  expect(stale.fetchImpl).not.toHaveBeenCalled();
 });
 it('inspects live state without writes and rejects unconfigured targets',async()=>{
  const f=fixture({current:'old'});
  expect(await f.service.inspect(repository)).toMatchObject({currentVersion:'old',publishedContentVerified:false});
  await expect(f.service.inspect('umitalgan061-sudo/hafize')).rejects.toMatchObject({code:'SITE_LIVE_TARGET_NOT_CONFIGURED'});
  expect(f.calls).toHaveLength(1);
 });
});
