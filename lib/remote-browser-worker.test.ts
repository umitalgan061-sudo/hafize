import {describe,it,expect,vi} from 'vitest';
import {allowedHost,allowedIp,connectTarget,targetUrl,cbsWebUrl,inputAction,IDLE_MS,privateMapPin,approvedMapAddress} from '../browser-worker/policy.mjs';
import {createSessionManager} from '../browser-worker/session.mjs';
import {createEgressProxy} from '../browser-worker/egress.mjs';
import net from 'node:net';
const url='https://kentrehberi.ankara.bel.tr/';
const a='a'.repeat(64),b='b'.repeat(64);
const fake=()=>{
 const close=vi.fn(async()=>{});
 const send=vi.fn(async(method:string)=>method==='Page.captureScreenshot'?{data:'/9j/AAAA'}:{});
 const page={send,close,waitForLoad:vi.fn(async()=>true),evaluate:vi.fn(async()=>url)};
 const browser={openPage:vi.fn(async()=>page)};
 return {browser,page,send,close};
};
describe('browser worker security policy',()=>{
 it('accepts only intended top-level HTTPS site and map subresource domains',()=>{
  expect(targetUrl(url+'#map')).toBe(url+'#map');
  expect(cbsWebUrl('https://cbs.ankara.bel.tr/tarimsalcbs/en/')).toBe('https://cbs.ankara.bel.tr/tarimsalcbs/en/');
  for(const u of ['https://cbs.ankara.bel.tr/','https://cbs.ankara.bel.tr/tarimsalcbs-evil/','https://cbs.ankara.bel.tr.evil.org/tarimsalcbs/en/','http://cbs.ankara.bel.tr/tarimsalcbs/en/','https://user@cbs.ankara.bel.tr/tarimsalcbs/en/','https://cbs.ankara.bel.tr:8443/tarimsalcbs/en/'])expect(cbsWebUrl(u)).toBeNull();
  for(const u of ['https://kentrehberi.ankara.bel.tr.evil.com/','https://user@kentrehberi.ankara.bel.tr/','http://kentrehberi.ankara.bel.tr/','https://127.0.0.1/','file:///etc/passwd','https://kentrehberi.ankara.bel.tr:8080/'])expect(targetUrl(u)).toBeNull();
  expect(allowedHost('services.arcgisonline.com')).toBe(true);
  expect(allowedHost('arcgisonline.com.evil.org')).toBe(false);
  expect(connectTarget('kentrehberi.ankara.bel.tr:443')).toBe('kentrehberi.ankara.bel.tr');
  for(const host of ['localhost:443','127.0.0.1:443','kentrehberi.ankara.bel.tr:80','bad.example.com:443','[::1]:443'])expect(connectTarget(host)).toBeNull();
 });
 it('limits CBS browser sessions to the exact public agricultural app path',async()=>{
  const f=fake(),m=createSessionManager({browser:f.browser,cbsOnly:true,allowKeyboard:true,pause:async()=>{}});
  const opened=await m.execute(a,{op:'open',url:'hafize:yeni-sekme'});
  expect(opened).toMatchObject({mode:'remote-interactive',url:'hafize:yeni-sekme'});
  await m.execute(a,{op:'control',id:opened.id,kind:'take'});
  await expect(m.execute(a,{op:'navigate',id:opened.id,url:'https://example.com/'})).rejects.toMatchObject({code:'BROWSER_TARGET_NOT_ALLOWED',status:403});
  await expect(m.execute(a,{op:'navigate',id:opened.id,url:'https://cbs.ankara.bel.tr/'})).rejects.toMatchObject({code:'BROWSER_TARGET_NOT_ALLOWED',status:403});
  await expect(m.execute(a,{op:'navigate',id:opened.id,url:'https://cbs.ankara.bel.tr/tarimsalcbs/en/'})).resolves.toMatchObject({mode:'remote-interactive'});
  expect(f.send).toHaveBeenCalledWith('Page.navigate',{url:'https://cbs.ankara.bel.tr/tarimsalcbs/en/'});
  await m.dispose();
 });
 it('denies reserved addresses and validates bounded input',()=>{
  for(const ip of ['10.0.0.1','127.0.0.1','169.254.169.254','100.64.0.1','192.168.1.1','::1','::ffff:127.0.0.1','192.0.0.1'])expect(allowedIp(ip)).toBe(false);
  expect(allowedIp('8.8.8.8')).toBe(true);
  expect(inputAction({kind:'click',x:40,y:50})).toEqual({kind:'click',x:40,y:50});
  for(const x of [{kind:'click',x:1100,y:1},{kind:'wheel',x:1,y:1,delta:9999},{kind:'click',x:1,y:2,script:'x'},{kind:'eval',code:'x'},{kind:'drag',x:1,y:1,toX:Infinity,toY:1}])expect(inputAction(x)).toBeNull();
 });
 it('rejects a private DNS response before dialing and non-allowlisted CONNECT',async()=>{
  const resolve=vi.fn(async()=>[{address:'127.0.0.1',family:4}]);
  const dial=vi.fn();
  const proxy=createEgressProxy({resolve,dial});const address=new URL(await proxy.start());
  const connect=(host:string)=>new Promise<string>((resolve,reject)=>{
   const sock=net.connect(Number(address.port),'127.0.0.1',()=>sock.write('CONNECT '+host+' HTTP/1.1\r\nHost: '+host+'\r\n\r\n'));
   let data='';sock.setTimeout(2000,()=>{sock.destroy();reject(Error('timeout'));});sock.on('data',chunk=>{data+=chunk;});sock.on('end',()=>{sock.destroy();resolve(data);});sock.on('error',reject);
  });
  try{expect(await connect('kentrehberi.ankara.bel.tr:443')).toContain('403');expect(await connect('example.org:443')).toContain('403');expect(resolve).toHaveBeenCalledTimes(1);expect(dial).not.toHaveBeenCalled();}finally{proxy.close();}
 });
});
describe('single isolated browser session',()=>{
 it('isolates owner/session scope and uses CDP input only after authorized open',async()=>{
  const f=fake(),m=createSessionManager({browser:f.browser,pause:async()=>{}});
  const first=await m.execute(a,{op:'open',url});
  expect(first).toMatchObject({mode:'remote-interactive',seq:1,width:1100,height:800,url});
  await expect(m.execute(b,{op:'frame',id:first.id})).rejects.toMatchObject({code:'BROWSER_SESSION_EXPIRED'});
  await expect(m.execute(b,{op:'open',url})).rejects.toMatchObject({code:'BROWSER_OCCUPIED'});
  const next=await m.execute(a,{op:'input',id:first.id,action:{kind:'drag',x:10,y:20,toX:100,toY:200}});
  expect(next.seq).toBe(2);
  expect(f.send).toHaveBeenCalledWith('Input.dispatchMouseEvent',expect.objectContaining({type:'mouseReleased',x:100,y:200}));
  await expect(m.execute(a,{op:'input',id:first.id,action:{kind:'eval',code:'x'}})).rejects.toMatchObject({code:'BROWSER_INPUT_INVALID'});
  await expect(m.execute(a,{op:'close',id:first.id})).resolves.toEqual({closed:true});
  expect(f.close).toHaveBeenCalledOnce();
 });
 it('expires idle sessions and closes on redirect away from approved origin',async()=>{
  let time=0;const f=fake(),m=createSessionManager({browser:f.browser,now:()=>time,pause:async()=>{}});
  const first=await m.execute(a,{op:'open',url});time=IDLE_MS+1;await m.reap();
  expect(f.close).toHaveBeenCalledOnce();
  await expect(m.execute(a,{op:'frame',id:first.id})).rejects.toMatchObject({code:'BROWSER_SESSION_EXPIRED'});
  f.page.evaluate.mockResolvedValueOnce('https://other.example/');
  await expect(m.execute(a,{op:'open',url})).rejects.toMatchObject({code:'BROWSER_TARGET_CHANGED'});
  expect(f.close).toHaveBeenCalledTimes(2);
 });
});

