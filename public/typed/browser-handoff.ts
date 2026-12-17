import type {LocalBrowserClient,SharedFrame,SharedView,SharedControl} from './local-browser-client.ts';
import {imagePoint,type RemoteAction} from './remote-browser-viewport.ts';

// The shared tab, as the owner sees it. One real page in the local Chromium:
// Hafize acts on it through structured steps (read, type, submit with
// approval); the owner takes control and uses the same page with the mouse
// and keyboard. "Kontrolü devral" goes out at once and voids Hafize's queued
// step; on "Hafize’ye geri ver" Hafize reads the page again before acting.
// Hafize's steps here are a fixed demonstration on the offline test page.
const KEYS:[string,string][]= [['Home','Başa'],['End','Sona'],['Backspace','Sil ←'],['Tab','Tab'],['ArrowUp','↑'],['ArrowDown','↓'],['Enter','Enter'],['Escape','Esc']];
const CITY=/^[a-zA-ZçğıöşüÇĞİÖŞÜ ]{1,40}$/;

export function showHandoff(doc:Document,stage:HTMLElement,client:LocalBrowserClient,ended:(message:string)=>void){
 const win=doc.defaultView!;
 const root=doc.createElement('section');root.className='hz-handoff';
 const bar=doc.createElement('div');bar.className='hz-handoff-bar';
 const who=doc.createElement('strong');who.setAttribute('role','status');
 const engine=doc.createElement('span');engine.textContent='Yerel Chromium · canlı sekme · çevrimdışı test sayfası';
 const status=doc.createElement('p');status.setAttribute('aria-live','polite');
 const image=doc.createElement('img');image.alt='Canlı sekme · şehir araması test sayfası';image.draggable=false;
 const manual=doc.createElement('form');manual.className='hz-handoff-manual';manual.hidden=true;
 const text=doc.createElement('input');text.setAttribute('aria-label','Canlı sayfaya yaz');text.maxLength=200;text.autocomplete='off';text.spellcheck=false;text.placeholder='Seçili alana yazılacak metin';
 const write=doc.createElement('button');write.type='submit';write.textContent='Yaz';
 const keys=doc.createElement('div');
 for(const [key,label] of KEYS){const b=doc.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-label','Tuş '+key);b.addEventListener('click',()=>user({kind:'key',key}));keys.append(b);}
 manual.append(text,write,keys);
 const card=doc.createElement('div');card.className='hz-handoff-card';card.hidden=true;
 const controls=doc.createElement('div');controls.className='hz-handoff-controls';
 const takeButton=button('Kontrolü devral',()=>{take();});
 const giveButton=button('Hafize’ye geri ver',()=>{give();});
 controls.append(takeButton,giveButton,button('Durdur',()=>stop()));
 bar.append(who,engine);
 root.append(bar,controls,status,card,image,manual);
 let id='',frame:SharedFrame|undefined,view:SharedView|undefined,closed=false,inputBusy=false;
 let agentAbort=new AbortController();
 const life=new AbortController();
 const pendingText:RemoteAction[]=[];
 function button(label:string,action:()=>void){const n=doc.createElement('button');n.type='button';n.textContent=label;n.addEventListener('click',action);return n;}
 function say(message:string){status.textContent=message;}
 function show(f:SharedFrame|SharedControl){
  // Control replies carry no picture; keep the last picture but always take the new generation.
  if('image' in f){frame=f;image.src='data:image/jpeg;base64,'+f.image;}
  else if(frame)frame={...frame,controller:f.controller,generation:f.generation,approval:f.approval};
  const mine=f.controller==='user';
  who.textContent=mine?'Kontrol sende':'Kontrol Hafize’de';
  root.dataset.controller=f.controller;
  manual.hidden=!mine;takeButton.hidden=mine;giveButton.hidden=!mine;
  image.classList.toggle('hz-handoff-live',mine);
 }
 function stop(message='Canlı sekme kapatıldı.'){
  if(closed)return;
  closed=true;agentAbort.abort();life.abort();
  doc.removeEventListener('visibilitychange',hide);win.removeEventListener('pagehide',hide);
  if(id)void client.shared.close(id).catch(()=>{});
  image.removeAttribute('src');root.remove();ended(message);
 }
 function hide(){if(doc.hidden)stop('Sekme arka plana alındığı için canlı oturum kapatıldı.');}
 function lost(error:unknown,what:string){
  if(closed)return;
  const code=String((error as {code?:unknown})?.code||'');
  if((error as {name?:string})?.name==='AbortError')return;
  if(code==='BROWSER_CONTROL_CHANGED'){if(frame?.controller!=='user')say('Kontrol değişti; Hafize bu adımı yapmadı.');return;}
  if(code==='BROWSER_ACTION_OUTCOME_UNKNOWN'){say('İşlemin sonucu bilinmiyor. Tekrar gönderilmedi; sayfayı okuyup kontrol et.');return;}
  stop(what+' Yerel bağlantı veya oturum kesildi.');
 }
 // ---- Hafize's side: structured steps only, each bound to what it last read.
 async function step(action:Record<string,unknown>,signal:AbortSignal){
  const seen={generation:frame!.generation,revision:action.kind==='observe'?null:view!.revision};
  const next=await client.shared.agent(id,seen,action,signal);
  if(signal.aborted)throw Object.assign(Error('aborted'),{name:'AbortError'});
  view=next;show(next);return next;
 }
 const ref=(name:string)=>view?.elements.find(e=>e.name===name)?.ref;
 const value=(name:string)=>view?.elements.find(e=>e.name===name)?.value??'';
 async function hafizeStart(){
  const signal=agentAbort.signal;
  try{
   await step({kind:'observe'},signal);
   const field=ref('Şehir');if(!field)throw Error('BROWSER_TARGET_MISSING');
   await step({kind:'type',ref:field,text:'Ankara'},signal);
   say('Hafize “Ankara” yazdı ve göndermeden bekliyor. İstersen kontrolü devral.');
  }catch(error){lost(error,'Hafize sayfayı okuyamadı.');}
 }
 async function hafizeResume(){
  const signal=agentAbort.signal;
  try{
   await step({kind:'observe'},signal);
   const city=value('Şehir'),filter=value('Filtre');
   if(!CITY.test(city)){say('Şehir alanında yalnızca şehir adı olmalı. Kontrolü devralıp düzelt.');return;}
   say('Değişikliği gördüm: '+city+' · '+filter+'. Senin seçimini değiştirmiyorum.');
   const button=ref('Ara');if(!button)throw Error('BROWSER_TARGET_MISSING');
   const asked=await step({kind:'submit',ref:button,approval:null},signal);
   if(asked.status!=='approval_required'||!asked.approval)throw Error('BROWSER_FRAME_INVALID');
   askApproval(asked.approval.id,city,filter);
  }catch(error){lost(error,'Hafize sayfayı yeniden okuyamadı.');}
 }
 function askApproval(approval:string,city:string,filter:string){
  card.replaceChildren();card.hidden=false;
  const q=doc.createElement('p');q.textContent='Değişikliği gördüm: '+city+' · '+filter+'. Bu değerlerle bir kez arayayım mı? Dışarıya veri gönderilmez.';
  card.append(q,button('Aramayı onayla',()=>void approve(approval,city,filter)),button('Reddet',()=>void deny(approval)));
 }
 async function approve(approval:string,city:string,filter:string){
  card.hidden=true;
  const signal=agentAbort.signal;
  try{
   await client.shared.control(id,'approve',life.signal,approval);
   const done=await step({kind:'submit',ref:ref('Ara')!,approval},signal);
   if(done.status!=='submitted'){say('Arama gönderilmedi.');return;}
   const expected='Sonuçlar · '+city+' · '+filter;
   say(done.headings.includes(expected)?'Sonuç başlığı doğrulandı · '+city+' · '+filter:'Arama gönderildi ama beklenen başlık görünmedi. Tekrar gönderilmedi.');
  }catch(error){
   const code=String((error as {code?:unknown})?.code||'');
   if(code==='BROWSER_APPROVAL_EXPIRED'||code==='BROWSER_STALE_DOCUMENT'){say('Onay süresi doldu veya sayfa değişti. Arama yapılmadı.');return;}
   lost(error,'Arama yapılamadı.');
  }
 }
 async function deny(approval:string){
  card.hidden=true;
  try{show(await client.shared.control(id,'deny',life.signal,approval));say('Arama yapılmadı. Hafize bekliyor.');}catch(error){lost(error,'');}
 }
 // ---- Owner's side.
 function take(){
  if(closed||!id||frame?.controller==='user')return false;
  // Sent at once, not queued: the worker voids any running or pending Hafize step.
  agentAbort.abort();agentAbort=new AbortController();card.hidden=true;
  const t=performance.now();
  void client.shared.control(id,'take',life.signal).then(c=>{
   if(closed)return;show(c);root.dataset.takeMs=String(Math.round(performance.now()-t));
   say('Kontrol sende. Sayfaya tıkla, metin yaz veya tuş kullan. Hafize bu sırada hiçbir şey yapamaz.');
   void refresh();
  }).catch(error=>lost(error,'Kontrol devredilemedi.'));
  return true;
 }
 function give(){
  if(closed||!id||frame?.controller!=='user')return false;
  if(inputBusy||pendingText.length){say('Son girişin bitmesini bekle, sonra geri ver.');return false;}
  void client.shared.control(id,'return',life.signal).then(c=>{
   if(closed)return;show(c);view=undefined;say('Hafize sayfayı yeniden okuyor…');void hafizeResume();
  }).catch(error=>lost(error,'Kontrol geri verilemedi.'));
  return true;
 }
 async function refresh(){try{const f=await client.shared.frame(id,life.signal);if(!closed)show(f);}catch(error){lost(error,'');}}
 function user(action:RemoteAction){
  if(closed||frame?.controller!=='user')return;
  root.dataset.inputIdle='false';pendingText.push(action);if(!inputBusy)void drain();
 }
 async function drain(){
  inputBusy=true;
  try{
   while(pendingText.length&&!closed){
    const action=pendingText.shift()!;
    try{show(await client.shared.input(id,action,life.signal));}
    catch(error){
     const code=String((error as {code?:unknown})?.code||'');
     if(code==='BROWSER_TEXT_FIELD_REQUIRED'){say('Önce sayfada normal bir metin alanına tıkla.');pendingText.length=0;}
     else{pendingText.length=0;lost(error,'');}
    }
   }
  }finally{inputBusy=false;root.dataset.inputIdle='true';}
 }
 manual.addEventListener('submit',event=>{event.preventDefault();const t=text.value;if(!t)return;text.value='';user({kind:'text',text:t});});
 image.addEventListener('click',event=>{
  if(frame?.controller!=='user')return;
  const p=imagePoint(image.getBoundingClientRect(),event.clientX,event.clientY);
  if(p)user({kind:'click',...p});
 });
 stage.append(root);
 doc.addEventListener('visibilitychange',hide);win.addEventListener('pagehide',hide);
 say('Canlı sekme açılıyor…');
 void client.shared.open(life.signal).then(f=>{
  if(closed){void client.shared.close(f.id).catch(()=>{});return;}
  id=f.id;root.dataset.session=f.id;show(f);void hafizeStart();
 }).catch(error=>lost(error,'Canlı sekme açılamadı.'));
 return {take,give,stop};
}
