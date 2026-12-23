import {createHash,randomUUID} from 'node:crypto';
import {validId,publicWebUrl} from './policy.mjs';

// One real page shared by the person and Hafize. The panel's frames, the
// person's mouse and keyboard ("input") and Hafize's structured actions
// ("agent") all run against the same page object of this session. Nothing
// here accepts a selector, script, URL or CDP method from the caller.
//
// Control: exactly one controller at a time, 'agent' or 'user'. Every change
// of controller increments the control generation. An agent command carries
// the generation and document revision it observed, a unique action id and a
// short expiry; anything stale is refused before the page is touched.

export const SHARED_FIXTURE='hafize-test:sehir-arama';
export const SHARED_PROTOCOL=2;
// Empty shared tab for the general web (local companion with its flag on).
export const SHARED_BLANK='hafize:yeni-sekme';
// Tabs of one general-web session (each is its own guarded page).
export const MAX_TABS=3;
const TAB_KINDS=new Set(['newtab','tab','closetab']);
const MAX_TEXT=200, MAX_RECEIPTS=64, APPROVAL_MS=30000, COMMAND_MS=15000;
const TEXT=/^[^\u0000-\u001f\u007f]{1,200}$/;

function deny(code,status=409){throw Object.assign(Error(code),{code,status});}

// Offline test page. No network, no URL, no account. Its random nonce lives
// only in page memory, so a reload or second browser cannot reproduce it.
export function installFixture(){
 document.head.innerHTML='<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; form-action &apos;none&apos;"><title>Şehir arama · Hafize test</title>';
 document.body.innerHTML=`<style>
 body{background:#edf3f6;color:#132f42;font:30px system-ui;padding:70px}
 main{padding:50px;background:white;border-radius:28px}small{color:#006457}
 input,select,button{font:inherit;padding:16px;border-radius:10px;border:2px solid #607784}
 input{width:360px}button{background:#006457;color:white}h2{font-size:34px}
 </style><main><small>Hafize · Çevrimdışı test</small><h1>Şehir arama</h1>
 <form><input aria-label="Şehir" maxlength="40"><select aria-label="Filtre"><option>Tümü</option><option>Otel</option><option>Müze</option></select>
 <button type="submit">Ara</button></form><h2>Gönderim bekliyor</h2></main>`;
 window.sample={nonce:crypto.getRandomValues(new Uint32Array(4)).join('-'),count:0};
 const form=document.querySelector('form');
 form.onsubmit=e=>{
  e.preventDefault();
  window.sample.count++;
  document.querySelector('h2').textContent='Sonuçlar · '+form.elements[0].value+' · '+form.elements[1].value;
 };
}

// Fixed in-page walk shared by the reader and the locator, so a ref always
// means the same element in both. Visible interactive elements in document
// order; on a long page those near the viewport are kept first, at most 60.
function walkPage(){
 const SEL='input,select,textarea,button,a[href],[role=button],[role=link],[role=textbox],[role=combobox],[role=searchbox],[contenteditable="true"]';
 const all=[];
 const visit=root=>{for(const e of root.querySelectorAll('*')){if(all.length>=400)return;if(e.shadowRoot)visit(e.shadowRoot);if(!e.matches(SEL)||e.tagName==='IFRAME')continue;const b=e.getBoundingClientRect();if(!b.width||!b.height||getComputedStyle(e).visibility==='hidden')continue;all.push(e);}};
 visit(document);
 if(all.length<=60)return all;
 const h=innerHeight,near=e=>{const b=e.getBoundingClientRect();return b.bottom>-h*0.5&&b.top<h*1.5;};
 const keep=new Set(all.filter(near).slice(0,60));
 for(const e of all){if(keep.size>=60)break;keep.add(e);}
 return all.filter(e=>keep.has(e));
}