describe('recovery and bounded operation lifetime',()=>{
 it('reuses retry of the same opening without duplicating Chromium, replaces an older same-owner session without sharing frames',async()=>{
  const f=fake(),m=createSessionManager({browser:f.browser,pause:async()=>{}});
  const owner='c'.repeat(64);
  const first=await m.execute(a,{op:'open',url},owner);
  const retry=await m.execute(a,{op:'open',url},owner);
  expect(retry.id).toBe(first.id);
  expect(f.browser.openPage).toHaveBeenCalledOnce();
  const replaced=await m.execute(b,{op:'open',url},owner);
  expect(replaced.id).not.toBe(first.id);
  expect(f.close).toHaveBeenCalledOnce();
  await expect(m.execute(a,{op:'frame',id:replaced.id},owner)).rejects.toMatchObject({code:'BROWSER_SESSION_EXPIRED'});
  await expect(m.execute(a,{op:'close',id:replaced.id},owner)).resolves.toEqual({closed:true});
  expect(f.close).toHaveBeenCalledOnce();
 });
 it('does not renew an idle lease through automatic frame polling',async()=>{
  let time=0;const f=fake(),m=createSessionManager({browser:f.browser,now:()=>time,pause:async()=>{}});
  const first=await m.execute(a,{op:'open',url});
  time=IDLE_MS-10;await m.execute(a,{op:'frame',id:first.id});
  time=IDLE_MS+1;await m.reap();
  expect(f.close).toHaveBeenCalledOnce();
  expect(m.snapshot().state).toBe('idle');
 });
 it('distinguishes starting from another owner and reports a stalled open instead of hanging forever',async()=>{
  const browser={openPage:vi.fn(()=>new Promise(()=>{}))},onStall=vi.fn(),report=vi.fn();
  const m=createSessionManager({browser,operationMs:15,onStall,report});
  const first=m.execute(a,{op:'open',url});
  await expect(m.execute(a,{op:'open',url})).rejects.toMatchObject({code:'BROWSER_STARTING'});
  await expect(m.execute(b,{op:'open',url})).rejects.toMatchObject({code:'BROWSER_OCCUPIED'});
  await expect(first).rejects.toMatchObject({code:'BROWSER_OPERATION_TIMEOUT'});
  expect(onStall).toHaveBeenCalledOnce();
  expect(m.snapshot().state).toBe('recovering');
  await expect(m.execute(a,{op:'open',url})).rejects.toMatchObject({code:'BROWSER_RECOVERING'});
  expect(JSON.stringify(report.mock.calls)).not.toContain(a);
 });
 it('a failed input or frame clears its broken context and can be reopened',async()=>{
  const f=fake(),m=createSessionManager({browser:f.browser,pause:async()=>{}});
  const first=await m.execute(a,{op:'open',url});
  f.page.evaluate.mockRejectedValueOnce(Error('disconnected'));
  await expect(m.execute(a,{op:'frame',id:first.id})).rejects.toThrow('disconnected');
  expect(f.close).toHaveBeenCalledOnce();
  expect(m.snapshot().state).toBe('idle');
  expect((await m.execute(a,{op:'open',url})).id).not.toBe(first.id);
 });
});

