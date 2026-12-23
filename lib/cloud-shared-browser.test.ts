import {describe,it,expect,vi} from 'vitest';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {createCloudSharedBrowser,validCloudRequest,cloudGeneralWebEnabled,cloudCbsOnlyEnabled,cloudBrowserMode,CLOUD_SHARED_OPS} from './cloud-shared-browser.ts';

const owner={ownerId:'owner-private',sessionId:'session-private'};
const base={HAFIZE_BROWSER_WORKER_ORIGIN:'https://hafize-browser-worker.onrender.com',HAFIZE_BROWSER_WORKER_TOKEN:'b'.repeat(64)};
const on={...base,HAFIZE_CLOUD_GENERAL_WEB:'owner-only'};
const cbsOn={...base,HAFIZE_CLOUD_CBS_ONLY:'owner-only'};
const id='12345678-1234-1234-1234-123456789012';
const shared={id,url:'https://example.com/',seq:1,image:'/9j/AAAA',controller:'user'};

describe('cloud general-web gate in the main app',()=>{
 it('stays off and contacts nothing unless the owner-only value and a trusted worker are both set',async()=>{
  const f=vi.fn();
  for(const env of [base,{...on,HAFIZE_CLOUD_GENERAL_WEB:'true'},{...on,HAFIZE_BROWSER_WORKER_ORIGIN:'https://evil.example'},{HAFIZE_CLOUD_GENERAL_WEB:'owner-only'}]){
   const c=createCloudSharedBrowser(env,f);
   expect(c.enabled).toBe(false);
   await expect(c.execute(owner,{op:'open',url:'hafize:yeni-sekme'})).rejects.toMatchObject({code:'CLOUD_GENERAL_WEB_DISABLED',status:503});
  }
  expect(f).not.toHaveBeenCalled();
  expect(cloudGeneralWebEnabled(on)).toBe(true);
  expect(cloudGeneralWebEnabled({HAFIZE_CLOUD_GENERAL_WEB:'1'})).toBe(false);
 });
 it('CBS-only mode admits only the ABB agricultural application path and uses a distinct worker purpose',async()=>{
  expect(cloudBrowserMode(cbsOn)).toBe('cbs-only');
  expect(cloudCbsOnlyEnabled(cbsOn)).toBe(true);
  expect(cloudCbsOnlyEnabled(on)).toBe(false);
  expect(validCloudRequest({op:'navigate',id,url:'https://cbs.ankara.bel.tr/tarimsalcbs/en/'},'cbs-only')).toBe(true);
  for(const url of ['https://example.com/','https://cbs.ankara.bel.tr/','https://cbs.ankara.bel.tr/tarimsalcbs-evil/','http://cbs.ankara.bel.tr/tarimsalcbs/en/']){
   expect(validCloudRequest({op:'navigate',id,url},'cbs-only'),url).toBe(false);
  }
  const f=vi.fn(async()=>Response.json(shared));
  const c=createCloudSharedBrowser(cbsOn,f);
  expect(c.enabled).toBe(true);expect(c.mode).toBe('cbs-only');expect(c.cbsOnlyEnabled).toBe(true);expect(c.generalWebEnabled).toBe(false);
  await c.execute(owner,{op:'frame',id});
  const [,init]=f.mock.calls[0] as unknown as [string,RequestInit];
  expect((init.headers as Record<string,string>)['X-Browser-Purpose']).toBe('owner-cbs-only');
 });
 it('forwards only the shared-tab operations, and opens only the blank tab',()=>{
  expect(CLOUD_SHARED_OPS).toEqual(['open','agent','control','input','frame','navigate','history','tab','close']);
  expect(validCloudRequest({op:'open',url:'hafize:yeni-sekme'})).toBe(true);
  for(const bad of [
   {op:'open',url:'https://example.com/'},{op:'open',url:'hafize-test:sehir-arama'},{op:'open',url:'hafize:yeni-sekme',fresh:true},
   {op:'probe'},{op:'evaluate',id,script:'1'},{op:'cdp',id,method:'Runtime.evaluate'},{op:'shell',id},
   {op:'frame'},{op:'frame',id:'x'},
   {op:'navigate',id,url:'http://example.com/'},{op:'navigate',id,url:'https://127.0.0.1/'},{op:'navigate',id,url:'https://localhost/'},{op:'navigate',id,url:'https://user:pw@example.com/'},{op:'navigate',id,url:'file:///etc/passwd'},
   {op:'tab',id,action:'open',url:'https://10.0.0.1/'},
   {op:'input',id,action:{kind:'text',text:'x'.repeat(5000)}},
   null,[],'open'
  ])expect(validCloudRequest(bad),JSON.stringify(bad)).toBe(false);
  for(const ok of [{op:'frame',id},{op:'navigate',id,url:'https://example.com/a'},{op:'tab',id,action:'switch',index:1},{op:'history',id,direction:'back'},{op:'control',id,kind:'take'},{op:'close',id}])expect(validCloudRequest(ok),JSON.stringify(ok)).toBe(true);
 });
 it('binds to hashed owner and session, marks the owner purpose and never sends raw ids',async()=>{
  const f=vi.fn(async()=>Response.json(shared));
  const c=createCloudSharedBrowser(on,f);
  expect(c.enabled).toBe(true);
  expect(await c.execute(owner,{op:'frame',id})).toEqual(shared);
  const [target,init]=f.mock.calls[0] as unknown as [string,RequestInit];
  expect(target).toBe(on.HAFIZE_BROWSER_WORKER_ORIGIN+'/v1/session');
  expect(init.redirect).toBe('error');
  const h=new Headers(init.headers);
  expect(h.get('x-browser-scope')).toMatch(/^[a-f0-9]{64}$/);
  expect(h.get('x-browser-owner')).toMatch(/^[a-f0-9]{64}$/);
  expect(h.get('x-browser-purpose')).toBe('owner-general-web');
  expect(JSON.stringify([target,init])).not.toContain('owner-private');
  expect(JSON.stringify([target,init])).not.toContain('session-private');
 });
 it('restates an agent command deadline with the server clock, not the browser clock',async()=>{
  const f=vi.fn(async()=>Response.json(shared));
  const c=createCloudSharedBrowser(on,f);
  const before=Date.now();
  await c.execute(owner,{op:'agent',id,generation:1,revision:null,actionId:'12345678-1234-1234-1234-123456789abc',expires:before+14_999,action:{kind:'observe'}}).catch(()=>{});
  const sent=JSON.parse(String((f.mock.calls[0] as unknown as [string,RequestInit])[1].body));
  expect(sent.expires).toBeGreaterThanOrEqual(before+12_000);
  expect(sent.expires).toBeLessThanOrEqual(Date.now()+12_000);
  expect(sent).toMatchObject({op:'agent',id,generation:1,action:{kind:'observe'}});
 });
 it('passes a control answer through, though it names no session',async()=>{
  const f=vi.fn(async()=>Response.json({controller:'agent',generation:3,approval:null,extra:'dropped'}));
  const c=createCloudSharedBrowser(on,f);
  expect(await c.execute(owner,{op:'control',id,kind:'return'})).toEqual({controller:'agent',generation:3,approval:null});
  f.mockResolvedValueOnce(Response.json({controller:'root',generation:3}));
  await expect(c.execute(owner,{op:'control',id,kind:'take'})).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
 });
 it('refuses connectors, a wrong session in the answer and unknown worker errors',async()=>{
  const f=vi.fn(async()=>Response.json(shared));
  const c=createCloudSharedBrowser(on,f);
  await expect(c.execute({ownerId:'connector:x',sessionId:'s'},{op:'frame',id})).rejects.toMatchObject({code:'AUTH_REQUIRED'});
  await expect(c.execute(owner,{op:'open',url:'https://example.com/'})).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
  expect(f).not.toHaveBeenCalled();
  f.mockResolvedValueOnce(Response.json({...shared,id:'00000000-0000-0000-0000-000000000000'}));
  await expect(c.execute(owner,{op:'frame',id})).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
  f.mockResolvedValueOnce(Response.json({error:'BROWSER_MEMORY_PRESSURE',detail:'x'},{status:503}));
  await expect(c.execute(owner,{op:'frame',id})).rejects.toMatchObject({code:'BROWSER_MEMORY_PRESSURE',status:503});
  f.mockResolvedValueOnce(Response.json({error:'SECRET_INTERNAL'},{status:500}));
  await expect(c.execute(owner,{op:'frame',id})).rejects.toMatchObject({code:'BROWSER_WORKER_FAILED'});
  f.mockResolvedValueOnce(new Response('x'.repeat(2_200_000),{headers:{'content-type':'application/json'}}));
  await expect(c.execute(owner,{op:'frame',id})).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
  f.mockRejectedValueOnce(new Error('down'));
  await expect(c.execute(owner,{op:'frame',id})).rejects.toMatchObject({code:'BROWSER_WORKER_UNREACHABLE'});
 });
});