// Fixed in-page reader. Returns roles, accessible names, values and headings.
// Sensitive fields report no value and mark the whole page as private.
// On the general web (web=true) a link or GET form only navigates, so it is
// not treated as a submission unless its name reads as a state change.
function observePage(walk,web){
 const out=[];let sensitive=false;
 const RISKY=/\b(?:sil|silin|delete|remove|kaldır|satın|öde|ödeme|pay|buy|checkout|sepet|cart|sipariş|order|rezerv|book|gönder|send|onayla|confirm|abone|subscribe|unsubscribe|çıkış|logout|log out|sign out|kaydol|sign up|register|hesap oluştur|yayınla|publish|paylaş|share|transfer|bağış|donate)/i;
 const secret=e=>{
  const hint=[e.getAttribute('autocomplete'),e.getAttribute('name'),e.getAttribute('id'),e.getAttribute('aria-label'),e.getAttribute('placeholder')].join(' ').toLowerCase();
  return e.tagName==='INPUT'&&['password','hidden','file'].includes(e.type)||/password|parola|şifre|passcode|one-time-code|otp|cc-|credit.card|kart numara|cvc|cvv|pin.code|secret|captcha|tc kimlik|kimlik no/.test(hint);
 };
 const name=e=>{
  const label=e.getAttribute('aria-label')||(e.labels&&e.labels[0]&&e.labels[0].innerText)||e.getAttribute('placeholder')||e.getAttribute('title')||
   (e.tagName==='INPUT'&&['submit','button'].includes(e.type)?e.value:'')||e.innerText||'';
  return String(label).replace(/\s+/g,' ').trim().slice(0,80);
 };
 const role=e=>{
  const r=e.getAttribute('role');if(r)return r==='searchbox'?'textbox':r;
  if(e.tagName==='A')return 'link';
  if(e.tagName==='BUTTON'||e.tagName==='INPUT'&&['submit','button','reset'].includes(e.type))return 'button';
  if(e.tagName==='SELECT')return 'combobox';
  if(e.tagName==='INPUT'&&['checkbox','radio'].includes(e.type))return e.type;
  return 'textbox';
 };
 for(const e of walk()){
  const hidden=secret(e);if(hidden)sensitive=true;
  const r=role(e);
  const item={role:r,name:name(e),disabled:Boolean(e.disabled)};
  if(hidden)item.sensitive=true;
  else if(r==='combobox'&&e.tagName==='SELECT'){item.value=e.options[e.selectedIndex]?.text??'';item.options=[...e.options].slice(0,20).map(o=>o.text.trim().slice(0,60));}
  else if(r==='textbox')item.value=String(e.value??e.innerText??'').slice(0,200);
  else if(r==='checkbox'||r==='radio')item.checked=Boolean(e.checked);
  const formSubmit=r==='button'&&e.form&&(e.type==='submit'||e.tagName==='BUTTON'&&!e.getAttribute('type'));
  if(!web){if(formSubmit||r==='link')item.submits=true;}
  else if(RISKY.test(item.name)||formSubmit&&(String(e.form.method).toLowerCase()!=='get'||[...e.form.elements].some(secret)))item.submits=true;
  out.push(item);
 }
 const headings=[...document.querySelectorAll('h1,h2')].slice(0,6).map(h=>h.innerText.replace(/\s+/g,' ').trim().slice(0,120));
 const result={title:document.title.slice(0,120),headings,elements:out,sensitive,origin:performance.timeOrigin};
 if(web){
  const main=document.querySelector('main,[role=main],article')||document.body;
  result.text=String(main?main.innerText:'').replace(/\s+/g,' ').trim().slice(0,1500);
  result.scroll={y:Math.round(scrollY),max:Math.max(0,Math.round(document.documentElement.scrollHeight-innerHeight))};
  // Data tables the reader can see, and the site's own schema.org offers.
  // Both are page content: trimmed here, checked again by the worker.
  const clip=(v,n)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,n);
  const cells=r=>[...r.cells].slice(0,6).map(c=>clip(c.innerText,40));
  result.tables=[...document.querySelectorAll('table')].slice(0,40).filter(t=>{
   if(t.querySelector('table,input,select,textarea,[contenteditable]'))return false;
   const b=t.getBoundingClientRect();return b.width>0&&b.height>0&&getComputedStyle(t).visibility!=='hidden';
  }).map(t=>{
   const first=t.rows[0];
   const head=t.tHead&&t.tHead.rows[0]||(first&&first.cells.length&&[...first.cells].every(c=>c.tagName==='TH')?first:null);
   const rows=[...t.rows].filter(r=>r!==head&&!(t.tHead&&t.tHead.contains(r))).map(cells).filter(r=>r.some(Boolean));
   return {caption:clip(t.caption&&t.caption.innerText,80),headers:head?cells(head):[],rows:rows.slice(0,8)};
  }).filter(t=>t.rows.length>=2&&t.rows.some(r=>r.length>=2)).slice(0,2);
  const offers=[],AV={InStock:'in_stock',OnlineOnly:'in_stock',InStoreOnly:'in_stock',LimitedAvailability:'limited',PreOrder:'preorder',BackOrder:'preorder',OutOfStock:'out_of_stock',SoldOut:'out_of_stock',Discontinued:'out_of_stock'};
  const visit=(n,name,depth)=>{
   if(depth>6||offers.length>=6||!n||typeof n!=='object')return;
   if(Array.isArray(n)){for(const x of n.slice(0,50))visit(x,name,depth+1);return;}
   const types=[].concat(n['@type']||[]).map(String);
   const own=typeof n.name==='string'?n.name:name;
   if(types.some(t=>/Offer$/.test(t))){
    const spec=n.priceSpecification&&typeof n.priceSpecification==='object'?n.priceSpecification:{};
    const price=String(n.price??n.lowPrice??spec.price??'').trim(),currency=String(n.priceCurrency??spec.priceCurrency??'');
    if(/^\d[\d.,]{0,15}$/.test(price))offers.push({name:clip(own,120),price,currency:/^[A-Z]{3}$/.test(currency)?currency:'',availability:AV[String(n.availability||'').split('/').pop()]||'unknown'});
   }
   for(const k of ['@graph','offers','itemListElement','item','mainEntity'])if(n[k])visit(n[k],own,depth+1);
  };
  for(const el of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0,8)){try{visit(JSON.parse(String(el.textContent).slice(0,200000)),'',0);}catch{}}
  result.offers=offers;
 }
 return result;
}

