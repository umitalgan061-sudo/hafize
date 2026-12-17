import {describe,expect,it,vi} from 'vitest';
import net from 'node:net';
import {connectTarget,publicWebHost,publicWebUrl,approvedMapAddress} from '../browser-worker/policy.mjs';
import {createEgressProxy} from '../browser-worker/egress.mjs';
import {createSessionManager} from '../browser-worker/session.mjs';
import {decideBrowserStep,parseStepDecision,parseStepRequest,MAX_AGENT_STEPS,MAX_WEB_AGENT_STEPS,type StepRequest} from './browser-agent-step.ts';

// General web on the owner's own computer: every layer below must still keep
// Chromium away from loopback, the LAN, cloud metadata and intranet names.
describe('general web address policy',()=>{
 it('accepts public DNS names over https on the default port only',()=>{
  expect(publicWebUrl('https://www.google.com/search?q=otel')).toBe('https://www.google.com/search?q=otel');
  expect(publicWebUrl('https://duckduckgo.com/html/?q=eski%C5%9Fehir')).toBe('https://duckduckgo.com/html/?q=eski%C5%9Fehir');
  for(const url of [
   'http://example.com/','https://example.com:8443/','https://user:pw@example.com/','ftp://example.com/','file:///etc/passwd','javascript:alert(1)',
   'https://127.0.0.1/','https://10.0.0.8/','https://192.168.1.1/','https://169.254.169.254/latest/meta-data/','https://[::1]/','https://[fd00::1]/','https://2130706433/','https://0x7f000001/',
   'https://localhost/','https://foo.localhost/','https://printer.local/','https://metadata.google.internal/','https://wiki.corp/','https://router.lan/','https://nas.home.arpa/','https://intranet/','https://a.b\\c/','https://exa mple.com/','https://example.com/\u0000'
  ])expect(publicWebUrl(url),url).toBeNull();
 });
 it('treats a CONNECT target as general web only behind the flag',()=>{
  expect(connectTarget('example.com:443')).toBeNull();
  expect(connectTarget('example.com:443',{generalWeb:true})).toBe('example.com');
  expect(connectTarget('kentrehberi.ankara.bel.tr:443',{generalWeb:false})).toBe('kentrehberi.ankara.bel.tr');
  for(const target of ['example.com:80','example.com:8443','127.0.0.1:443','[::1]:443','169.254.169.254:443','localhost:443','metadata.google.internal:443','printer.local:443','example.com'])expect(connectTarget(target,{generalWeb:true}),target).toBeNull();
  expect(publicWebHost('xn--eskiehir-1ua.com')).toBe(true);
  expect(publicWebHost('a'.repeat(64)+'.com')).toBe(false);
 });
 it('pins only all-public IPv4 answers, so DNS rebinding and IPv6 fail closed',()=>{
  expect(approvedMapAddress('example.com',[{address:'93.184.215.14',family:4}],'')).toBe('93.184.215.14');
  for(const records of [
   [{address:'127.0.0.1',family:4}],[{address:'169.254.169.254',family:4}],[{address:'10.1.2.3',family:4}],[{address:'100.64.0.1',family:4}],[{address:'0.0.0.0',family:4}],
   [{address:'93.184.215.14',family:4},{address:'192.168.0.10',family:4}],
   [{address:'2606:2800:220:1::1',family:6}],[{address:'::ffff:127.0.0.1',family:6}],[]
  ])expect(approvedMapAddress('example.com',records,''),JSON.stringify(records)).toBeNull();
 });
});