describe('explicit local map address pin',()=>{
 it('allows only a single independently approved RFC1918 IPv4 at the exact hostname',()=>{
  const host='kentrehberi.ankara.bel.tr',pin='10.20.30.40',rec=(address:string)=>({address,family:4});
  for(const x of ['127.0.0.1','169.254.169.254','100.64.0.1','192.0.0.1','8.8.8.8','10.0.0.0/8','::1'])expect(privateMapPin(x)).toBeNull();
  expect(privateMapPin(pin)).toBe(pin);
  expect(approvedMapAddress(host,[rec(pin)],'')).toBeNull();
  expect(approvedMapAddress(host,[rec(pin)],pin)).toBe(pin);
  expect(approvedMapAddress(host,[rec('10.20.30.41')],pin)).toBeNull();
  expect(approvedMapAddress(host,[rec(pin),rec('8.8.8.8')],pin)).toBeNull();
  expect(approvedMapAddress('other.ankara.bel.tr',[rec(pin)],pin)).toBeNull();
  expect(approvedMapAddress('services.arcgisonline.com',[rec('8.8.8.8')],pin)).toBe('8.8.8.8');
 });
 it('classifies Chromium network failures without logging URLs or raw error details',async()=>{
  const f=fake(),report=vi.fn(),manager=createSessionManager({browser:f.browser,report,pause:async()=>{}});
  f.send.mockImplementation(async(method:string)=>method==='Page.navigate'?{errorText:'net::ERR_BLOCKED_BY_CLIENT'}:{});
  await expect(manager.execute(a,{op:'open',url})).rejects.toMatchObject({code:'BROWSER_NETWORK_BLOCKED'});
  expect(report).toHaveBeenCalledWith({event:'navigation_failed',networkCode:'net::ERR_BLOCKED_BY_CLIENT'});
  expect(JSON.stringify(report.mock.calls)).not.toContain(url);
 });
});

describe('local-only ordinary text and keyboard input',()=>{
 it('rejects text and key commands by default and validates local payloads',()=>{
  expect(inputAction({kind:'text',text:'Ankara'})).toBeNull();
  expect(inputAction({kind:'key',key:'Enter'})).toBeNull();
  expect(inputAction({kind:'text',text:'Çankaya'},true)).toEqual({kind:'text',text:'Çankaya'});
  for(const action of [{kind:'text',text:'a'.repeat(513)},{kind:'text',text:'a\nb'},{kind:'key',key:'F12'},{kind:'key',key:'Enter',modifiers:4}])expect(inputAction(action,true)).toBeNull();
 });
 it('uses fixed focus checks and CDP insertion, denies sensitive fields and does not log text',async()=>{
  const f=fake(),report=vi.fn(),m=createSessionManager({browser:f.browser,allowKeyboard:true,pause:async()=>{},report});
  const frame=await m.execute(a,{op:'open',url});
  f.page.evaluate.mockResolvedValueOnce('editable');
  await m.execute(a,{op:'input',id:frame.id,action:{kind:'text',text:'Çankaya'}});
  expect(f.send).toHaveBeenCalledWith('Input.insertText',{text:'Çankaya'});
  f.page.evaluate.mockResolvedValueOnce('sensitive');
  await expect(m.execute(a,{op:'input',id:frame.id,action:{kind:'text',text:'denied'}})).rejects.toMatchObject({code:'BROWSER_TEXT_FIELD_REQUIRED'});
  expect(f.send).not.toHaveBeenCalledWith('Input.insertText',{text:'denied'});
  expect(f.close).not.toHaveBeenCalled();
  expect(JSON.stringify(report.mock.calls)).not.toContain('Çankaya');
 });
});