describe('owner-only route and guard wiring',()=>{
 it('is owner-only, session and CSRF protected and answers the probe without waking the worker',()=>{
  const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
  const at=server.indexOf("url.pathname==='/api/browser/cloud'");
  expect(at).toBeGreaterThan(0);
  const route=server.slice(at,at+2200);
  expect(route).toContain('allowSafeGitHubAutonomy(');
  expect(route).toContain("'CLOUD_BROWSER_OWNER_REQUIRED'");
  expect(route).toContain('readJson(req, 4096)');
  expect(route).toContain('cbsOnly:CLOUD_SHARED_BROWSER.cbsOnlyEnabled');
  expect(route.indexOf("body.op==='probe'")).toBeLessThan(route.indexOf('CLOUD_SHARED_BROWSER.execute'));
  const guard=readFileSync(new URL('./production-guard.ts',import.meta.url),'utf8');
  expect(guard).toMatch(/protectedPath[\s\S]*'\/api\/browser\/cloud'/);
  expect(readFileSync(new URL('./remote-browser-client.ts',import.meta.url),'utf8')).not.toContain('owner-general-web');
 });
});

async function freePort(){return await new Promise<number>(resolve=>{const s=createServer();s.listen(0,'127.0.0.1',()=>{const p=(s.address() as {port:number}).port;s.close(()=>resolve(p));});});}
async function startWorker(extra:Record<string,string>){
 const port=await freePort();
 const child=spawn(process.execPath,['browser-worker/server.mjs'],{cwd:new URL('..',import.meta.url),env:{PATH:process.env.PATH,PORT:String(port),HAFIZE_BROWSER_WORKER_TOKEN:'c'.repeat(64),...extra},stdio:['ignore','pipe','pipe']});
 await new Promise<void>((resolve,reject)=>{const t=setTimeout(()=>reject(Error('worker did not start')),15000);child.stdout.on('data',d=>{if(String(d).includes('"ready"')){clearTimeout(t);resolve();}});child.once('exit',c=>{clearTimeout(t);reject(Error('exit '+c));});});
 const post=(body:unknown,purpose?:string)=>fetch(`http://127.0.0.1:${port}/v1/session`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+'c'.repeat(64),'X-Browser-Scope':'d'.repeat(64),'X-Browser-Owner':'e'.repeat(64),...(purpose?{'X-Browser-Purpose':purpose}:{})},body:JSON.stringify(body)});
 return {child,port,post,health:async()=>await (await fetch(`http://127.0.0.1:${port}/health`)).json()};
}
describe('cloud worker general-web flag (real worker process)',()=>{
 it('is off by default: no general-web tab even with the owner purpose',async()=>{
  const w=await startWorker({});
  try{
   expect((await w.health()).generalWeb).toBe(false);
   for(const purpose of [undefined,'owner-general-web']){
    const r=await w.post({op:'open',url:'hafize:yeni-sekme'},purpose);
    expect(r.status).toBe(403);expect(await r.json()).toEqual({error:'BROWSER_TARGET_NOT_ALLOWED'});
   }
   const steer=await w.post({op:'navigate',id,url:'https://example.com/'},'owner-general-web');
   expect(steer.status).toBe(403);
  }finally{w.child.kill('SIGKILL');}
 },30000);
 it('CBS-only worker mode stays isolated from general-web purposes',async()=>{
  const w=await startWorker({HAFIZE_BROWSER_WORKER_CBS_ONLY:'owner-only'});
  try{
   expect((await w.health()).generalWeb).toBe(false);
   expect((await w.health()).cbsOnly).toBe(true);
   for(const purpose of [undefined,'owner-general-web','owner-general-web-x']){
    const r=await w.post({op:'open',url:'hafize:yeni-sekme'},purpose);
    expect(r.status).toBe(403);expect(await r.json()).toEqual({error:'BROWSER_TARGET_NOT_ALLOWED'});
   }
  }finally{w.child.kill('SIGKILL');}
 },30000);
 it('with the flag on, the shared map viewer still cannot open or steer a general-web tab',async()=>{
  const w=await startWorker({HAFIZE_BROWSER_WORKER_GENERAL_WEB:'owner-only'});
  try{
   expect((await w.health()).generalWeb).toBe(true);
   for(const body of [{op:'open',url:'hafize:yeni-sekme'},{op:'agent',id},{op:'control',id,kind:'take'},{op:'navigate',id,url:'https://example.com/'},{op:'history',id,direction:'back'},{op:'tab',id,action:'switch',index:0}]){
    for(const purpose of [undefined,'map','owner-general-web-x','OWNER-GENERAL-WEB']){
     const r=await w.post(body,purpose);
     expect(r.status,JSON.stringify([body,purpose])).toBe(403);
    }
   }
   // With the owner purpose the request reaches the session manager (here: an unknown session).
   const known=await w.post({op:'navigate',id,url:'https://example.com/'},'owner-general-web');
   expect(known.status).toBe(404);expect(await known.json()).toEqual({error:'BROWSER_SESSION_EXPIRED'});
  }finally{w.child.kill('SIGKILL');}
 },30000);
});
