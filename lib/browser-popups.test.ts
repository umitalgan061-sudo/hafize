import {describe,expect,it,vi} from 'vitest';
import {createSessionManager} from '../browser-worker/session.mjs';
import {MAX_TABS} from '../browser-worker/shared-tab.mjs';
import {validSharedFrame,type SharedView} from '../public/typed/local-browser-client.ts';
import {runAgent,type AgentDeps,type StepResponse} from '../public/typed/browser-agent-driver.ts';

// Windows a page opens itself (target=_blank, window.open). The browser layer
// closes them at once and passes only their address; a general-web session
// reopens an allowed one as its own guarded tab and says what happened.

const owner='a'.repeat(64);
type FakePage={href:string;popup:string|null;onPopup?:(url:string)=>void;send:ReturnType<typeof vi.fn>;close:ReturnType<typeof vi.fn>;evaluate:ReturnType<typeof vi.fn>;waitForLoad:ReturnType<typeof vi.fn>};
function fakeBrowser(){
 const pages:FakePage[]=[];
 const options:Record<string,unknown>[]=[];
 const openPage=vi.fn(async(o:{guardNetwork?:boolean;onPopup?:(url:string)=>void})=>{
  options.push(o);
  const page:FakePage={href:'about:blank',popup:null,onPopup:o.onPopup,send:vi.fn(),close:vi.fn(async()=>{}),waitForLoad:vi.fn(async()=>true),evaluate:vi.fn()};
  page.evaluate.mockImplementation(async(e:string)=>{
   if(e==='location.href')return page.href;
   if(e==='document.title')return 'Sayfa '+pages.indexOf(page);
   if(e.includes('function observePage'))return {origin:page.href,title:page.href,headings:[],elements:page.href==='https://example.com/'?[{role:'link',name:'Yeni pencerede aç'}]:[],text:'',scroll:{y:0,max:0}};
   if(e.includes('function locate'))return {x:20,y:20};
   return undefined;
  });
  page.send.mockImplementation(async(method:string,params?:{url?:string;type?:string})=>{
   if(method==='Page.navigate'){page.href=params?.url||page.href;return {};}
   // The site opens its window on the click; the browser layer reports its address.
   if(method==='Input.dispatchMouseEvent'&&params?.type==='mouseReleased'&&page.popup)page.onPopup?.(page.popup);
   return method==='Page.captureScreenshot'?{data:'/9j/AAAA'}:{};
  });
  pages.push(page);return page;
 });
 return {browser:{openPage},pages,options};
}
async function webTab(){
 const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},generalWeb:true});
 const tab=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'});
 const id=tab.id as string;
 await m.execute(owner,{op:'control',id,kind:'take'});
 await m.execute(owner,{op:'navigate',id,url:'https://example.com/'});
 return {f,m,id};
}
const click={kind:'click',x:20,y:20};