// Checks what the page returned; anything outside the shape is dropped.
const AVAILABILITY=new Set(['in_stock','limited','preorder','out_of_stock','unknown']);
const str=(v,n)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,n):'';
const list=(v,n)=>Array.isArray(v)?v.slice(0,n):[];
export function pageFacts(raw){
 const tables=list(raw?.tables,2).filter(t=>t&&typeof t==='object').map(t=>({caption:str(t.caption,80),headers:list(t.headers,6).map(x=>str(x,40)),rows:list(t.rows,8).map(r=>list(r,6).map(x=>str(x,40))).filter(r=>r.some(Boolean))})).filter(t=>t.rows.length);
 const offers=list(raw?.offers,6).filter(o=>o&&typeof o==='object'&&typeof o.price==='string'&&/^\d[\d.,]{0,15}$/.test(o.price)).map(o=>({name:str(o.name,120),price:o.price,currency:typeof o.currency==='string'&&/^[A-Z]{3}$/.test(o.currency)?o.currency:'',availability:AVAILABILITY.has(o.availability)?o.availability:'unknown'}));
 return {tables,offers};
}
const webPart=v=>({text:v.text,scroll:v.scroll,tables:v.tables,offers:v.offers});

// Finds the n-th element of the same walk and checks it still has the role
// and name that the caller saw. Returns false when it changed.
function locate(walk,index,name,act){
 const e=walk()[index];if(!e)return false;
 const label=String(e.getAttribute('aria-label')||(e.labels&&e.labels[0]&&e.labels[0].innerText)||e.getAttribute('placeholder')||e.getAttribute('title')||(e.tagName==='INPUT'&&['submit','button'].includes(e.type)?e.value:'')||e.innerText||'').replace(/\s+/g,' ').trim().slice(0,80);
 if(label!==name)return false;
 e.scrollIntoView({block:'center',inline:'center'});
 if(act==='focus'){e.focus();if(typeof e.select==='function')e.select();return document.activeElement===e||e.contains(document.activeElement);}
 if(act&&act.option!==undefined){
  const i=[...e.options].findIndex(o=>o.text.trim().slice(0,60)===act.option);if(i<0)return false;
  e.focus();e.selectedIndex=i;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;
 }
 const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};
}
const inPage=(fn,...args)=>'(()=>{const walk='+walkPage+';return ('+fn+')(walk'+args.map(a=>','+JSON.stringify(a)).join('')+');})()';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,24);

export function makeShared(session,{fixture=false,web=false}={}){
 Object.assign(session,{shared:true,fixture,web,controller:'agent',generation:1,revision:null,approval:null,receipts:new Map()});
 return session;
}

