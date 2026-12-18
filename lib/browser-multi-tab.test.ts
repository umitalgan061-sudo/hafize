import {describe,expect,it,vi} from 'vitest';
import {createSessionManager,READ_TAB_STATE,tabState,restoreTabState} from '../browser-worker/session.mjs';
import {validateAgent,MAX_TABS} from '../browser-worker/shared-tab.mjs';
import {parseStepDecision,parseStepRequest,type StepRequest} from './browser-agent-step.ts';
import {createLocalBrowserClient,validSharedFrame} from '../public/typed/local-browser-client.ts';
import {runAgent,type AgentDeps,type StepResponse} from '../public/typed/browser-agent-driver.ts';
import type {SharedView} from '../public/typed/local-browser-client.ts';

// Several tabs in one general-web session. Each tab is its own guarded page,
// the limit holds on every layer, and the owner's tab strip needs control.

const owner='a'.repeat(64);
function fakeBrowser(){
 const pages:{send:ReturnType<typeof vi.fn>;close:ReturnType<typeof vi.fn>;href:string}[]=[];
 const openPage=vi.fn(async(options:{guardNetwork?:boolean})=>{
  expect(options.guardNetwork).toBe(true);
  const page={href:'about:blank',send:vi.fn(),close:vi.fn(async()=>{}),waitForLoad:vi.fn(async()=>true),
   evaluate:vi.fn(async(e:string)=>e==='location.href'?page.href:e==='document.title'?'Başlık '+pages.indexOf(page):e.includes('function observePage')?{origin:page.href,title:'t',headings:[],elements:[],text:'',scroll:{y:0,max:0}}:undefined)};
  page.send.mockImplementation(async(method:string,params?:{url?:string})=>{if(method==='Page.navigate'){page.href=params?.url||page.href;return {};}return method==='Page.captureScreenshot'?{data:'/9j/AAAA'}:{};});
  pages.push(page);return page;
 });
 return {browser:{openPage},pages};
}
async function ownerTab(){
 const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},generalWeb:true});
 const tab=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'});
 return {f,m,id:tab.id as string,tab};
}

