import {SHARED_FIXTURE,SHARED_BLANK,SHARED_PROTOCOL,MAX_TABS,installFixture,makeShared,control,controlState,validateAgent,receipt,agentStep,navigateShared} from './shared-tab.mjs';
import {randomUUID} from 'node:crypto';
import {WIDTH,HEIGHT,IDLE_MS,SESSION_MS,targetUrl,publicWebUrl,cbsWebUrl,inputAction,validScope,validId,LOCAL_TEXT_KEYS} from './policy.mjs';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const DEFAULT_OPERATION_MS=42000;
function fail(code,status){return Object.assign(new Error(code),{code,status});}
// What a rested cloud tab keeps besides its address: the scroll position and
// drafts typed into plain text fields. Kept in this process's memory only,
// never logged, published or stored. Skipped: every field in a form that has a
// password box, any input that is not plain text or search, browser autofill
// for cards, passwords, codes and personal details, and fields whose name or
// label reads like a password, card, account, identity number, code or secret.
const MAX_DRAFTS=20,MAX_DRAFT=500;
export const READ_TAB_STATE=`(()=>{const risky=/pass|parol|sifre|şifre|card|kart|cvv|cvc|iban|hesap|account|tckn|kimlik|ssn|otp|token|pin|secret|gizli|code|kod/i;const fields=[];for(const el of document.querySelectorAll('input,textarea,select')){if(fields.length>=${MAX_DRAFTS})break;const type=(el.getAttribute('type')||'').toLowerCase();if(el.tagName==='INPUT'&&type!==''&&type!=='text'&&type!=='search')continue;if(el.form&&el.form.querySelector('input[type=password]'))continue;if(/cc-|password|one-time|email|tel|address|name|bday/.test((el.getAttribute('autocomplete')||'').toLowerCase()))continue;const key=el.id?'#'+el.id:el.name?'@'+el.name:'';if(!key||key.length>100||[key,el.getAttribute('aria-label')||'',el.getAttribute('placeholder')||''].some(t=>risky.test(t)))continue;const value=String(el.value||'');if(!value||value.length>${MAX_DRAFT})continue;fields.push([key,value]);}return {x:Math.round(scrollX),y:Math.round(scrollY),fields};})()`;
export function tabState(raw){
 if(!raw||typeof raw!=='object')return null;
 const n=v=>Number.isFinite(v)&&v>=0&&v<=1e6?Math.round(v):0;
 const fields=Array.isArray(raw.fields)?raw.fields.filter(f=>Array.isArray(f)&&f.length===2&&typeof f[0]==='string'&&/^[#@]/.test(f[0])&&f[0].length<=100&&typeof f[1]==='string'&&f[1]&&f[1].length<=MAX_DRAFT).slice(0,MAX_DRAFTS):[];
 const x=n(raw.x),y=n(raw.y);
 return x||y||fields.length?{x,y,fields}:null;
}
// The state goes in as a JSON literal, so it is data and never code. An
// empty field gets its draft back; a field the page filled itself is left.
export function restoreTabState(state){
 return `((s)=>{for(const [k,v] of s.fields){const el=k[0]==='#'?document.getElementById(k.slice(1)):document.getElementsByName(k.slice(1))[0];if(!el||el.value||!('value' in el))continue;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}scrollTo(s.x,s.y);return true;})(${JSON.stringify(tabState(state)??{x:0,y:0,fields:[]})})`;
}
export function createSessionManager({browser,now=Date.now,pause=wait,operationMs=DEFAULT_OPERATION_MS,onStall=()=>{},report=()=>{},memoryCheck=()=>({pressure:false}),allowKeyboard=false,allowExercise=false,generalWeb=false,cbsOnly=false,oneLiveTab=false}){
 const sharedUrlAllowed=generalWeb?publicWebUrl:cbsOnly?cbsWebUrl:null;
 let session=null,operation=null,recovering=false,memoryInterrupted=false;
 const publish=(event,fields={})=>{try{report({event,...fields});}catch{}};
 async function dispose(){const old=session;session=null;if(!old)return;const pages=old.tabs?old.tabs.map(t=>t.page).filter(Boolean):[old.page];await Promise.all(pages.map(p=>p.close().catch(()=>{})));}
 const cleanTitle=t=>typeof t==='string'?t.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80):'';
 // Tabs of a general-web session. s.page is always the active tab; every new
 // tab is its own guarded page, so the same network checks hold in each.
 // With oneLiveTab (the 512 MB cloud worker) only the active tab keeps a
 // page: a tab left behind is closed after its address, title, scroll position
 // and plain-text drafts are kept,
 // and reopens at that address when the owner or Hafize switches back. Three
 // loaded tabs measured past the worker's memory limit; one live tab fits.
 function tabOps(s){
  async function rest(t){
   if(!t?.page)return;
   const url=s.urlAllowed?.(await t.page.evaluate('location.href').catch(()=>''))??null;
   if(url){t.url=url;t.title=cleanTitle(await t.page.evaluate('document.title').catch(()=>t.title));t.state=tabState(await t.page.evaluate(READ_TAB_STATE).catch(()=>null));}
   else t.state=null;
   const p=t.page;t.page=null;await p.close().catch(()=>{});publish('tab_rested');
  }
  async function wake(t){
   await ensureMemory();
   t.page=await browser.openPage(pageOptions({s}));
   await t.page.send('Page.setDownloadBehavior',{behavior:'deny'}).catch(()=>{});
   s.page=t.page;s.revision=null;
   if(t.url!==SHARED_BLANK)await navigateShared(s,{url:t.url},pause);
   // Scroll position and plain-text drafts come back only on the very page they
   // were read from; a redirect elsewhere gets nothing.
   const state=t.state;t.state=null;
   if(state&&t.url!==SHARED_BLANK&&s.urlAllowed?.(await t.page.evaluate('location.href').catch(()=>''))===t.url)
    await t.page.evaluate(restoreTabState(state)).catch(()=>{});
  }
  const activate=async i=>{
   if(oneLiveTab&&i!==s.active)await rest(s.tabs[s.active]);
   s.active=i;const t=s.tabs[i];
   if(!t.page){await wake(t);return;}
   s.page=t.page;s.revision=null;s.page.send('Page.bringToFront').catch(()=>{});
  };
  return {
   async open(url){
    if(s.tabs.length>=MAX_TABS)throw fail('BROWSER_TAB_LIMIT',409);
    await ensureMemory();
    const back=s.active;
    if(oneLiveTab)await rest(s.tabs[back]);
    const page=await browser.openPage(pageOptions({s}));
    await page.send('Page.setDownloadBehavior',{behavior:'deny'}).catch(()=>{});
    s.tabs.push({page,url:SHARED_BLANK,title:''});await activate(s.tabs.length-1);
    // A tab whose first page cannot open is not left behind as an empty tab.
    try{await navigateShared(s,{url},pause);}
    catch(error){s.tabs.pop();await page.close().catch(()=>{});await activate(Math.min(back,s.tabs.length-1)).catch(()=>{});throw error;}
   },
   async switch(i){if(!s.tabs[i])throw fail('BROWSER_TAB_MISSING',404);if(i!==s.active||!s.tabs[i].page)await activate(i);},
   async close(i){
    if(!s.tabs[i])throw fail('BROWSER_TAB_MISSING',404);
    if(s.tabs.length===1)throw fail('BROWSER_TAB_LAST',409);
    const [gone]=s.tabs.splice(i,1);await gone.page?.close().catch(()=>{});
    const next=i<s.active?s.active-1:Math.min(s.active,s.tabs.length-1);
    // The closed tab may have been the active one: nothing is left to rest.
    s.active=next;await activate(next);
   },
  };
 }
 // Windows a page opens itself (target=_blank, window.open) are closed by the
 // browser layer at once and only their address reaches here. On the general
 // web an allowed address reopens as a guarded tab of the same session.
 const POPUP_QUEUE=4;
 const pageOptions=holder=>({guardNetwork:true,width:WIDTH,height:HEIGHT,onPopup:url=>{const s=holder.s;if(s&&s===session&&Array.isArray(s.popups)&&s.popups.length<POPUP_QUEUE)s.popups.push(url);}});
 const RANK={refused:1,limit:2,opened:3};
 async function adoptPopups(s){
  if(!s.web||!s.tabs||!s.popups?.length)return;
  const note=n=>{if(!s.popupNote||RANK[n]>RANK[s.popupNote])s.popupNote=n;};
  while(s.popups.length){
   const url=s.urlAllowed?.(s.popups.shift())??null;
   if(!url){note('refused');continue;}
   if(s.tabs.length>=MAX_TABS){note('limit');s.popups.length=0;break;}
   try{await tabOps(s).open(url);note('opened');publish('popup_tab');}
   catch(error){if(error?.code==='BROWSER_MEMORY_PRESSURE')throw error;note('refused');}
  }
 }
 function expired(s){return now()-s.last>IDLE_MS||now()-s.started>SESSION_MS;}
 function snapshot(){return {state:recovering?'recovering':operation?'working':session?'active':'idle',operation:operation?.op??null};}
 async function reap(){if(!operation&&!recovering&&session&&expired(session)){operation={op:'reap',owner:session.owner};try{await dispose();publish('expired');}finally{operation=null;}}}
 async function ensureMemory(){
  if(memoryInterrupted||memoryCheck().pressure){await dispose();browser.shutdown?.();throw fail('BROWSER_MEMORY_PRESSURE',503);}
 }
 function interruptMemory(){if(recovering||memoryInterrupted)return;memoryInterrupted=true;publish('memory_pressure');browser.shutdown?.();if(!operation){session=null;memoryInterrupted=false;}}
 async function capture(s,renew=false){
  await ensureMemory();
  await adoptPopups(s);
  const href=await s.page.evaluate('location.href');
  let url=s.fixture?(href==='about:blank'?SHARED_FIXTURE:null):s.web?(href==='about:blank'?SHARED_BLANK:(s.urlAllowed?.(href)??null)):targetUrl(href);
  // On a web session a refused page (private address, disallowed host/path, error page, non-https)
  // is replaced by an empty page; the session and its control state stay.
  if(!url&&s.web){await s.page.send('Page.navigate',{url:'about:blank'}).catch(()=>{});await pause(150);s.revision=null;url=SHARED_BLANK;}
  if(!url){await dispose();throw fail('BROWSER_TARGET_CHANGED',403);}
  const shot=await s.page.send('Page.captureScreenshot',{format:'jpeg',quality:70,captureBeyondViewport:false});
  if(typeof shot.data!=='string'||shot.data.length>2000000||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(shot.data))throw fail('BROWSER_FRAME_INVALID',502);
  await ensureMemory();
  if(renew)s.last=now();
  s.seq++;
  const frame={id:s.id,url,width:WIDTH,height:HEIGHT,seq:s.seq,image:shot.data,mode:'remote-interactive'};
  if(s.tabs){
   const t=s.tabs[s.active];t.url=url;t.title=cleanTitle(await s.page.evaluate('document.title').catch(()=>''));
   frame.tabs=s.tabs.map((x,i)=>({title:x.title,url:x.url,active:i===s.active}));
   if(s.popupNote){frame.popup=s.popupNote;s.popupNote=null;}
  }
  return s.shared?{...frame,...controlState(s)}:frame;
 }
 async function input(s,action){
  const a=inputAction(action,allowKeyboard);if(!a)throw fail('BROWSER_INPUT_INVALID',400);
  if(a.kind==='text'||a.kind==='key'){
   // Fixed expression only; never evaluate user-supplied text. Best-effort
   // sensitive-field detection; this feature is not for credentials.
   const focus=await s.page.evaluate(`(()=>{const e=document.activeElement;if(!e)return 'other';const tag=e.tagName;const hint=[e.getAttribute('autocomplete'),e.getAttribute('name'),e.getAttribute('id'),e.getAttribute('aria-label')].join(' ').toLowerCase();if(tag==='IFRAME'||e.shadowRoot||tag==='INPUT'&&e.type==='password'||/password|passcode|one-time-code|otp|cc-|credit.card|pin.code|secret/.test(hint))return 'sensitive';if(e.isContentEditable||tag==='TEXTAREA'||tag==='INPUT'&&['text','search','email','url','tel','number'].includes(e.type))return e.disabled||e.readOnly?'other':'editable';return 'other';})()`);
   if(focus==='sensitive'||a.kind==='text'&&focus!=='editable')throw fail('BROWSER_TEXT_FIELD_REQUIRED',400);
   if(a.kind==='text')await s.page.send('Input.insertText',{text:a.text});
   else{
    const params={key:a.key,code:a.key,windowsVirtualKeyCode:LOCAL_TEXT_KEYS[a.key],nativeVirtualKeyCode:LOCAL_TEXT_KEYS[a.key]};
    await s.page.send('Input.dispatchKeyEvent',{type:'rawKeyDown',...params});
    await s.page.send('Input.dispatchKeyEvent',{type:'keyUp',...params});
   }
   await pause(200);return;
  }
  const send=(type,params)=>s.page.send('Input.dispatchMouseEvent',{type,...params});
  if(a.kind==='wheel'){await send('mouseWheel',{x:a.x,y:a.y,deltaX:0,deltaY:a.delta});}
  else{
   await send('mousePressed',{x:a.x,y:a.y,button:'left',buttons:1,clickCount:1});
   try{
    if(a.kind==='drag')for(let i=1;i<=4;i++)await send('mouseMoved',{x:a.x+(a.toX-a.x)*i/4,y:a.y+(a.toY-a.y)*i/4,button:'left',buttons:1});
   }finally{await send('mouseReleased',{x:a.kind==='drag'?a.toX:a.x,y:a.kind==='drag'?a.toY:a.y,button:'left',buttons:0,clickCount:1}).catch(()=>{});}
  }
  await pause(300);
 }
 async function perform(scope,owner,body){
  const op=body.op;
  if(session&&expired(session)){await dispose();publish('expired');}
  if(op==='open'&&sharedUrlAllowed&&body.url===SHARED_BLANK){
   if(session&&session.owner!==owner)throw fail('BROWSER_OCCUPIED',429);
   if(session){await dispose();publish('replaced');}
   await ensureMemory();
   const holder={};
   const page=await browser.openPage(pageOptions(holder));
   session=makeShared({id:randomUUID(),owner,scope,page,requestedUrl:SHARED_BLANK,started:now(),last:now(),seq:0,tabs:[{page,url:SHARED_BLANK,title:''}],active:0,popups:[],popupNote:null,urlAllowed:sharedUrlAllowed},{web:true});
   holder.s=session;
   try{await page.send('Page.setDownloadBehavior',{behavior:'deny'}).catch(()=>{});return await capture(session,true);}
   catch(error){await dispose();throw error;}
  }
  if(op==='open'&&allowExercise&&body.url===SHARED_FIXTURE){
   if(session&&session.owner!==owner)throw fail('BROWSER_OCCUPIED',429);
   if(session){await dispose();publish('replaced');}
   await ensureMemory();
   const page=await browser.openPage({guardNetwork:true,width:WIDTH,height:HEIGHT});
   session=makeShared({id:randomUUID(),owner,scope,page,requestedUrl:SHARED_FIXTURE,started:now(),last:now(),seq:0},{fixture:true});
   try{await page.send('Page.setDownloadBehavior',{behavior:'deny'}).catch(()=>{});await page.evaluate('('+installFixture+')()');return await capture(session,true);}
   catch(error){await dispose();throw error;}
  }
  if(op==='open'){
   const url=targetUrl(body.url);if(!url)throw fail('BROWSER_TARGET_NOT_ALLOWED',403);
   if(session&&session.owner!==owner)throw fail('BROWSER_OCCUPIED',429);
   // Retry of the same opening request may recover its original session,
   // not create another Chromium context. Different authenticated session of
   // the same owner gets a fresh context, never the previous user's frames.
   if(session&&session.scope===scope&&session.requestedUrl===url&&body.fresh!==true)return capture(session,true);
   if(session){await dispose();publish('replaced');}
   await ensureMemory();
   const page=await browser.openPage({guardNetwork:true,width:WIDTH,height:HEIGHT});
   session={id:randomUUID(),owner,scope,page,requestedUrl:url,started:now(),last:now(),seq:0};
   try{
    await page.send('Page.setDownloadBehavior',{behavior:'deny'}).catch(()=>{});
    const load=page.waitForLoad(9000);
    const nav=await page.send('Page.navigate',{url});
    if(nav.errorText){
     const raw=String(nav.errorText);
     const networkCode=/^net::ERR_[A-Z0-9_]{1,64}$/.test(raw)?raw:'NAVIGATION_ERROR';
     publish('navigation_failed',{networkCode});
     const code=raw==='net::ERR_BLOCKED_BY_CLIENT'?'BROWSER_NETWORK_BLOCKED':raw==='net::ERR_TUNNEL_CONNECTION_FAILED'?'BROWSER_NETWORK_TUNNEL_FAILED':raw.startsWith('net::ERR_CERT_')?'BROWSER_NETWORK_CERTIFICATE':raw==='net::ERR_NAME_NOT_RESOLVED'?'BROWSER_NETWORK_DNS':'BROWSER_NAVIGATION_FAILED';
     throw fail(code,502);
    }
    const loaded=await load;await pause(500);
    publish('navigation',{loadEventObserved:Boolean(loaded)});
    return await capture(session,true);
   }catch(error){await dispose();throw error;}
  }
  // A repeated close is safe and cannot close someone else's context.
  if(op==='close'&&(!session||session.id!==body.id||session.scope!==scope))return {closed:true};
  if(!validId(body.id)||!session||session.id!==body.id||session.scope!==scope)throw fail('BROWSER_SESSION_EXPIRED',404);
  if(op==='close'){await dispose();return {closed:true};}
  if(op==='agent'){
   if(!session.shared)throw fail('BROWSER_AGENT_UNAVAILABLE',403);
   const s=session;
   try{return await agentStep(s,body,{now,pause,alive:()=>session===s&&!recovering&&!memoryInterrupted&&!expired(s),capture:x=>capture(x,true),tabs:s.tabs?tabOps(s):null,popups:s.tabs?()=>adoptPopups(s):null});}
   catch(error){if(session===s&&!/^BROWSER_(CONTROL_CHANGED|STALE_DOCUMENT|COMMAND_EXPIRED|APPROVAL_[A-Z]+|TARGET_MISSING|TARGET_NOT_ALLOWED|TAB_[A-Z]+|PRIVATE_INPUT_REQUIRED|ACTION_OUTCOME_UNKNOWN|HISTORY_EMPTY|NAVIGATION_FAILED|NETWORK_[A-Z]+)$/.test(error?.code))await dispose();throw error;}
  }
  if(op==='navigate'||op==='history'){
   // The owner's address bar and back/forward/reload on a general-web tab.
   if(!session.shared||!session.web)throw fail('BROWSER_TARGET_NOT_ALLOWED',403);
   if(session.controller!=='user')throw fail('BROWSER_CONTROL_CHANGED',409);
   const url=op==='navigate'?(session.urlAllowed?.(body.url)??null):null;
   if(op==='navigate'&&!url)throw fail('BROWSER_TARGET_NOT_ALLOWED',403);
   await navigateShared(session,op==='navigate'?{url}:{direction:body.direction},pause);
   return await capture(session,true);
  }
  if(op==='tab'){
   // The owner's own tab strip: open, switch or close while holding control.
   if(!session.shared||!session.tabs)throw fail('BROWSER_TARGET_NOT_ALLOWED',403);
   if(session.controller!=='user')throw fail('BROWSER_CONTROL_CHANGED',409);
   const t=tabOps(session);
   if(body.action==='open'){const url=session.urlAllowed?.(body.url)??null;if(!url)throw fail('BROWSER_TARGET_NOT_ALLOWED',403);await t.open(url);}
   else if(body.action==='switch')await t.switch(body.index);
   else await t.close(body.index);
   return await capture(session,true);
  }
  if(op==='input'){
   if(!inputAction(body.action,allowKeyboard))throw fail('BROWSER_INPUT_INVALID',400);
   if(session.shared&&session.controller!=='user')throw fail('BROWSER_CONTROL_CHANGED',409);
   try{await input(session,body.action);return await capture(session,true);}
   catch(error){if(error?.code!=='BROWSER_TEXT_FIELD_REQUIRED')await dispose();throw error;}
  }
  // Automatic frame refresh is observation, not human activity. Do not keep
  // an abandoned tab alive indefinitely or monopolize the free worker.
  try{return await capture(session,body.active===true);}
  catch(error){await dispose();throw error;}
 }
 async function execute(scope,body,owner=scope){
  if(!validScope(scope)||!validScope(owner)||!body||typeof body!=='object'||Array.isArray(body))throw fail('BROWSER_REQUEST_INVALID',400);
  const op=body.op,keys=Object.keys(body);
  const mine=s=>s&&s.id===body.id&&s.scope===scope&&s.owner===owner;
  if(op==='control'){
   // Owner control never waits behind a running agent step.
   if(!validId(body.id))throw fail('BROWSER_REQUEST_INVALID',400);
   if(!mine(session)||!session.shared||expired(session))throw fail('BROWSER_SESSION_EXPIRED',404);
   if(body.kind!=='take'&&operation)throw fail('BROWSER_BUSY',429);
   const result=control(session,body,now);publish('control',{kind:String(body.kind).slice(0,8)});return result;
  }
  if(op==='agent'){
   validateAgent(body,now());
   if(!mine(session)||!session.shared)throw fail('BROWSER_SESSION_EXPIRED',404);
   const replay=receipt(session,body);if(replay)return replay;
  }else{
  const expected=op==='open'||op==='navigate'?(op==='open'?['op','url']:['op','id','url']):op==='input'?['op','id','action']:op==='history'?['op','id','direction']:op==='tab'?(body.action==='open'?['op','id','action','url']:['op','id','action','index']):['op','id'];
  if(op==='tab'&&(!['open','switch','close'].includes(body.action)||(body.action==='open'?typeof body.url!=='string':!(Number.isSafeInteger(body.index)&&body.index>=0&&body.index<MAX_TABS))))throw fail('BROWSER_REQUEST_INVALID',400);
  const optional=op==='open'?['fresh']:op==='frame'?['active']:[];
  if(op==='history'&&!['back','forward','reload'].includes(body.direction))throw fail('BROWSER_REQUEST_INVALID',400);
  if(op==='navigate'&&typeof body.url!=='string')throw fail('BROWSER_REQUEST_INVALID',400);
  if(!['open','frame','input','close','navigate','history','tab'].includes(op)||expected.some(k=>!Object.hasOwn(body,k))||keys.some(k=>!expected.includes(k)&&!optional.includes(k))||optional.some(k=>Object.hasOwn(body,k)&&typeof body[k]!=='boolean'))throw fail('BROWSER_REQUEST_INVALID',400);
  if(op!=='open'&&!validId(body.id))throw fail('BROWSER_REQUEST_INVALID',400);
  }
  if(recovering)throw fail('BROWSER_RECOVERING',503);
  if(operation)throw fail(operation.owner!==owner?'BROWSER_OCCUPIED':operation.op==='open'?'BROWSER_STARTING':'BROWSER_BUSY',429);
  const current={op,owner};
  memoryInterrupted=false;operation=current;const began=now();let timer;
  try{
   const job=perform(scope,owner,body);
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{recovering=true;session=null;publish('operation_timeout',{op});try{onStall();}catch{}reject(fail('BROWSER_OPERATION_TIMEOUT',504));},operationMs);});
   const result=await Promise.race([job,deadline]);
   publish('operation',{op,ok:true,ms:Math.max(0,now()-began)});return result;
  }catch(error){if(memoryInterrupted){session=null;error=fail('BROWSER_MEMORY_PRESSURE',503);}publish('operation',{op,ok:false,code:typeof error?.code==='string'&&/^BROWSER_[A-Z_]+$/.test(error.code)?error.code:'BROWSER_WORKER_FAILED',ms:Math.max(0,now()-began)});throw error;}
  finally{clearTimeout(timer);if(operation===current){operation=null;memoryInterrupted=false;}}
 }
 return {allowExercise,generalWeb,oneLiveTab,maxTabs:generalWeb?MAX_TABS:1,sharedProtocol:SHARED_PROTOCOL,execute,reap,dispose,snapshot,interruptMemory};
}