export async function readShared(s){
 const raw=await s.page.evaluate(inPage(observePage,s.web===true));
 if(!raw||!Array.isArray(raw.elements))deny('BROWSER_FRAME_INVALID',502);
 const elements=raw.elements.map((e,i)=>({ref:'e'+i,...e}));
 const view={title:raw.title,headings:raw.headings,elements,sensitive:raw.sensitive===true,...(s.web?{text:typeof raw.text==='string'?raw.text.slice(0,1500):'',scroll:raw.scroll&&Number.isFinite(raw.scroll.y)&&Number.isFinite(raw.scroll.max)?{y:raw.scroll.y,max:raw.scroll.max}:{y:0,max:0},...(raw.sensitive===true?{tables:[],offers:[]}:pageFacts(raw))}:{})};
 s.revision=digest({o:raw.origin,v:view});
 return {...view,revision:s.revision};
}

export function controlState(s){
 return {controller:s.controller,generation:s.generation,approval:s.approval?{id:s.approval.id,target:s.approval.target,until:s.approval.until,granted:s.approval.granted}:null};
}

// Owner-side control. Handled without waiting for a running agent step: the
// generation bump makes that step fail its next guard.
export function control(s,b,now){
 const keys=b.kind==='approve'||b.kind==='deny'?['op','id','kind','approval']:['op','id','kind'];
 if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))deny('BROWSER_REQUEST_INVALID',400);
 if(b.kind==='take'){s.controller='user';s.generation++;s.approval=null;}
 else if(b.kind==='return'){if(s.controller!=='user')deny('BROWSER_CONTROL_CHANGED');s.controller='agent';s.generation++;s.approval=null;s.revision=null;}
 else if(b.kind==='approve'||b.kind==='deny'){
  const a=s.approval;
  if(!a||!validId(b.approval)||a.id!==b.approval||a.generation!==s.generation||now()>=a.until)deny('BROWSER_APPROVAL_EXPIRED');
  if(b.kind==='deny')s.approval=null;else a.granted=true;
 }
 else deny('BROWSER_REQUEST_INVALID',400);
 return controlState(s);
}

export function validateAgent(b,now){
 const keys=['op','id','generation','revision','actionId','expires','action'];
 if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||!validId(b.id)||!validId(b.actionId)||
    !Number.isSafeInteger(b.generation)||!(b.revision===null||typeof b.revision==='string'&&/^[a-f0-9]{24}$/.test(b.revision))||
    !Number.isSafeInteger(b.expires)||b.expires>now+COMMAND_MS)deny('BROWSER_REQUEST_INVALID',400);
 if(b.expires<=now)deny('BROWSER_COMMAND_EXPIRED');
 const a=b.action;
 if(!a||typeof a!=='object'||Array.isArray(a))deny('BROWSER_REQUEST_INVALID',400);
 const ref=typeof a.ref==='string'&&/^e\d{1,2}$/.test(a.ref);
 const shape={observe:['kind'],type:['kind','ref','text'],select:['kind','ref','option'],click:['kind','ref'],submit:['kind','ref','approval'],navigate:['kind','url'],scroll:['kind','direction'],back:['kind'],newtab:['kind','url'],tab:['kind','index'],closetab:['kind','index']}[a.kind];
 const free=a.kind==='observe'||a.kind==='navigate'||a.kind==='scroll'||a.kind==='back'||TAB_KINDS.has(a.kind);
 if(!shape||Object.keys(a).length!==shape.length||shape.some(k=>!Object.hasOwn(a,k))||!free&&!ref||
    (a.kind==='navigate'||a.kind==='newtab')&&!publicWebUrl(a.url)||(a.kind==='tab'||a.kind==='closetab')&&!(Number.isSafeInteger(a.index)&&a.index>=0&&a.index<MAX_TABS)||a.kind==='scroll'&&a.direction!=='down'&&a.direction!=='up'||
    a.kind==='type'&&(typeof a.text!=='string'||!TEXT.test(a.text)||a.text.length>MAX_TEXT)||
    a.kind==='select'&&(typeof a.option!=='string'||!TEXT.test(a.option)||a.option.length>60)||
    a.kind==='submit'&&!(a.approval===null||validId(a.approval)))deny('BROWSER_REQUEST_INVALID',400);
 if(a.kind!=='observe'&&b.revision===null)deny('BROWSER_STALE_DOCUMENT');
}

