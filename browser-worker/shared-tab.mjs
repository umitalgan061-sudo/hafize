import {createHash,randomUUID} from 'node:crypto';
import {validId} from './policy.mjs';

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
export const SHARED_PROTOCOL=1;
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

// Fixed in-page reader. Returns roles, accessible names, values and headings.
// Sensitive fields report no value and mark the whole page as private.
function observePage(){
 const SEL='input,select,textarea,button,a[href],[role=button],[role=link],[role=textbox],[role=combobox],[contenteditable="true"]';
 const out=[];let sensitive=false;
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
  const r=e.getAttribute('role');if(r)return r;
  if(e.tagName==='A')return 'link';
  if(e.tagName==='BUTTON'||e.tagName==='INPUT'&&['submit','button','reset'].includes(e.type))return 'button';
  if(e.tagName==='SELECT')return 'combobox';
  if(e.tagName==='INPUT'&&['checkbox','radio'].includes(e.type))return e.type;
  return 'textbox';
 };
 const visit=root=>{
  for(const e of root.querySelectorAll('*')){
   if(e.shadowRoot)visit(e.shadowRoot);
   if(!e.matches(SEL))continue;
   const box=e.getBoundingClientRect();
   if(!box.width||!box.height||getComputedStyle(e).visibility==='hidden')continue;
   if(e.tagName==='IFRAME')continue;
   const hidden=secret(e);if(hidden)sensitive=true;
   const r=role(e);
   const item={role:r,name:name(e),disabled:Boolean(e.disabled)};
   if(hidden)item.sensitive=true;
   else if(r==='combobox'&&e.tagName==='SELECT'){item.value=e.options[e.selectedIndex]?.text??'';item.options=[...e.options].slice(0,20).map(o=>o.text.trim().slice(0,60));}
   else if(r==='textbox')item.value=String(e.value??e.innerText??'').slice(0,200);
   else if(r==='checkbox'||r==='radio')item.checked=Boolean(e.checked);
   if(r==='button'&&e.form&&(e.type==='submit'||e.tagName==='BUTTON'&&!e.getAttribute('type')))item.submits=true;
   if(r==='link')item.submits=true;
   out.push(item);
   if(out.length>=60)return;
  }
 };
 visit(document);
 const headings=[...document.querySelectorAll('h1,h2')].slice(0,6).map(h=>h.innerText.replace(/\s+/g,' ').trim().slice(0,120));
 return {title:document.title.slice(0,120),headings,elements:out,sensitive,origin:performance.timeOrigin};
}

// Finds the n-th element of the same walk and checks it still has the role
// and name that the caller saw. Returns false when it changed.
function locate(index,role,name,act){
 const SEL='input,select,textarea,button,a[href],[role=button],[role=link],[role=textbox],[role=combobox],[contenteditable="true"]';
 const found=[];
 const visit=root=>{for(const e of root.querySelectorAll('*')){if(e.shadowRoot)visit(e.shadowRoot);if(!e.matches(SEL)||e.tagName==='IFRAME')continue;const b=e.getBoundingClientRect();if(!b.width||!b.height||getComputedStyle(e).visibility==='hidden')continue;found.push(e);if(found.length>60)return;}};
 visit(document);
 const e=found[index];if(!e)return false;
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

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,24);

export function makeShared(session,{fixture=false}={}){
 Object.assign(session,{shared:true,fixture,controller:'agent',generation:1,revision:null,approval:null,receipts:new Map()});
 return session;
}

export async function readShared(s){
 const raw=await s.page.evaluate('('+observePage+')()');
 if(!raw||!Array.isArray(raw.elements))deny('BROWSER_FRAME_INVALID',502);
 const elements=raw.elements.map((e,i)=>({ref:'e'+i,...e}));
 const view={title:raw.title,headings:raw.headings,elements,sensitive:raw.sensitive===true};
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
 const shape={observe:['kind'],type:['kind','ref','text'],select:['kind','ref','option'],click:['kind','ref'],submit:['kind','ref','approval']}[a.kind];
 if(!shape||Object.keys(a).length!==shape.length||shape.some(k=>!Object.hasOwn(a,k))||a.kind!=='observe'&&!ref||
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

export async function agentStep(s,b,{now,alive,pause,capture}){
 const gen=b.generation;
 const guard=()=>{
  if(!alive())deny('BROWSER_SESSION_EXPIRED',404);
  if(s.controller!=='agent'||s.generation!==gen)deny('BROWSER_CONTROL_CHANGED');
  if(now()>=b.expires)deny('BROWSER_COMMAND_EXPIRED');
 };
 guard();
 const a=b.action;
 const before=await readShared(s);guard();
 if(a.kind!=='observe'&&before.revision!==b.revision)deny('BROWSER_STALE_DOCUMENT');
 if(before.sensitive&&a.kind!=='observe')deny('BROWSER_PRIVATE_INPUT_REQUIRED');
 let outcome='observed';
 if(a.kind!=='observe'){
  const index=Number(a.ref.slice(1)), el=before.elements[index];
  if(!el||el.disabled)deny('BROWSER_TARGET_MISSING');
  const at=(act)=>s.page.evaluate('('+locate+')('+index+','+JSON.stringify(el.role)+','+JSON.stringify(el.name)+','+JSON.stringify(act)+')');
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
     const result={...(await capture(s)),...controlState(s),status:'approval_required',changed:false,revision:before.revision,title:before.title,headings:before.headings,elements:before.elements,sensitive:false};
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
 }
 let after;
 try{after=await readShared(s);}catch(e){if(outcome==='submitted'||outcome==='clicked')deny('BROWSER_ACTION_OUTCOME_UNKNOWN');throw e;}
 const frame=await capture(s);
 const result={...frame,...controlState(s),status:outcome,changed:after.revision!==before.revision,revision:after.revision,title:after.title,headings:after.headings,elements:after.elements,sensitive:after.sensitive};
 remember(s,b,result);
 return result;
}