describe('general web egress proxy',()=>{
 const harness=async(answers:Record<string,unknown>,generalWeb=true)=>{
  // A real TCP endpoint stands in for the internet; the fake dialer records which IP the proxy chose.
  const upstream=net.createServer(sock=>sock.end('pong'));await new Promise<void>(r=>upstream.listen(0,'127.0.0.1',r));
  const port=(upstream.address() as net.AddressInfo).port;
  const resolve=vi.fn(async(host:string)=>{const a=answers[host];if(a instanceof Error)throw a;if(a==='hang')return new Promise(()=>{});return a??[];});
  const dial=vi.fn((_o:{host:string})=>net.connect(port,'127.0.0.1'));
  const proxy=createEgressProxy({resolve,dial,generalWeb});const address=new URL(await proxy.start());
  const connect=(host:string)=>new Promise<string>((ok,reject)=>{
   const sock=net.connect(Number(address.port),'127.0.0.1',()=>sock.write('CONNECT '+host+' HTTP/1.1\r\nHost: '+host+'\r\n\r\n'));
   let data='';sock.setTimeout(7000,()=>{sock.destroy();reject(Error('timeout'));});sock.on('data',c=>{data+=c;});sock.on('end',()=>{sock.destroy();ok(data);});sock.on('close',()=>ok(data));sock.on('error',reject);
  });
  return {resolve,dial,connect,close(){proxy.close();upstream.close();}};
 };
 it('tunnels a public site through the resolved public IPv4 address',async()=>{
  const h=await harness({'example.com':[{address:'93.184.215.14',family:4}]});
  try{
   const reply=await h.connect('example.com:443');
   expect(reply).toContain('200 Connection Established');
   expect(reply).toContain('pong');
   expect(h.resolve).toHaveBeenCalledWith('example.com',{all:true,family:4});
   expect(h.dial).toHaveBeenCalledWith({host:'93.184.215.14',port:443,family:4});
  }finally{h.close();}
 });
 it('refuses names that resolve to loopback, LAN, CGNAT or metadata, and mixed answers',async()=>{
  const h=await harness({
   'loop.example':[{address:'127.0.0.1',family:4}],'meta.example':[{address:'169.254.169.254',family:4}],'lan.example':[{address:'192.168.1.20',family:4}],
   'cgnat.example':[{address:'100.100.100.100',family:4}],'rebind.example':[{address:'93.184.215.14',family:4},{address:'10.0.0.5',family:4}],'v6only.example':[],'fail.example':Object.assign(Error('x'),{code:'ENOTFOUND'})
  });
  try{
   for(const host of ['loop.example','meta.example','lan.example','cgnat.example','rebind.example','v6only.example','fail.example'])expect(await h.connect(host+':443'),host).toContain('403');
   expect(h.dial).not.toHaveBeenCalled();
  }finally{h.close();}
 });
 it('refuses literals, local names and other ports before any DNS lookup',async()=>{
  const h=await harness({});
  try{
   for(const target of ['127.0.0.1:443','[::1]:443','169.254.169.254:443','localhost:443','printer.local:443','metadata.google.internal:443','example.com:80','example.com:22'])expect(await h.connect(target),target).toContain('403');
   expect(h.resolve).not.toHaveBeenCalled();expect(h.dial).not.toHaveBeenCalled();
  }finally{h.close();}
 });
 it('keeps the map-only allow-list when the flag is off',async()=>{
  const h=await harness({'example.com':[{address:'93.184.215.14',family:4}]},false);
  try{expect(await h.connect('example.com:443')).toContain('403');expect(h.resolve).not.toHaveBeenCalled();}finally{h.close();}
 });
 it('gives up on a DNS answer that never comes',async()=>{
  const h=await harness({'slow.example':'hang'});
  try{expect(await h.connect('slow.example:443')).toContain('403');expect(h.dial).not.toHaveBeenCalled();}finally{h.close();}
 },10000);
});

describe('general web session switch',()=>{
 const fakeBrowser=()=>{
  let href='about:blank';
  const send=vi.fn(async(method:string,params?:{url?:string})=>{if(method==='Page.navigate'){href=params?.url||href;return {};}return method==='Page.captureScreenshot'?{data:'/9j/AAAA'}:{};});
  const page={send,close:vi.fn(async()=>{}),waitForLoad:vi.fn(async()=>true),evaluate:vi.fn(async(e:string)=>e==='location.href'?href:undefined)};
  return {browser:{openPage:vi.fn(async()=>page)},send,page};
 };
 const owner='a'.repeat(64);
 it('refuses a blank tab and navigation when the companion runs without general web',async()=>{
  const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},allowExercise:true});
  await expect(m.execute(owner,{op:'open',url:'hafize:yeni-sekme'})).rejects.toMatchObject({code:expect.stringMatching(/^BROWSER_/)});
  expect(f.send).not.toHaveBeenCalledWith('Page.navigate',expect.anything());
 });
 it('opens a blank shared tab and lets the owner go to a public page only while holding control',async()=>{
  const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},generalWeb:true});
  const tab=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'});
  expect(tab).toMatchObject({url:'hafize:yeni-sekme',controller:'agent'});
  await expect(m.execute(owner,{op:'navigate',id:tab.id,url:'https://example.com/'})).rejects.toMatchObject({code:expect.stringMatching(/^BROWSER_/)});
  await m.execute(owner,{op:'control',id:tab.id,kind:'take'});
  for(const url of ['https://127.0.0.1/','http://example.com/','https://intranet.corp/'])await expect(m.execute(owner,{op:'navigate',id:tab.id,url})).rejects.toMatchObject({code:expect.stringMatching(/^BROWSER_/)});
  expect(f.send).not.toHaveBeenCalledWith('Page.navigate',expect.anything());
  const moved=await m.execute(owner,{op:'navigate',id:tab.id,url:'https://example.com/'});
  expect(f.send).toHaveBeenCalledWith('Page.navigate',{url:'https://example.com/'});
  expect(moved).toMatchObject({url:'https://example.com/',controller:'user'});
 });
});