describe('multi-tab session',()=>{
 it('reports one tab at first and refuses the tab strip while Hafize holds control',async()=>{
  const {m,id,tab}=await ownerTab();
  expect(tab.tabs).toEqual([{title:'Başlık 0',url:'hafize:yeni-sekme',active:true}]);
  expect(m.maxTabs).toBe(MAX_TABS);
  await expect(m.execute(owner,{op:'tab',id,action:'open',url:'https://example.com/'})).rejects.toMatchObject({code:'BROWSER_CONTROL_CHANGED'});
 });
 it('opens, switches and closes tabs for the owner, each on its own guarded page, up to the limit',async()=>{
  const {f,m,id}=await ownerTab();
  await m.execute(owner,{op:'control',id,kind:'take'});
  for(const url of ['http://example.com/','https://127.0.0.1/','https://router.lan/'])await expect(m.execute(owner,{op:'tab',id,action:'open',url})).rejects.toMatchObject({code:'BROWSER_TARGET_NOT_ALLOWED'});
  expect(f.pages).toHaveLength(1);
  const two=await m.execute(owner,{op:'tab',id,action:'open',url:'https://example.com/'});
  expect(two.tabs.map((t:{url:string;active:boolean})=>[t.url,t.active])).toEqual([['hafize:yeni-sekme',false],['https://example.com/',true]]);
  expect(two.url).toBe('https://example.com/');
  await m.execute(owner,{op:'tab',id,action:'open',url:'https://example.org/'});
  await expect(m.execute(owner,{op:'tab',id,action:'open',url:'https://example.net/'})).rejects.toMatchObject({code:'BROWSER_TAB_LIMIT'});
  expect(f.pages).toHaveLength(3);
  const first=await m.execute(owner,{op:'tab',id,action:'switch',index:0});
  expect(first.url).toBe('hafize:yeni-sekme');
  const closed=await m.execute(owner,{op:'tab',id,action:'close',index:1});
  expect(f.pages[1]!.close).toHaveBeenCalled();
  expect(closed.tabs.map((t:{url:string})=>t.url)).toEqual(['hafize:yeni-sekme','https://example.org/']);
  expect(closed.tabs[0].active).toBe(true);
  await m.execute(owner,{op:'tab',id,action:'close',index:0});
  await expect(m.execute(owner,{op:'tab',id,action:'close',index:0})).rejects.toMatchObject({code:'BROWSER_TAB_LAST'});
  await expect(m.execute(owner,{op:'tab',id,action:'switch',index:2})).rejects.toMatchObject({code:'BROWSER_TAB_MISSING'});
  await m.execute(owner,{op:'close',id});
  for(const p of f.pages)expect(p.close).toHaveBeenCalled();
 });
 it('keeps only the active tab open with oneLiveTab and reopens a tab at its address on switch',async()=>{
  const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},generalWeb:true,oneLiveTab:true});
  expect(m.oneLiveTab).toBe(true);
  const {id}=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'}) as {id:string};
  await m.execute(owner,{op:'control',id,kind:'take'});
  await m.execute(owner,{op:'navigate',id,url:'https://example.com/'});
  const two=await m.execute(owner,{op:'tab',id,action:'open',url:'https://example.org/'}) as {tabs:{url:string;title:string;active:boolean}[]};
  // The first tab's page closed before the second opened; its address and title stay in the strip.
  expect(f.pages[0]!.close).toHaveBeenCalled();
  expect(f.pages[0]!.close.mock.invocationCallOrder[0]).toBeLessThan(f.browser.openPage.mock.invocationCallOrder[1]!);
  expect(two.tabs).toEqual([{title:'Başlık 0',url:'https://example.com/',active:false},{title:'Başlık 1',url:'https://example.org/',active:true}]);
  await m.execute(owner,{op:'tab',id,action:'open',url:'https://example.net/'});
  expect(f.pages.filter(p=>!p.close.mock.calls.length)).toHaveLength(1);
  const back=await m.execute(owner,{op:'tab',id,action:'switch',index:0}) as {url:string;tabs:{url:string;active:boolean}[]};
  expect(f.pages).toHaveLength(4);
  expect(f.pages[3]!.send).toHaveBeenCalledWith('Page.navigate',{url:'https://example.com/'});
  expect(back.url).toBe('https://example.com/');
  expect(f.pages.filter(p=>!p.close.mock.calls.length)).toEqual([f.pages[3]]);
  // Closing the active tab wakes its neighbour; closing a resting tab opens nothing.
  const closed=await m.execute(owner,{op:'tab',id,action:'close',index:0}) as {url:string;tabs:{url:string}[]};
  expect(closed.tabs.map(t=>t.url)).toEqual(['https://example.org/','https://example.net/']);
  expect(f.pages).toHaveLength(5);
  expect(closed.url).toBe('https://example.org/');
  await m.execute(owner,{op:'tab',id,action:'close',index:1});
  expect(f.pages).toHaveLength(5);
  await m.execute(owner,{op:'close',id});
  for(const p of f.pages)expect(p.close).toHaveBeenCalled();
 });
 it('keeps a rested tab\'s scroll position and plain-text drafts and puts them back on the same page only',async()=>{
  const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},generalWeb:true,oneLiveTab:true});
  const saved={x:0,y:1400,fields:[['#ara','dizüstü'],['@not','notum']]};
  const {id}=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'}) as {id:string};
  await m.execute(owner,{op:'control',id,kind:'take'});
  await m.execute(owner,{op:'navigate',id,url:'https://example.com/'});
  const first=f.pages[0]!;const plain=first.evaluate.getMockImplementation()!;
  first.evaluate.mockImplementation(async(e:string)=>e===READ_TAB_STATE?saved:plain(e));
  await m.execute(owner,{op:'tab',id,action:'open',url:'https://example.org/'});
  expect(first.evaluate).toHaveBeenCalledWith(READ_TAB_STATE);
  await m.execute(owner,{op:'tab',id,action:'switch',index:0});
  const woken=f.pages[2]!;
  expect(woken.evaluate).toHaveBeenCalledWith(restoreTabState(saved));
  // The state is used once: resting the second tab and coming back again restores nothing more.
  const restores=(p:typeof woken)=>p.evaluate.mock.calls.filter(([e])=>String(e).includes('scrollTo(s.x,s.y)')).length;
  expect(restores(woken)).toBe(1);
  // A tab whose page lands elsewhere after reopening gets nothing back.
  const g=fakeBrowser(),n=createSessionManager({browser:g.browser,pause:async()=>{},generalWeb:true,oneLiveTab:true});
  const two=await n.execute(owner,{op:'open',url:'hafize:yeni-sekme'}) as {id:string};
  await n.execute(owner,{op:'control',id:two.id,kind:'take'});
  await n.execute(owner,{op:'navigate',id:two.id,url:'https://example.com/'});
  const a=g.pages[0]!;const aPlain=a.evaluate.getMockImplementation()!;
  a.evaluate.mockImplementation(async(e:string)=>e===READ_TAB_STATE?saved:aPlain(e));
  await n.execute(owner,{op:'tab',id:two.id,action:'open',url:'https://example.org/'});
  const open=g.browser.openPage.getMockImplementation()!;
  g.browser.openPage.mockImplementationOnce(async(o:{guardNetwork?:boolean})=>{const p=await open(o);const base=p.evaluate.getMockImplementation()!;p.evaluate.mockImplementation(async(e:string)=>e==='location.href'?'https://example.com/giris':base(e));return p;});
  const moved=await n.execute(owner,{op:'tab',id:two.id,action:'switch',index:0}).then(()=>'ok',(e:{code?:string})=>e.code);
  expect(moved).toBe('ok');
  expect(g.pages).toHaveLength(3);
  expect(restores(g.pages[2]!)).toBe(0);
  await m.execute(owner,{op:'close',id});await n.execute(owner,{op:'close',id:two.id});
 });
 it('drops malformed, long and unlabelled tab state before it can reach a page',()=>{
  expect(tabState(null)).toBeNull();
  expect(tabState({x:0,y:0,fields:[]})).toBeNull();
  const long='a'.repeat(501);
  expect(tabState({x:-5,y:Infinity,fields:[['#ok','değer'],['nokey','x'],['#uzun',long],['#bos',''],[1,'x'],['#a','b','c']]})).toEqual({x:0,y:0,fields:[['#ok','değer']]});
  expect(tabState({x:10,y:20,fields:Array.from({length:30},(_,i)=>['#f'+i,'v'])})!.fields).toHaveLength(20);
  // The state is embedded as JSON, so a draft that looks like code stays a string.
  const code=restoreTabState({x:0,y:0,fields:[['#a','"));alert(1);//']]});
  expect(code).toContain(JSON.stringify('"));alert(1);//'));
  expect(restoreTabState('nonsense')).toContain('{"x":0,"y":0,"fields":[]}');
  // The read never takes a password, card, code or personal-detail field.
  for(const word of ['password','cc-','one-time','email','tel','parol','şifre','kart','cvv','iban','tckn','kimlik','otp','token','secret'])expect(READ_TAB_STATE).toContain(word);
 });
 it('checks memory before reopening a resting tab',async()=>{
  const f=fakeBrowser();let pressure=false;
  const m=createSessionManager({browser:{...f.browser,shutdown:vi.fn()},pause:async()=>{},generalWeb:true,oneLiveTab:true,memoryCheck:()=>({pressure})});
  const {id}=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'}) as {id:string};
  await m.execute(owner,{op:'control',id,kind:'take'});
  await m.execute(owner,{op:'tab',id,action:'open',url:'https://example.org/'});
  pressure=true;
  await expect(m.execute(owner,{op:'tab',id,action:'switch',index:0})).rejects.toMatchObject({code:'BROWSER_MEMORY_PRESSURE'});
  expect(f.pages).toHaveLength(2);
 });
 it('refuses malformed tab requests before touching the browser',async()=>{
  const {f,m,id}=await ownerTab();
  await m.execute(owner,{op:'control',id,kind:'take'});
  for(const body of [{op:'tab',id,action:'move',index:0},{op:'tab',id,action:'switch',index:3},{op:'tab',id,action:'switch',index:-1},{op:'tab',id,action:'switch',index:'1'},{op:'tab',id,action:'open'},{op:'tab',id,action:'open',url:'https://example.com/',index:0},{op:'tab',id,action:'close',index:0,extra:true}])
   await expect(m.execute(owner,body),JSON.stringify(body)).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
  expect(f.browser.openPage).toHaveBeenCalledTimes(1);
 });
 it('lets Hafize open a second tab, switch back and close it through structured steps only',async()=>{
  const {f,m,id}=await ownerTab();
  const step=(action:Record<string,unknown>,revision:string|null)=>m.execute(owner,{op:'agent',id,generation:1,revision,actionId:crypto.randomUUID(),expires:Date.now()+10000,action});
  const seen=await step({kind:'observe'},null);
  const opened=await step({kind:'newtab',url:'https://example.com/'},seen.revision);
  expect(opened).toMatchObject({status:'tab_opened',url:'https://example.com/'});
  expect(opened.tabs).toHaveLength(2);
  expect(f.pages[1]!.send).toHaveBeenCalledWith('Page.navigate',{url:'https://example.com/'});
  const back=await step({kind:'tab',index:0},opened.revision);
  expect(back).toMatchObject({status:'tab_switched',url:'hafize:yeni-sekme'});
  const shut=await step({kind:'closetab',index:1},back.revision);
  expect(shut.status).toBe('tab_closed');expect(shut.tabs).toHaveLength(1);
  await expect(step({kind:'closetab',index:0},shut.revision)).rejects.toMatchObject({code:'BROWSER_TAB_LAST'});
 });
});

