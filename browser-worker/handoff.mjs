import {randomUUID} from 'node:crypto';
import {validId, WIDTH, HEIGHT} from './policy.mjs';

// No supplied HTML, URL, selector or script. This offline exercise cannot
// navigate, send a request or use an account. Never attach it to a map page.
function install(){
 document.head.innerHTML='<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; form-action &apos;none&apos;">';
 document.body.innerHTML=`<style>
 body{background:#edf3f6;color:#132f42;font:30px system-ui;padding:70px}
 main{padding:50px;background:white;border-radius:28px}small{color:#006457}
 input,select,button{font:inherit;padding:16px;border-radius:10px;border:2px solid #607784}
 input{width:360px}button{background:#006457;color:white}h2{font-size:34px}
 </style><main><small>Hafize · Çevrimdışı test</small><h1>Şehir arama</h1>
 <form><input aria-label="Şehir" maxlength="40"><select aria-label="Filtre"><option>Tümü</option><option>Otel</option></select>
 <button type="submit">Ara</button></form><h2>Gönderim bekliyor</h2></main>`;
 window.sample={nonce:crypto.getRandomValues(new Uint32Array(4)).join('-'),count:0};
 const form=document.querySelector('form');
 form.onsubmit=e=>{
  e.preventDefault();
  window.sample.count++;
  document.querySelector('h2').textContent='Sonuçlar · '+form.elements[0].value+' · '+form.elements[1].value;
 };
 form.elements[0].focus();
}
function inspect(){
 const f=document.querySelector('form'), s=window.sample;
 if(location.href!=='about:blank'||!s||!f||f.elements.length!==3||
    document.querySelectorAll('input,select,button,textarea,iframe,[contenteditable]').length!==3||
    f.elements[0].type!=='text'||f.elements[1].type!=='select-one'||f.elements[2].type!=='submit')return null;
 const city=f.elements[0].value, filter=f.elements[1].value;
 if(!/^[a-zA-ZçğıöşüÇĞİÖŞÜ ]{1,40}$/.test(city)||!['Otel','Tümü'].includes(filter))return null;
 return {nonce:s.nonce,count:s.count,city,filter,verified:s.count===1&&document.querySelector('h2').textContent==='Sonuçlar · '+city+' · '+filter};
}
function deny(code){throw Object.assign(Error(code),{code,status:409});}
export function validateExercise(b,now){
 const fields=['op','actionId','expires','kind'];
 if(b.kind!=='start')fields.push('id','revision','generation');
 if(b.kind==='edit')fields.push('city','filter');
 if(b.kind==='approve')fields.push('approval');
 if(!['start','take','edit','return','approve','stop'].includes(b.kind)||
    !validId(b.actionId)||Object.keys(b).length!==fields.length||fields.some(k=>!Object.hasOwn(b,k))||
    !Number.isSafeInteger(b.expires)||b.expires<=now||b.expires>now+15000||
    b.kind==='edit'&&(typeof b.city!=='string'||!/^[a-zA-ZçğıöşüÇĞİÖŞÜ ]{1,40}$/.test(b.city)||!['Tümü','Otel'].includes(b.filter)))
   deny('BROWSER_REQUEST_INVALID');
}
export function checkExercise(s,b){
 if(!s?.exercise||s.id!==b.id)deny('BROWSER_SESSION_EXPIRED');
 if(s.generation!==b.generation)deny('BROWSER_CONTROL_CHANGED');
 if(s.revision!==b.revision)deny('BROWSER_STALE_DOCUMENT');
}
export async function exercise(s,b,now,alive){
 const page=s.page;
 const guard=()=>{
  if(!alive()||now()>=b.expires)deny('BROWSER_CONTROL_CHANGED');
 };
 const read=async()=>{
  const state=await page.evaluate('('+inspect+')()');
  guard();
  if(!state||s.state&&s.state.nonce!==state.nonce)deny('BROWSER_STALE_DOCUMENT');
  return state;
 };
 const same=async()=>{
  if(JSON.stringify(await read())!==JSON.stringify(s.state))deny('BROWSER_STALE_DOCUMENT');
 };
 guard();
 if(b.kind==='start'){
  await page.evaluate('('+install+')()');
  guard();
  await page.send('Input.insertText',{text:'Ankara'});
  s.state=await read();
  if(s.state.city!=='Ankara'||s.state.count!==0)deny('BROWSER_STALE_DOCUMENT');
  s.phase='waiting';
 }else{
  await same();
  if(b.kind==='take'&&['waiting','approval'].includes(s.phase)){
   s.phase='manual';s.generation++;s.approval=null;
  }else if(b.kind==='edit'&&s.phase==='manual'){
   await page.evaluate('document.querySelector("input").select()');
   guard();
   await page.send('Input.insertText',{text:b.city});
   guard();
   await page.evaluate(b.filter==='Otel'?'document.querySelector("select").selectedIndex=1':'document.querySelector("select").selectedIndex=0');
   s.state=await read();
   if(s.state.city!==b.city||s.state.filter!==b.filter||s.state.count)deny('BROWSER_STALE_DOCUMENT');
  }else if(b.kind==='return'&&s.phase==='manual'){
   s.generation++;s.phase='approval';s.approval=randomUUID();s.until=now()+30000;
  }else if(b.kind==='approve'&&s.phase==='approval'&&s.approval===b.approval&&now()<s.until){
   s.approval=null;
   const before=s.state;
   guard();
   const clicked=await page.evaluate('JSON.stringify(('+inspect+')())==='+JSON.stringify(JSON.stringify(before))+' && (document.querySelector("button").click(),true)');
   const after=await read();
   if(!clicked||!after.verified||after.city!==before.city||after.filter!==before.filter)deny('BROWSER_ACTION_OUTCOME_UNKNOWN');
   s.phase='verified';s.state=after;
  }else deny('BROWSER_CONTROL_CHANGED');
 }
 const {data:image}=await page.send('Page.captureScreenshot',{format:'jpeg',quality:70,captureBeyondViewport:false});
 await same();
 if(typeof image!=='string'||image.length>2000000||!image.startsWith('/9j/'))deny('BROWSER_FRAME_INVALID');
 s.last=now();
 const {city,filter,verified}=s.state;
 return {id:s.id,revision:++s.revision,generation:s.generation,phase:s.phase,approval:s.approval,city,filter,verified,image,width:WIDTH,height:HEIGHT};
}