describe('windows a page opens itself',()=>{
 it('reopens an allowed address as a guarded, active tab and says so once',async()=>{
  const {f,m,id}=await webTab();
  f.pages[0]!.popup='https://example.org/kampanya';
  const frame=await m.execute(owner,{op:'input',id,action:click});
  expect(frame.popup).toBe('opened');
  expect(frame.url).toBe('https://example.org/kampanya');
  expect(frame.tabs.map((t:{url:string;active:boolean})=>[t.url,t.active])).toEqual([['https://example.com/',false],['https://example.org/kampanya',true]]);
  expect(f.options).toHaveLength(2);
  for(const o of f.options)expect(o).toMatchObject({guardNetwork:true});
  expect(typeof f.options[1]!.onPopup).toBe('function');
  const next=await m.execute(owner,{op:'frame',id});
  expect(next.popup).toBeUndefined();
 });
 it('opens nothing for an address the general web refuses',async()=>{
  const {f,m,id}=await webTab();
  for(const bad of ['http://example.org/','https://127.0.0.1:18787/v1/local','https://router.lan/','javascript:alert(1)','chrome-error://chromewebdata/']){
   f.pages[0]!.popup=bad;
   const frame=await m.execute(owner,{op:'input',id,action:click});
   expect(frame.popup,bad).toBe('refused');
   expect(frame.tabs,bad).toHaveLength(1);
  }
  expect(f.browser.openPage).toHaveBeenCalledTimes(1);
 });
 it('drops a popup that fails to load instead of leaving an empty tab',async()=>{
  const {f,m,id}=await webTab();
  f.pages[0]!.popup='https://example.org/';
  f.browser.openPage.mockImplementationOnce(async(o:{onPopup?:(u:string)=>void})=>{
   const p={href:'about:blank',popup:null,onPopup:o.onPopup,send:vi.fn(async(method:string)=>method==='Page.navigate'?{errorText:'net::ERR_TUNNEL_CONNECTION_FAILED'}:{}),close:vi.fn(async()=>{}),waitForLoad:vi.fn(async()=>true),evaluate:vi.fn(async()=>'about:blank')};
   f.pages.push(p as never);return p;
  });
  const frame=await m.execute(owner,{op:'input',id,action:click});
  expect(frame.popup).toBe('refused');
  expect(frame.tabs).toHaveLength(1);
  expect(f.pages[1]!.close).toHaveBeenCalled();
 });
 it('keeps the tab limit',async()=>{
  const {f,m,id}=await webTab();
  for(const u of ['https://example.org/','https://example.net/'])await m.execute(owner,{op:'tab',id,action:'open',url:u});
  await m.execute(owner,{op:'tab',id,action:'switch',index:0});
  f.pages[0]!.popup='https://example.edu/';
  const frame=await m.execute(owner,{op:'input',id,action:click});
  expect(frame.popup).toBe('limit');
  expect(frame.tabs).toHaveLength(MAX_TABS);
  expect(f.browser.openPage).toHaveBeenCalledTimes(MAX_TABS);
 });
 it('ignores reports for a session that has ended',async()=>{
  const {f,m,id}=await webTab();
  const late=f.pages[0]!.onPopup!;
  await m.execute(owner,{op:'close',id});
  late('https://example.org/');
  const again=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'});
  expect(again.tabs).toHaveLength(1);expect(again.popup).toBeUndefined();
 });
 it('never hands a popup channel to the offline test page or the old read-only view',async()=>{
  const f=fakeBrowser();
  const m=createSessionManager({browser:f.browser,pause:async()=>{},allowExercise:true});
  await m.execute(owner,{op:'open',url:'hafize:ortak-sekme-testi'}).catch(()=>{});
  for(const o of f.options)expect(o.onPopup).toBeUndefined();
 });
 it('makes the window Hafize’s click opened the page it reads next',async()=>{
  const f=fakeBrowser(),m=createSessionManager({browser:f.browser,pause:async()=>{},generalWeb:true});
  const tab=await m.execute(owner,{op:'open',url:'hafize:yeni-sekme'});const id=tab.id as string;
  const step=(action:Record<string,unknown>,revision:string|null)=>m.execute(owner,{op:'agent',id,generation:1,revision,actionId:crypto.randomUUID(),expires:Date.now()+10000,action});
  const seen=await step({kind:'observe'},null);
  const there=await step({kind:'navigate',url:'https://example.com/'},seen.revision);
  f.pages[0]!.popup='https://example.org/';
  const clicked=await step({kind:'click',ref:'e0'},there.revision);
  expect(clicked).toMatchObject({status:'clicked',changed:true,url:'https://example.org/',popup:'opened',title:'https://example.org/'});
  expect(clicked.tabs).toHaveLength(2);
  await expect(step({kind:'observe'},null)).resolves.toMatchObject({url:'https://example.org/'});
 });
});

describe('panel side of popups',()=>{
 const frame={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',url:'https://example.org/',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'user',generation:2,approval:null};
 it('accepts only the three known notes and only on a general-web helper',()=>{
  for(const popup of ['opened','limit','refused'])expect(validSharedFrame({...frame,popup},true)).toBe(true);
  expect(validSharedFrame({...frame,popup:'opened'},false)).toBe(false);
  for(const popup of ['', 'maybe', 1, null])expect(validSharedFrame({...frame,popup},true),String(popup)).toBe(false);
 });
 it('tells the model when its click opened a new tab or was held back',async()=>{
  const view=(over:Partial<SharedView>={}):SharedView=>({...frame,controller:'agent',status:'observed',changed:false,revision:'a'.repeat(24),title:'A',headings:[],elements:[{ref:'e0',role:'link',name:'Aç'}],sensitive:false,text:'',scroll:{y:0,max:0},...over} as SharedView);
  const decisions:StepResponse['decision'][]=[{kind:'click',ref:'e0',why:''},{kind:'click',ref:'e0',why:''},{kind:'done',message:'Tamam',why:''}];
  const results=[view({status:'clicked',changed:true,title:'Kampanya',popup:'opened'}),view({status:'clicked',popup:'limit'})];
  const deps:AgentDeps={observe:async()=>view(),act:vi.fn(async()=>results.shift()!),approve:async()=>null,
   decide:async(r)=>({decision:decisions.shift()!,modelMs:1,model:'m',step:r.step}),state:()=>{},log:()=>{},signal:new AbortController().signal};
  const state={goal:'aç',steps:0,history:[],web:true};
  await expect(runAgent(state,deps)).resolves.toMatchObject({outcome:'done'});
  expect(state.history.map(h=>h.result)).toEqual(['site yeni sekme açtı: Kampanya','site yeni pencere açmak istedi; sekme sınırı dolu, açılmadı']);
 });
});