describe('agent tab step shapes',()=>{
 const id='12345678-1234-1234-1234-123456789012';
 const cmd=(action:unknown)=>({op:'agent',id,generation:1,revision:'a'.repeat(24),actionId:crypto.randomUUID(),expires:Date.now()+10000,action});
 const code=(f:()=>void)=>{try{f();return 'ok';}catch(e){return (e as {code?:string}).code;}};
 it('accepts only an index inside the limit or a public https address',()=>{
  expect(code(()=>validateAgent(cmd({kind:'newtab',url:'https://example.com/'}),Date.now()))).toBe('ok');
  expect(code(()=>validateAgent(cmd({kind:'tab',index:2}),Date.now()))).toBe('ok');
  for(const a of [{kind:'newtab',url:'https://10.0.0.1/'},{kind:'newtab',url:'http://example.com/'},{kind:'tab',index:3},{kind:'tab',index:1.5},{kind:'closetab'},{kind:'tab',index:0,ref:'e0'}])
   expect(code(()=>validateAgent(cmd(a),Date.now())),JSON.stringify(a)).toBe('BROWSER_REQUEST_INVALID');
 });
});

describe('model tab decisions',()=>{
 const tabs=[{title:'Otel A',url:'https://a.example.com/',active:true},{title:'Otel B',url:'https://b.example.com/',active:false}];
 const page={title:'Otel A',headings:[],elements:[],url:'https://a.example.com/',text:'',scroll:{y:0,max:0},tabs};
 const req=(over:Partial<StepRequest['page']>={})=>parseStepRequest({goal:'İki oteli karşılaştır',step:0,web:true,page:{...page,...over},changes:[],history:[]});
 const call=(args:unknown)=>({choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'browser_step',arguments:JSON.stringify(args)}}]}}]});
 it('switches to an existing tab, opens public ones up to the limit and never closes the last',()=>{
  expect(parseStepDecision(call({kind:'tab',index:1,why:'B'}),req())).toMatchObject({kind:'tab',index:1});
  expect(parseStepDecision(call({kind:'tab',index:0,why:'A'}),req())).toMatchObject({code:'BROWSER_AGENT_REPEAT'});
  expect(parseStepDecision(call({kind:'tab',index:5,why:'x'}),req())).toMatchObject({code:'BROWSER_AGENT_TAB_UNKNOWN'});
  expect(parseStepDecision(call({kind:'newtab',url:'https://c.example.com/',why:'C'}),req())).toMatchObject({kind:'newtab'});
  expect(parseStepDecision(call({kind:'newtab',url:'https://192.168.1.1/',why:'x'}),req())).toMatchObject({code:'BROWSER_AGENT_URL_REFUSED'});
  const full=req({tabs:[...tabs,{title:'C',url:'https://c.example.com/',active:false}]});
  expect(parseStepDecision(call({kind:'newtab',url:'https://d.example.com/',why:'x'}),full)).toMatchObject({code:'BROWSER_AGENT_TAB_LIMIT'});
  expect(parseStepDecision(call({kind:'closetab',index:0,why:'x'}),req({tabs:[tabs[0]!]}))).toMatchObject({code:'BROWSER_AGENT_TAB_LAST'});
  const {tabs:_t,...single}=page;
  const noTabs=parseStepRequest({goal:'x',step:0,web:true,page:single,changes:[],history:[]});
  expect(parseStepDecision(call({kind:'tab',index:1,why:'x'}),noTabs)).toMatchObject({code:'BROWSER_AGENT_TABS_UNAVAILABLE'});
 });
 it('refuses a malformed tab list from the panel',()=>{
  for(const bad of [[],[{...tabs[0]!,active:false}],[tabs[0],{...tabs[1]!,url:'https://127.0.0.1/'}],[tabs[0],tabs[1],tabs[1],tabs[1]]])
   expect(()=>req({tabs:bad as never}),JSON.stringify(bad)).toThrow();
 });
});