describe('general web model steps',()=>{
 const page={title:'Yeni sekme',headings:[],elements:[],url:'hafize:yeni-sekme',text:'',scroll:{y:0,max:0}};
 const base=(over:Partial<StepRequest>={}):StepRequest=>({goal:'Eskişehir otellerini araştır',step:0,web:true,page,changes:[],history:[],...over}) as StepRequest;
 const call=(args:unknown)=>({choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'browser_step',arguments:JSON.stringify(args)}}]}}]});
 it('lets the model open public https pages and nothing else',()=>{
  const req=parseStepRequest(base());
  expect(parseStepDecision(call({kind:'navigate',url:'https://duckduckgo.com/html/?q=eski%C5%9Fehir+otel',reason:'ara'}),req)).toMatchObject({kind:'navigate'});
  for(const url of ['http://example.com/','https://169.254.169.254/','https://localhost:3000/','https://router.lan/'])expect(parseStepDecision(call({kind:'navigate',url,reason:'x'}),req),url).toMatchObject({kind:'fail',code:'BROWSER_AGENT_URL_REFUSED'});
 });
 it('refuses web steps when the request or the server switch is off',async()=>{
  const {web:_w,...plain}=base({page:{title:'t',headings:[],elements:[{ref:'e0',role:'button',name:'Ara'}]}});
  const off=parseStepRequest(plain);
  expect(parseStepDecision(call({kind:'navigate',url:'https://example.com/',reason:'x'}),off)).toMatchObject({code:'BROWSER_AGENT_WEB_DISABLED'});
  expect(parseStepDecision(call({kind:'scroll',direction:'down',reason:'x'}),off)).toMatchObject({code:'BROWSER_AGENT_WEB_DISABLED'});
  let calls=0;
  await expect(decideBrowserStep(base(),{complete:async()=>{calls++;return {};},signal:new AbortController().signal,allowWeb:false})).rejects.toMatchObject({code:'BROWSER_AGENT_WEB_DISABLED'});
  expect(calls).toBe(0);
 });
 it('gives web goals a larger but still finite step budget',async()=>{
  expect(MAX_WEB_AGENT_STEPS).toBeGreaterThan(MAX_AGENT_STEPS);
  await expect(decideBrowserStep(base({step:MAX_WEB_AGENT_STEPS}),{complete:async()=>({}),signal:new AbortController().signal})).rejects.toMatchObject({code:'BROWSER_AGENT_STEP_LIMIT'});
 });
 it('does not scroll past the end or reopen the same page',()=>{
  const req=parseStepRequest(base({page:{...page,url:'https://example.com/',scroll:{y:900,max:900}}}));
  expect(parseStepDecision(call({kind:'scroll',direction:'down',reason:'x'}),req)).toMatchObject({code:'BROWSER_AGENT_REPEAT'});
  expect(parseStepDecision(call({kind:'navigate',url:'https://example.com/',reason:'x'}),req)).toMatchObject({code:'BROWSER_AGENT_REPEAT'});
  expect(parseStepDecision(call({kind:'scroll',direction:'up',reason:'x'}),req)).toMatchObject({kind:'scroll',direction:'up'});
 });
});

describe('owner address bar',()=>{
 it('adds https to a bare name and refuses local or non-https addresses',async()=>{
  const {addressFromInput}=await import('../public/typed/browser-handoff.ts');
  expect(addressFromInput(' google.com ')).toBe('https://google.com/');
  expect(addressFromInput('https://www.booking.com/searchresults.tr.html?ss=Eski%C5%9Fehir')).toBe('https://www.booking.com/searchresults.tr.html?ss=Eski%C5%9Fehir');
  for(const raw of ['','http://example.com','localhost:3000','127.0.0.1','192.168.1.1','printer.local','example.com:8080','javascript:alert(1)','file:///C:/Windows','ex ample.com','https://[::1]/'])expect(addressFromInput(raw),raw).toBeNull();
 });
});