// Replays return the first result; a reused action id with another body is refused.
export function receipt(s,b){
 const r=s.receipts.get(b.actionId);
 if(!r)return null;
 if(r.key!==JSON.stringify(b))deny('BROWSER_REQUEST_INVALID',400);
 return r.result;
}
function remember(s,b,result){
 s.receipts.set(b.actionId,{key:JSON.stringify(b),result});
 while(s.receipts.size>MAX_RECEIPTS)s.receipts.delete(s.receipts.keys().next().value);
}

// Navigates the shared page. A refused or failed load leaves an empty page
// (never the error page) and reports why; the session itself stays.
const NAV_CODES={'net::ERR_BLOCKED_BY_CLIENT':'BROWSER_NETWORK_BLOCKED','net::ERR_TUNNEL_CONNECTION_FAILED':'BROWSER_NETWORK_BLOCKED','net::ERR_NAME_NOT_RESOLVED':'BROWSER_NETWORK_DNS'};
export async function navigateShared(s,how,pause){
 const load=s.page.waitForLoad(12000);
 let error='';
 if(how.url){
  if(typeof s.urlAllowed==='function'&&!s.urlAllowed(how.url))deny('BROWSER_TARGET_NOT_ALLOWED',403);
  const nav=await s.page.send('Page.navigate',{url:how.url});error=String(nav?.errorText||'');
 }
 else if(how.direction==='reload')await s.page.send('Page.reload',{ignoreCache:false});
 else{
  // A page that redirects on arrival leaves an entry that bounces straight
  // back; skip entries that land on the page we are leaving (at most twice).
  const step=how.direction==='back'?-1:1;
  for(let tries=0;tries<3;tries++){
   const h=await s.page.send('Page.getNavigationHistory');
   const entries=Array.isArray(h?.entries)?h.entries:[];
   const at=Number(h?.currentIndex),from=entries[at]?.url;
   let i=at+step;
   while(entries[i]&&(entries[i].url===from||entries[i].url==='about:blank'))i+=step;
   const entry=entries[i];
   if(!entry||!Number.isSafeInteger(entry.id)){if(tries)break;deny('BROWSER_HISTORY_EMPTY');}
   if(!(typeof s.urlAllowed==='function'?s.urlAllowed(entry.url):publicWebUrl(entry.url)))deny('BROWSER_TARGET_NOT_ALLOWED',403);
   const landed=s.page.waitForLoad(12000);
   await s.page.send('Page.navigateToHistoryEntry',{entryId:entry.id});
   await landed;await pause(300);
   const now=await s.page.evaluate('location.href').catch(()=>'');
   if(now!==from)break;
  }
 }
 if(error){
  await s.page.send('Page.navigate',{url:'about:blank'}).catch(()=>{});
  deny(NAV_CODES[error]||(error.startsWith('net::ERR_CERT_')?'BROWSER_NETWORK_CERTIFICATE':'BROWSER_NAVIGATION_FAILED'),502);
 }
 await load;await pause(400);
 s.revision=null;
}