describe('panel side of tabs',()=>{
 const frame={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',url:'https://example.com/',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'user',generation:2,approval:null};
 it('accepts a tab list only on a general-web helper and only when the active tab is the frame shown',()=>{
  const tabs=[{title:'Boş',url:'hafize:yeni-sekme',active:false},{title:'Example',url:'https://example.com/',active:true}];
  expect(validSharedFrame({...frame,tabs},true)).toBe(true);
  expect(validSharedFrame({...frame,tabs},false)).toBe(false);
  expect(validSharedFrame({...frame,tabs:[{...tabs[1]!,active:false},tabs[0]]},true)).toBe(false);
  expect(validSharedFrame({...frame,tabs:[tabs[1],{title:'x',url:'https://10.0.0.1/',active:false}]},true)).toBe(false);
 });
 it('sends tab requests only when the helper offers several tabs, with checked addresses',async()=>{
  const replies:unknown[]=[{ok:true,protocol:1,mode:'local-companion',sharedTab:2,generalWeb:true,multiTab:3},{...frame,tabs:[{title:'E',url:'https://example.com/',active:true}]}];
  const fetcher=vi.fn(async()=>Response.json(replies.shift()));
  const local=createLocalBrowserClient('a'.repeat(64),{fetcher,scope:'b'.repeat(64)});
  await local.probe(new AbortController().signal);
  expect(local.maxTabs()).toBe(3);
  const signal=new AbortController().signal;
  await expect(local.shared.tab(frame.id,{action:'open',url:'https://localhost/'},signal)).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
  await expect(local.shared.tab(frame.id,{action:'switch',index:3},signal)).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
  await expect(local.shared.tab(frame.id,{action:'switch',index:0},signal)).resolves.toMatchObject({url:'https://example.com/'});
  expect(fetcher).toHaveBeenCalledTimes(2);
  const old=createLocalBrowserClient('a'.repeat(64),{fetcher:vi.fn(async()=>Response.json({ok:true,protocol:1,mode:'local-companion',sharedTab:2,generalWeb:true})),scope:'b'.repeat(64)});
  await old.probe(signal);
  expect(old.maxTabs()).toBe(1);
  await expect(old.shared.tab(frame.id,{action:'switch',index:0},signal)).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
 });
 it('runs a tab step and records a refused one without stopping the task',async()=>{
  const view=(over:Partial<SharedView>={}):SharedView=>({...frame,controller:'agent',status:'observed',changed:false,revision:'a'.repeat(24),title:'A',headings:[],elements:[],sensitive:false,text:'',scroll:{y:0,max:0},tabs:[{title:'A',url:'https://example.com/',active:true}],...over} as SharedView);
  const decisions:StepResponse['decision'][]=[{kind:'newtab',url:'https://example.org/',why:''},{kind:'newtab',url:'https://example.net/',why:''},{kind:'done',message:'Tamam',why:''}];
  const pages:unknown[]=[];
  const deps:AgentDeps={
   observe:async()=>view(),
   act:vi.fn(async(a)=>{if((a as {url?:string}).url==='https://example.net/')throw Object.assign(Error('x'),{code:'BROWSER_TAB_LIMIT'});return view({status:'tab_opened',title:'Org',url:'https://example.org/'});}),
   approve:async()=>null,
   decide:async(r)=>{pages.push(r.page);return {decision:decisions.shift()!,modelMs:1,model:'m',step:r.step};},
   state:()=>{},log:()=>{},signal:new AbortController().signal,
  };
  const state={goal:'karşılaştır',steps:0,history:[],web:true};
  await expect(runAgent(state,deps)).resolves.toMatchObject({outcome:'done'});
  expect(state.history.map(h=>h.result)).toEqual(['yeni sekmede açıldı: Org','yapılmadı: sekme sınırı']);
  expect((pages[0] as {tabs:unknown[]}).tabs).toHaveLength(1);
 });
});
