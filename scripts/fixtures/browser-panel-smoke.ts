import {explicitBrowserOpen} from '../../public/typed/browser-open.ts';
import {createBrowserPanel} from '../../public/typed/browser-panel.ts';

const target='https://kentrehberi.ankara.bel.tr/';
const other='https://example.com/';
function assert(value:unknown,message:string){if(!value)throw Error(message);}
const controls=()=>[...document.querySelectorAll<HTMLButtonElement>('.hz-browser-panel button')];
function click(label:string){const btn=controls().find(b=>b.textContent===label||b.getAttribute('aria-label')===label);assert(btn,'missing control '+label);btn!.click();}
function submit(url:string){const address=document.querySelector<HTMLInputElement>('.hz-browser-toolbar input')!;address.value=url;document.querySelector<HTMLFormElement>('.hz-browser-toolbar')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));}
async function run(){
 // Prevent all network requests while exercising the actual DOM and navigation
 // controls. The cross-origin real-site smoke is a separate manual test.
 Object.defineProperty(HTMLIFrameElement.prototype,'src',{configurable:true,get(){return this.dataset.testSrc||'';},set(value){this.dataset.testSrc=String(value);}});
 const header=document.createElement('header');header.className='topbar';header.style.cssText='height:74px;position:sticky;top:0;z-index:130';const main=document.createElement('main');main.className='main';main.append(header);document.body.append(main);
 const root=document.documentElement;root.dataset.hafizeLayout='focused';const primary=document.createElement('div');primary.className='primary-column';const chat=document.createElement('section');chat.className='chat-stage';chat.textContent='Sohbet';const composer=document.createElement('form');composer.id='composer';composer.className='composer';const input=document.createElement('textarea');input.id='messageInput';const row=document.createElement('div');row.className='composer-row';const send=document.createElement('button');send.className='send-btn';send.textContent='Gönder';row.append(send);composer.append(input,row);primary.append(chat,composer);main.append(primary);
 const direct=explicitBrowserOpen('Tarayıcında bu linki aç;\nhttps://biletinial.com/tr-tr/tiyatro/kan-kardesler-dt');assert(direct==='https://biletinial.com/tr-tr/tiyatro/kan-kardesler-dt','browser-first Turkish command missed');
 const toggle=document.createElement('button');toggle.id='browserPanelBtn';toggle.setAttribute('aria-expanded','false');header.append(toggle);
 let ask='',previewCalls=0;
 const panel=createBrowserPanel({ask:url=>{ask=url;},preview:async()=>{previewCalls++;return {screenshotData:'not-a-png'};}});
 toggle.addEventListener('click',()=>panel.toggle());toggle.click();assert(panel.isOpen()&&toggle.getAttribute('aria-expanded')==='true','topbar did not open panel');toggle.click();assert(!panel.isOpen()&&toggle.getAttribute('aria-expanded')==='false','topbar did not close panel');
 assert(panel.activeContext()===null,'closed panel retained context');
 assert(panel.open(target),'panel rejected known URL');assert(panel.activeContext()?.address===target,'active context missing');assert(toggle.getAttribute('aria-expanded')==='true','direct open did not update topbar');
 const dock=document.querySelector<HTMLElement>('.hz-browser-panel')!;assert(dock,'panel missing');
 const bounds=dock.getBoundingClientRect();assert(bounds.top>=header.getBoundingClientRect().bottom,'panel overlaps app header');assert(bounds.right<=innerWidth&&bounds.bottom<=innerHeight&&bounds.left>=0,'panel overflows viewport');
 if(innerWidth>=1000){
   assert(Math.abs(bounds.width-Math.min(840,Math.max(340,innerWidth*0.44)))<2,'desktop browser dock width regressed');
   click('Tarayıcıyı sola taşı');assert(dock.dataset.side==='left'&&dock.getBoundingClientRect().left<20,'left dock failed');
   assert(document.documentElement.dataset.hzBrowserSide==='left','left layout state missing');
   const handle=dock.querySelector<HTMLElement>('.hz-browser-drag-handle')!;
   for(const [type,x] of [['pointerdown',30],['pointermove',innerWidth-20],['pointerup',innerWidth-20]] as const)handle.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,clientX:x,bubbles:true}));
   assert(dock.dataset.side==='right'&&dock.getBoundingClientRect().right>innerWidth-20,'right drag failed');
   assert(!dock.dataset.dragging,'drag state leaked');
   function assertChatFits(){const p=dock.getBoundingClientRect(),c=composer.getBoundingClientRect(),col=primary.getBoundingClientRect(),sendRect=send.getBoundingClientRect();assert(c.width>200&&c.left>=0&&c.right<=innerWidth,'composer outside viewport');assert(dock.dataset.side==='right'?c.right<=p.left-1&&col.right<=p.left: c.left>=p.right+1&&col.left>=p.right,'chat or composer overlaps browser');assert(sendRect.right<=c.right+1&&sendRect.left>=c.left-1,'send control clipped');}
   assertChatFits();
   const divider=dock.querySelector<HTMLElement>('.hz-browser-resize-handle')!;
   const original=dock.getBoundingClientRect().width;
   function resizeBy(delta:number){const x=dock.dataset.side==='right'?dock.getBoundingClientRect().left:dock.getBoundingClientRect().right;for(const [type,position] of [['pointerdown',x],['pointermove',x+delta],['pointerup',x+delta]] as const)divider.dispatchEvent(new PointerEvent(type,{pointerId:3,button:0,clientX:position,bubbles:true}));}
   resizeBy(-100);assert(Math.abs(dock.getBoundingClientRect().width-original-100)<2,'right dock enlargement failed');assertChatFits();
   resizeBy(60);assert(Math.abs(dock.getBoundingClientRect().width-original-40)<2,'right dock narrowing failed');
   click('Tarayıcıyı sola taşı');resizeBy(70);assert(Math.abs(dock.getBoundingClientRect().width-original-110)<2,'left dock enlargement failed');assertChatFits();
   resizeBy(-5000);assert(Math.abs(dock.getBoundingClientRect().width-340)<2,'minimum width not enforced');
   resizeBy(5000);assert(dock.getBoundingClientRect().width<=Math.min(innerWidth*.75,innerWidth-320)+1,'maximum width not enforced');assertChatFits();root.dataset.hafizeLayout='classic';window.dispatchEvent(new Event('hafize:layout-changed'));assertChatFits();root.dataset.hafizeLayout='focused';window.dispatchEvent(new Event('hafize:layout-changed'));assertChatFits();
   divider.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));assert(Math.abs(dock.getBoundingClientRect().width-340)<2,'keyboard resize failed');
   divider.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));assert(Math.abs(dock.getBoundingClientRect().width-original)<2,'reset width failed');
   click('Tarayıcıyı sağa taşı');assert(!dock.dataset.resizing,'resize state leaked');
 }else{assert(getComputedStyle(dock.querySelector('.hz-browser-move-side')!).display==='none','narrow viewport move control visible');assert(getComputedStyle(dock.querySelector('.hz-browser-resize-handle')!).display==='none','narrow viewport resize handle visible');}
 assert(document.querySelector('.hz-browser-heading')!.getBoundingClientRect().top>=header.getBoundingClientRect().bottom,'panel controls clipped');
 assert(document.documentElement.getAttribute('data-hz-browser-dock')==='open','dock state missing');
 let frame=document.querySelector<HTMLIFrameElement>('.hz-browser-frame')!;
 assert(frame.src===target,'wrong first URL');
 assert(frame.getAttribute('sandbox')==='allow-scripts','sandbox altered');
 assert(frame.getAttribute('referrerpolicy')==='no-referrer','referrer exposed');
 assert(frame.getAttribute('allow')?.includes("geolocation 'none'"),'device permission missing');
 assert(document.querySelector('.hz-browser-more:not([open])'),'secondary controls should be collapsed');
 assert(!document.querySelector('.hz-browser-panel > .hz-browser-note'),'persistent footer removed');
 document.querySelector<HTMLDetailsElement>('.hz-browser-more')!.open=true;
 click('Hafize’ye sor');assert(ask===target,'wrong ask URL');
 submit(other);assert(panel.activeContext()?.address===other,'context did not follow address');frame=document.querySelector<HTMLIFrameElement>('.hz-browser-frame')!;assert(frame.src===other,'address navigation failed');
 click('Önceki girilen adres');assert(document.querySelector<HTMLIFrameElement>('.hz-browser-frame')!.src===target,'back failed');
 click('Sonraki girilen adres');assert(document.querySelector<HTMLIFrameElement>('.hz-browser-frame')!.src===other,'forward failed');
 click('Yeni sekme');submit(target);assert(document.querySelectorAll('.hz-browser-frame').length===2,'second tab missing');
 click('Yeni sekme');submit(other);assert(document.querySelectorAll('.hz-browser-frame').length===3,'third tab missing');
 assert(controls().find(b=>b.getAttribute('aria-label')==='Yeni sekme')?.disabled,'tab bound not enforced');
 document.querySelector<HTMLDetailsElement>('.hz-browser-more')!.open=true;
 click('Sunucu önizlemesi');await Promise.resolve();await Promise.resolve();
 assert(previewCalls===1,'preview not requested');
 assert(document.querySelector('.hz-browser-status')?.textContent?.includes('alınamadı'),'invalid screenshot reported as success');
 click('Büyüt');assert(document.querySelector('.hz-browser-expanded'),'expand failed');assert(document.documentElement.getAttribute('data-hz-browser-dock')==='expanded','expanded dock state missing');
 click('Etkin sekmeyi kapat');assert(document.querySelectorAll('.hz-browser-frame').length===2,'tab close failed');
 click('Tarayıcıyı kapat');assert(panel.activeContext()===null,'closed panel context leaked');assert(!document.querySelector('.hz-browser-panel'),'panel not cleaned');assert(!document.documentElement.hasAttribute('data-hz-browser-dock'),'dock state not cleared');assert(!root.style.getPropertyValue('--hz-chat-width'),'split geometry not cleared');
 assert(panel.open(),'empty panel did not reopen');panel.close();
  const bulk=panel.openMany([other,'https://example.org/','https://example.net/'],true);
  assert(bulk.opened===3&&bulk.skipped===0,'bulk open did not create three tabs');
  assert(document.querySelectorAll('.hz-browser-frame').length===3,'bulk open frame count');
  assert(document.querySelector('.hz-browser-stage')?.getAttribute('data-compare')==='true','compare not enabled');
  if(innerWidth>=1000){const frames=[...document.querySelectorAll<HTMLElement>('.hz-browser-frame')];assert(frames.every(f=>f.getBoundingClientRect().width>0),'desktop comparison frames are hidden');}
  else assert([...document.querySelectorAll<HTMLElement>('.hz-browser-frame')].filter(f=>f.getBoundingClientRect().width>0).length===1,'mobile should show only active frame');
  const full=panel.openMany([other,'https://example.edu/']);
  assert(full.existing===1&&full.skipped===1&&full.opened===0,'bulk open replaced existing tabs or missed duplicate');
  const rev=panel.interactionRevision();
  assert(panel.execute({kind:'switch',index:1}).includes('2.'),'direct switch failed');
  assert(panel.interactionRevision()>rev,'user navigation did not invalidate pending auto-open');
  assert(panel.activeContext()?.address==='https://example.org/','wrong tab selected');
  assert(panel.execute({kind:'list'}).includes('example.org (etkin)'),'tab list omitted active tab');
  assert(panel.execute({kind:'switch',index:8}).includes('yok'),'invalid tab not handled');
  assert(panel.execute({kind:'single'}).includes('Tek sekme'),'single mode failed');
  assert(document.querySelector('.hz-browser-stage')?.getAttribute('data-compare')==='false','compare remained active');
  panel.execute({kind:'closeTab'});assert(document.querySelectorAll('.hz-browser-frame').length===2,'direct close failed');
  panel.execute({kind:'closePanel'});assert(!panel.isOpen(),'direct panel close failed');
  panel.close();

 let remoteCalls=0, fallbackPreviews=0;
 const fallback=createBrowserPanel({ask:()=>{},preview:async url=>{
  fallbackPreviews++;
  assert(url===target,'automatic preview used a different URL');
  return {screenshotData:'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC'};
 },remote:async body=>{
  remoteCalls++;
  assert(body.op==='open','remote fallback issued an unexpected action');
  throw Object.assign(Error('unavailable'),{code:'BROWSER_WORKER_NOT_CONFIGURED'});
 }});
 fallback.open(target);
 await Promise.resolve();await Promise.resolve();await Promise.resolve();
 const fallbackFrame=document.querySelector<HTMLIFrameElement>('.hz-browser-frame');
 assert(fallbackFrame?.src===target,'missing fallback iframe');
 assert(fallbackFrame?.getAttribute('sandbox')==='allow-scripts','remote fallback changed iframe privileges');
 assert(document.querySelector('.hz-browser-preview')?.getAttribute('src')?.startsWith('data:image/png;base64,'),'automatic preview missing');
 assert(document.querySelector('.hz-browser-status')?.textContent?.includes('etkileşimli değil'),'fallback mode not labeled');
 assert(remoteCalls===1&&fallbackPreviews===1,'fallback retried a request');
 fallback.close();
 // Pairing UI must remain explicit and never place a code in a chat message.
 const pairingPanel=createBrowserPanel({ask:()=>{throw Error('pairing leaked to chat');},preview:async()=>({}),remote:async()=>{throw Error('unexpected cloud call');}});
 pairingPanel.open();
 click('Yerel motoru bağla');
 const pairing=document.querySelector<HTMLInputElement>('.hz-browser-pairing input')!;
 assert(pairing.type==='password','pairing code was not masked');
 pairing.value='invalid';document.querySelector<HTMLFormElement>('.hz-browser-pairing')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 assert(pairing.value==='','pairing input retained invalid secret');
 assert(document.querySelector('.hz-browser-pairing [role=status]')?.textContent?.includes('64 karakterlik'),'invalid pairing input not explained');
 pairingPanel.close();
 return 'BROWSER_PANEL_OK';
}
(globalThis as typeof globalThis&{__browserPanelSmoke?:string}).__browserPanelSmoke='PENDING';
run().then(result=>{(globalThis as typeof globalThis&{__browserPanelSmoke?:string}).__browserPanelSmoke=result;},error=>{(globalThis as typeof globalThis&{__browserPanelSmoke?:string}).__browserPanelSmoke='FAILED: '+String(error);});