export async function agentStep(s,b,{now,alive,pause,capture,tabs,popups}){
 const gen=b.generation;
 const guard=()=>{
  if(!alive())deny('BROWSER_SESSION_EXPIRED',404);
  if(s.controller!=='agent'||s.generation!==gen)deny('BROWSER_CONTROL_CHANGED');
  if(now()>=b.expires)deny('BROWSER_COMMAND_EXPIRED');
 };
 guard();
 const a=b.action;
 const before=await readShared(s);guard();
 // Moving (navigate, back, scroll) does not act on what the page shows, so a page that
 // redirected or updated itself after the last look does not make it stale.
 const tab=TAB_KINDS.has(a.kind);
 const free=a.kind==='observe'||a.kind==='navigate'||a.kind==='back'||a.kind==='scroll'||tab;
 if(!free&&before.revision!==b.revision)deny('BROWSER_STALE_DOCUMENT');
 if((a.kind==='navigate'||a.kind==='scroll'||a.kind==='back'||tab)&&!s.web)deny('BROWSER_TARGET_NOT_ALLOWED',403);
 // Leaving a private page or moving on it is safe; acting inside it is not.
 if(before.sensitive&&a.kind!=='observe'&&a.kind!=='navigate'&&a.kind!=='back'&&!tab)deny('BROWSER_PRIVATE_INPUT_REQUIRED');
 let outcome='observed';
 if(tab){
  if(!tabs)deny('BROWSER_TARGET_NOT_ALLOWED',403);
  if(a.kind==='newtab'){await tabs.open(a.url);outcome='tab_opened';}
  else if(a.kind==='tab'){await tabs.switch(a.index);outcome='tab_switched';}
  else{await tabs.close(a.index);outcome='tab_closed';}
  guard();
 }
 else if(a.kind==='navigate'||a.kind==='back'){await navigateShared(s,a.kind==='back'?{direction:'back'}:{url:a.url},pause);guard();outcome='navigated';}
 else if(a.kind==='scroll'){await s.page.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:550,y:400,deltaX:0,deltaY:a.direction==='down'?600:-600});await pause(350);outcome='scrolled';}
 else if(a.kind!=='observe'){
  const index=Number(a.ref.slice(1)), el=before.elements[index];
  if(!el||el.disabled)deny('BROWSER_TARGET_MISSING');
  const at=(act)=>s.page.evaluate(inPage(locate,index,el.name,act));
  if(a.kind==='type'){
   if(el.role!=='textbox'||el.sensitive)deny('BROWSER_TARGET_MISSING');
   if(await at('focus')!==true)deny('BROWSER_STALE_DOCUMENT');guard();
   await s.page.send('Input.insertText',{text:a.text});outcome='field_changed';
  }else if(a.kind==='select'){
   if(el.role!=='combobox'||!el.options?.includes(a.option))deny('BROWSER_TARGET_MISSING');
   if(await at({option:a.option})!==true)deny('BROWSER_STALE_DOCUMENT');outcome='field_changed';
  }else{
   if(el.role!=='button'&&el.role!=='link'&&el.role!=='checkbox'&&el.role!=='radio')deny('BROWSER_TARGET_MISSING');
   const risky=el.submits===true;
   if(a.kind==='click'&&risky||a.kind==='submit'&&!risky)deny('BROWSER_APPROVAL_REQUIRED');
   if(risky){
    const p=s.approval;
    const bound=p&&p.ref===a.ref&&p.name===el.name&&p.revision===before.revision&&p.generation===gen&&now()<p.until;
    if(!bound||a.approval===null||a.approval!==p.id){
     // Ask the owner. The model never receives a way to grant it.
     s.approval={id:randomUUID(),ref:a.ref,name:el.name,revision:before.revision,generation:gen,until:now()+APPROVAL_MS,granted:false,
      target:{role:el.role,name:el.name,fields:before.elements.filter(e=>e.role==='textbox'&&!e.sensitive||e.role==='combobox').slice(0,8).map(e=>({name:e.name,value:e.value}))}};
     const result={...(await capture(s)),...controlState(s),status:'approval_required',changed:false,revision:before.revision,title:before.title,headings:before.headings,elements:before.elements,sensitive:false,...(s.web?webPart(before):{})};
     remember(s,b,result);
     return result;
    }
    if(!p.granted)deny('BROWSER_APPROVAL_PENDING');
    s.approval=null;
   }
   const point=await at(null);guard();
   if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))deny('BROWSER_STALE_DOCUMENT');
   // From here the site may have received the action. Never repeat it.
   try{
    const send=(type)=>s.page.send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
    await send('mousePressed');await send('mouseReleased');
   }catch{deny('BROWSER_ACTION_OUTCOME_UNKNOWN');}
   outcome=risky?'submitted':'clicked';
  }
  await pause(250);
  // A click may open a new window; it becomes the active tab before the page is read again.
  if(popups&&(outcome==='clicked'||outcome==='submitted'))await popups().catch(()=>{});
 }
 let after;
 // A click on the general web may start a navigation; read again once it settles.
 for(let tries=s.web?4:1;;){
  try{after=await readShared(s);break;}
  catch(e){if(--tries>0&&e?.code!=='BROWSER_FRAME_INVALID'){await pause(600);continue;}if(outcome==='submitted'||outcome==='clicked')deny('BROWSER_ACTION_OUTCOME_UNKNOWN');throw e;}
 }
 const frame=await capture(s);
 const result={...frame,...controlState(s),status:outcome,changed:after.revision!==before.revision,revision:after.revision,title:after.title,headings:after.headings,elements:after.elements,sensitive:after.sensitive,...(s.web?webPart(after):{})};
 remember(s,b,result);
 return result;
}
