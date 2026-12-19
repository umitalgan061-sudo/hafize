import {sharedWebUrl,type LiveTabClient,type SharedFrame,type SharedView,type SharedControl} from './local-browser-client.ts';
import type {PageFacts} from './page-facts-export.ts';
import {imagePoint,type RemoteAction} from './remote-browser-viewport.ts';
import {runAgent,userChanges,describe,formatOutcome,type AgentState,type StepRequest,type StepResponse,type AgentLogEntry} from './browser-agent-driver.ts';

// The shared tab, as the owner sees it. One real page in the local Chromium:
// Hafize acts on it through structured steps (read, type, submit with
// approval); the owner takes control and uses the same page with the mouse
// and keyboard. "Kontrolü devral" goes out at once and voids Hafize's queued
// step; on "Hafize’ye geri ver" Hafize reads the page again before acting.
// Without a goal, Hafize's steps are a fixed demonstration (clearly labeled).
// With a goal from the chat, the model picks every step (browser-agent-driver).
export type HandoffAgent={goal:string;decide:(request:StepRequest,signal:AbortSignal)=>Promise<StepResponse>;report:(message:string)=>void};
const STATES={reading:'Sayfayı okuyor…',deciding:'Sonraki adımı seçiyor…',acting:'İşlem yapıyor…',approval:'Onayını bekliyor…'} as const;
const KEYS:[string,string][]= [['Home','Başa'],['End','Sona'],['Backspace','Sil ←'],['Tab','Tab'],['ArrowUp','↑'],['ArrowDown','↓'],['Enter','Enter'],['Escape','Esc']];
const CITY=/^[a-zA-ZçğıöşüÇĞİÖŞÜ ]{1,40}$/;
/** What the owner typed in the address bar, as a public https address, or null. */
export function addressFromInput(raw:string):string|null{
 const t=raw.trim();if(!t||t.length>2048||/\s/.test(t))return null;
 const withScheme=/^[a-z][a-z0-9+.-]*:/i.test(t)?t:'https://'+t;
 return sharedWebUrl(withScheme)?new URL(withScheme).href:null;
}

/** The owner's own browsing in the live tab (address bar), with no model and no demonstration. */
export type HandoffBrowse={url:string};
export function showHandoff(doc:Document,stage:HTMLElement,client:LiveTabClient,ended:(message:string)=>void,agent?:HandoffAgent,browse?:HandoffBrowse){
 const win=doc.defaultView!;
 const web=(Boolean(agent)||Boolean(browse))&&client.canBrowseWeb();
 const root=doc.createElement('section');root.className='hz-handoff';
 const bar=doc.createElement('div');bar.className='hz-handoff-bar';
 const who=doc.createElement('strong');who.setAttribute('role','status');
 const where=client.engine==='cloud'?'Bulut Chromium':'Yerel Chromium';
 const engine=doc.createElement('span');engine.textContent=browse?where+' · canlı sekme · genel web · senin kontrolünde':agent?(web?where+' · canlı sekme · genel web · adımları Hafize’nin modeli seçiyor':where+' · canlı sekme · adımları Hafize’nin modeli seçiyor'):where+' · canlı sekme · sabit gösterim (model değil)';
 const status=doc.createElement('p');status.setAttribute('aria-live','polite');
 const image=doc.createElement('img');image.alt=web?'Canlı sekme':'Canlı sekme · şehir araması test sayfası';image.draggable=false;
 const manual=doc.createElement('form');manual.className='hz-handoff-manual';manual.hidden=true;
 const text=doc.createElement('input');text.setAttribute('aria-label','Canlı sayfaya yaz');text.maxLength=200;text.autocomplete='off';text.spellcheck=false;text.placeholder='Seçili alana yazılacak metin';
 const write=doc.createElement('button');write.type='submit';write.textContent='Yaz';
 const keys=doc.createElement('div');
 for(const [key,label] of KEYS){const b=doc.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-label','Tuş '+key);b.addEventListener('click',()=>user({kind:'key',key}));keys.append(b);}
 manual.append(text,write,keys);
 // Address line and, while the owner holds control, the address bar with back/forward/reload.
 const address=doc.createElement('p');address.className='hz-handoff-address';address.hidden=!web;
 const nav=doc.createElement('form');nav.className='hz-handoff-nav';nav.hidden=true;
 const urlInput=doc.createElement('input');urlInput.setAttribute('aria-label','Adres');urlInput.maxLength=2048;urlInput.autocomplete='off';urlInput.spellcheck=false;urlInput.placeholder='https://…';
 const go=doc.createElement('button');go.type='submit';go.textContent='Git';
 nav.append(button('←',()=>history('back'),'Geri'),button('→',()=>history('forward'),'İleri'),button('⟳',()=>history('reload'),'Yenile'),urlInput,go);
 // Tab strip of a general-web session: visible to both, usable while the owner holds control.
 const tabStrip=doc.createElement('div');tabStrip.className='hz-handoff-tabs';tabStrip.setAttribute('role','tablist');tabStrip.setAttribute('aria-label','Sekmeler');tabStrip.hidden=true;
 const card=doc.createElement('div');card.className='hz-handoff-card';card.hidden=true;
 const goal=doc.createElement('p');goal.className='hz-handoff-goal';goal.hidden=!agent;if(agent)goal.textContent='Görev: '+agent.goal;
 const log=doc.createElement('ol');log.className='hz-handoff-log';log.hidden=true;log.setAttribute('aria-label','Hafize’nin adımları');
 const controls=doc.createElement('div');controls.className='hz-handoff-controls';
 const takeButton=button('Kontrolü devral',()=>{take();});
 const giveButton=button('Hafize’ye geri ver',()=>{give();});
 // Full view: the same panel fills the window (no browser fullscreen API, so it works in the
 // Android web view too). The picture keeps its proportions, so clicks map to the same points.
 const fullButton=button('Tam ekran',()=>full(!root.classList.contains('hz-handoff-full')));fullButton.setAttribute('aria-pressed','false');
 function full(on:boolean){
  root.classList.toggle('hz-handoff-full',on);root.dataset.full=String(on);fullButton.textContent=on?'Küçült':'Tam ekran';fullButton.setAttribute('aria-pressed',String(on));
  if(on){doc.addEventListener('keydown',escape);win.addEventListener('resize',fit);}else{doc.removeEventListener('keydown',escape);win.removeEventListener('resize',fit);}
  fit();
 }
 // In the full view the picture takes the height left under the controls, so the whole page shows at once.
 function fit(){
  if(!root.classList.contains('hz-handoff-full')){image.style.maxHeight='';return;}
  const top=image.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop;
  image.style.maxHeight=Math.max(240,Math.floor(root.clientHeight-top-12))+'px';
 }
 function escape(event:KeyboardEvent){if(event.key==='Escape'&&!event.defaultPrevented)full(false);}
 // Inside the panel, Esc first leaves the full view instead of closing the panel and its session.
 root.addEventListener('keydown',event=>{if(event.key==='Escape'&&root.classList.contains('hz-handoff-full')){event.preventDefault();event.stopPropagation();full(false);}});
 controls.append(takeButton,giveButton,fullButton,button('Durdur',()=>stop()));
 bar.append(who,engine);
 root.append(bar,goal,controls,tabStrip,address,nav,status,card,log,image,manual);
 let id='',frame:SharedFrame|undefined,view:SharedView|undefined,closed=false,inputBusy=false;
 let agentAbort=new AbortController();
 const life=new AbortController();
 const pendingText:RemoteAction[]=[];
 function button(label:string,action:()=>void,aria?:string){const n=doc.createElement('button');n.type='button';n.textContent=label;if(aria)n.setAttribute('aria-label',aria);n.addEventListener('click',action);return n;}
 function say(message:string){status.textContent=message;}
 const POPUP_NOTE={opened:'Site yeni bir pencere açtı; onu yeni sekmede gösteriyorum.',limit:'Site yeni bir pencere açmak istedi; üç sekme açık olduğu için açılmadı.',refused:'Site izin verilmeyen ya da açılamayan bir pencere açmak istedi; açılmadı.'} as const;
 function show(f:SharedFrame|SharedControl){
  // Control replies carry no picture; keep the last picture but always take the new generation.
  if('image' in f){frame=f;image.src='data:image/jpeg;base64,'+f.image;if(web){address.textContent=f.url==='hafize:yeni-sekme'?'Boş sekme':f.url;root.dataset.url=f.url;}}
  if(web)drawTabs(f.controller==='user');
  fit();
  if('image' in f&&f.popup)say(POPUP_NOTE[f.popup]);
  else if(frame)frame={...frame,controller:f.controller,generation:f.generation,approval:f.approval};
  const mine=f.controller==='user';
  who.textContent=mine?'Kontrol sende':'Kontrol Hafize’de';
  root.dataset.controller=f.controller;
  manual.hidden=!mine;nav.hidden=!(mine&&web);takeButton.hidden=mine;giveButton.hidden=!mine||Boolean(browse);
  image.classList.toggle('hz-handoff-live',mine);
 }
 const host=(u:string)=>{if(u==='hafize:yeni-sekme')return 'Boş sekme';try{return new URL(u).hostname;}catch{return u;}};
 function drawTabs(mine:boolean){
  const tabs=frame?.tabs;
  tabStrip.hidden=!tabs||tabs.length<2&&!(mine&&client.maxTabs()>1);
  if(!tabs){root.dataset.tabs='0';return;}
  root.dataset.tabs=String(tabs.length);
  tabStrip.replaceChildren(...tabs.map((t,i)=>{
   const item=doc.createElement('span');item.className='hz-handoff-tab';
   const pick=button((t.title||host(t.url)).slice(0,40),()=>{void changeTab({action:'switch',index:i});});
   pick.setAttribute('role','tab');pick.setAttribute('aria-selected',String(t.active));pick.title=t.url==='hafize:yeni-sekme'?'Boş sekme':t.url;pick.disabled=!mine||t.active;
   item.append(pick);
   if(tabs.length>1){const x=button('×',()=>{void changeTab({action:'close',index:i});},'Sekmeyi kapat: '+(t.title||host(t.url)));x.disabled=!mine;item.append(x);}
   return item;
  }));
  if(mine&&tabs.length<client.maxTabs()){
   const plus=button('+',()=>{
    const url=addressFromInput(urlInput.value);
    if(!url){say('Yeni sekme için adres çubuğuna herkese açık bir https adresi yaz, sonra + düğmesine bas.');urlInput.focus();return;}
    void changeTab({action:'open',url});
   },'Adres çubuğundaki adresi yeni sekmede aç');
   tabStrip.append(plus);
  }
 }
 async function changeTab(change:{action:'open';url:string}|{action:'switch'|'close';index:number}){
  if(closed||!id||frame?.controller!=='user')return;
  say(change.action==='open'?'Yeni sekme açılıyor…':change.action==='close'?'Sekme kapatılıyor…':'Sekmeye geçiliyor…');
  try{show(await client.shared.tab(id,change,life.signal));say('Kontrol sende.');}
  catch(error){
   const c=String((error as {code?:unknown})?.code||'');
   if(/^BROWSER_(TAB_|NETWORK_|NAVIGATION_FAILED|TARGET_NOT_ALLOWED)/.test(c)){say(c==='BROWSER_TAB_LIMIT'?'En fazla üç sekme açık olabilir.':c==='BROWSER_TAB_LAST'?'Son sekme kapatılamaz; canlı sekmeyi kapatmak için Durdur’a bas.':c.startsWith('BROWSER_TAB_')?'Bu sekme artık yok.':'Sayfa açılamadı ('+c+').');void refresh();}
   else lost(error,'');
  }
 }
 function stop(message='Canlı sekme kapatıldı.'){
  if(closed)return;
  closed=true;agentAbort.abort();life.abort();
  doc.removeEventListener('keydown',escape);win.removeEventListener('resize',fit);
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
  if(client.engine==='cloud'&&code==='CLOUD_GENERAL_WEB_DISABLED'){stop(what+' Bulut tarayıcıda genel web kapatılmış.');return;}
  if(client.engine==='cloud'&&/^(?:BROWSER_(?:BUSY|OCCUPIED|STARTING|RECOVERING|MEMORY_PRESSURE))$/.test(code)){stop(what+' Ücretsiz bulut tarayıcı şu an meşgul veya uyanıyor ('+code+'); biraz sonra tekrar dene.');return;}
  stop(what+(client.engine==='cloud'?' Bulut tarayıcı bağlantısı veya oturum kesildi.':' Yerel bağlantı veya oturum kesildi.'));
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
 // ---- The model's side (a goal from the chat).
 let run:AgentState|undefined=agent?{goal:agent.goal,steps:0,history:[],...(web?{web:true}:{})}:undefined;
 let pendingApproval:{resolve:(v:SharedView|null)=>void;reject:(e:unknown)=>void}|undefined;
 function record(entry:AgentLogEntry){
  const item=doc.createElement('li');
  const what=entry.decision.kind==='done'||entry.decision.kind==='ask'||entry.decision.kind==='fail'?describe(entry.decision,view!):root.dataset.lastLabel||'';
  item.textContent=`${what} — ${entry.result} · model ${entry.modelMs} ms`;
  if(entry.decision.why)item.title=entry.decision.why;
  item.dataset.kind=entry.decision.kind;item.dataset.modelMs=String(entry.modelMs);item.dataset.roundMs=String(entry.roundMs);
  log.append(item);log.hidden=false;
 }
 function confirmSend(asked:SharedView,ref:string,signal:AbortSignal):Promise<SharedView|null>{
  const a=asked.approval!;
  card.replaceChildren();card.hidden=false;
  const fields=a.target.fields.filter(f=>f.value!==undefined).map(f=>f.name+': '+f.value).join(' · ');
  const q=doc.createElement('p');q.textContent=`Hafize “${a.target.name}” ile bir kez göndermek istiyor${fields?' — '+fields:''}. Onaylıyor musun?`;
  return new Promise((resolve,reject)=>{
   pendingApproval={resolve,reject};
   const gone=()=>{card.hidden=true;pendingApproval=undefined;reject(Object.assign(Error('aborted'),{name:'AbortError'}));};
   signal.addEventListener('abort',gone,{once:true});
   card.append(q,button('Gönderimi onayla',async()=>{
    signal.removeEventListener('abort',gone);card.hidden=true;pendingApproval=undefined;
    try{await client.shared.control(id,'approve',life.signal,a.id);resolve(await step({kind:'submit',ref,approval:a.id},signal));}catch(error){reject(error);}
   }),button('Reddet',async()=>{
    signal.removeEventListener('abort',gone);card.hidden=true;pendingApproval=undefined;
    try{show(await client.shared.control(id,'deny',life.signal,a.id));resolve(null);}catch(error){reject(error);}
   }));
  });
 }
 async function model(changes:ReturnType<typeof userChanges>){
  if(!agent||!run)return;
  const activeAgent=agent;
  const signal=agentAbort.signal;
  root.dataset.agentState='running';
  try{
   root.dataset.changes=String(changes.length);
   if(changes.length)say('Değişikliğini gördüm: '+changes.map(c=>c.name+' “'+c.to+'”').join(', ')+'. Planı buna göre güncelliyorum.');
   const result=await runAgent(run,{
    observe:()=>step({kind:'observe'},signal),
    act:action=>{root.dataset.lastLabel=describe({...action,why:''} as Parameters<typeof describe>[0],view!);return step(action,signal);},
    approve:(asked,ref)=>confirmSend(asked,ref,signal),
    decide:(request,s)=>activeAgent.decide(request,s),
    state:kind=>{root.dataset.agentState=kind;if(!changes.length||kind!=='reading')say(STATES[kind]);},
    log:record,signal
   },changes);
   root.dataset.agentState=result.outcome;
   const prefix=result.outcome==='done'?'Tamamlandı: ':result.outcome==='ask'?'Hafize soruyor: ':result.outcome==='fail'||result.outcome==='private'?'Durdu: ':'';
   say(prefix+result.message+(result.caution?' '+result.caution:''));
   activeAgent.report(formatOutcome(prefix,result));
  }catch(error){
   const c=String((error as {code?:unknown})?.code||'');
   // A taken control aborts the round (the model request too); the owner now holds the tab.
   if(signal.aborted||(error as {name?:string})?.name==='AbortError'||c==='BROWSER_CONTROL_CHANGED')return;
   if(c&&/^BROWSER_AGENT_|^RATE_LIMITED$|^TIMEOUT$|^NETWORK_ERROR$|MODEL_UNAVAILABLE/.test(c)){root.dataset.agentState='fail';const m='Durdu: Hafize’nin modeli bu adımı şu an veremedi ('+c+'). Sayfada başka işlem yapılmadı.';say(m);activeAgent.report(m);return;}
   root.dataset.agentState='fail';
   lost(error,'Hafize adımı tamamlayamadı.');
   activeAgent.report('Durdu: canlı sekmede adım tamamlanamadı.');
  }
 }
 async function hafizeStart(){
  if(agent){await model([]);return;}
  if(browse){await visit(browse.url,true);return;}
  const signal=agentAbort.signal;
  try{
   await step({kind:'observe'},signal);
   const field=ref('Şehir');if(!field)throw Error('BROWSER_TARGET_MISSING');
   await step({kind:'type',ref:field,text:'Ankara'},signal);
   say('Hafize “Ankara” yazdı ve göndermeden bekliyor. İstersen kontrolü devral.');
  }catch(error){lost(error,'Hafize sayfayı okuyamadı.');}
 }
 async function hafizeResume(before?:SharedView){
  if(agent){
   try{const now=await step({kind:'observe'},agentAbort.signal);await model(userChanges(before,now));}
   catch(error){lost(error,'Hafize sayfayı yeniden okuyamadı.');}
   return;
  }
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
 /** Owner browsing: take control (Hafize does nothing here), then open the address. */
 async function visit(url:string,first=false){
  if(closed||!id)return false;
  try{
   if(frame?.controller!=='user')show(await client.shared.control(id,'take',life.signal));
   say('Açılıyor…');
   show(await client.shared.navigate(id,url,life.signal));
   say(first?'Kontrol sende. Sayfaya tıkla, yaz veya canlı sekmenin adres çubuğunu kullan. Giriş, parola ve ödeme adımlarını sen yaparsın.':'Kontrol sende.');
   return true;
  }catch(error){
   const c=String((error as {code?:unknown})?.code||'');
   if(/^BROWSER_(NETWORK_|NAVIGATION_FAILED|TARGET_NOT_ALLOWED)/.test(c)){say('Sayfa açılamadı ('+c+'). Yalnız herkese açık https siteleri açılır.');void refresh();return false;}
   lost(error,'Canlı sekme açılamadı.');return false;
  }
 }
 function take(){
  if(closed||!id||frame?.controller==='user')return false;
  // Sent at once, not queued: the worker voids any running or pending Hafize step.
  agentAbort.abort();agentAbort=new AbortController();card.hidden=true;pendingApproval=undefined;
  const t=performance.now();
  void client.shared.control(id,'take',life.signal).then(c=>{
   if(closed)return;show(c);root.dataset.takeMs=String(Math.round(performance.now()-t));if(agent)root.dataset.agentState='paused';
   say('Kontrol sende. Sayfaya tıkla, metin yaz veya tuş kullan. Hafize bu sırada hiçbir şey yapamaz.');
   void refresh();
  }).catch(error=>lost(error,'Kontrol devredilemedi.'));
  return true;
 }
 function give(){
  if(closed||!id||frame?.controller!=='user')return false;
  if(inputBusy||pendingText.length){say('Son girişin bitmesini bekle, sonra geri ver.');return false;}
  void client.shared.control(id,'return',life.signal).then(c=>{
   if(closed)return;show(c);const before=run?.last;view=undefined;say('Hafize sayfayı yeniden okuyor…');void hafizeResume(before);
  }).catch(error=>lost(error,'Kontrol geri verilemedi.'));
  return true;
 }
 async function history(direction:'back'|'forward'|'reload'){
  if(closed||!id||frame?.controller!=='user')return;
  try{show(await client.shared.history(id,direction,life.signal));}
  catch(error){const c=String((error as {code?:unknown})?.code||'');if(/^BROWSER_(HISTORY_EMPTY|NETWORK_|NAVIGATION_FAILED|TARGET_NOT_ALLOWED)/.test(c)){say(c==='BROWSER_HISTORY_EMPTY'?'Gidilecek sayfa yok.':'Sayfa açılamadı ('+c+').');void refresh();}else lost(error,'');}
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
 nav.addEventListener('submit',event=>{
  event.preventDefault();
  if(closed||!id||frame?.controller!=='user')return;
  const url=addressFromInput(urlInput.value);
  if(!url){say('Yalnız herkese açık https adresleri açılır; yerel ve kurum içi adresler kapalı.');return;}
  say('Açılıyor…');
  void client.shared.navigate(id,url,life.signal).then(f=>{show(f);say('Kontrol sende.');}).catch(error=>{const c=String((error as {code?:unknown})?.code||'');if(/^BROWSER_(NETWORK_|NAVIGATION_FAILED|TARGET_NOT_ALLOWED)/.test(c)){say('Sayfa açılamadı ('+c+').');void refresh();}else lost(error,'');});
 });
 manual.addEventListener('submit',event=>{event.preventDefault();const t=text.value;if(!t)return;text.value='';user({kind:'text',text:t});});
 image.addEventListener('click',event=>{
  if(frame?.controller!=='user')return;
  const p=imagePoint(image.getBoundingClientRect(),event.clientX,event.clientY);
  if(p)user({kind:'click',...p});
 });
 stage.append(root);
 doc.addEventListener('visibilitychange',hide);win.addEventListener('pagehide',hide);
 say('Canlı sekme açılıyor…');
 void client.shared.open(life.signal,web).then(f=>{
  if(closed){void client.shared.close(f.id).catch(()=>{});return;}
  id=f.id;root.dataset.session=f.id;show(f);void hafizeStart();
 }).catch(error=>lost(error,'Canlı sekme açılamadı.'));
 // A new goal in the same live tab, from the chat: same session, same page.
 function beginTask(next:HandoffAgent):boolean{
  if(closed||!browse||!id||frame?.controller!=='user'||inputBusy||pendingText.length)return false;
  agent=next;browse=undefined;run={goal:next.goal,steps:0,history:[],web:true};
  goal.hidden=false;goal.textContent='Görev: '+next.goal;
  engine.textContent=where+' · canlı sekme · genel web · adımları Hafize’nin modeli seçiyor';
  root.dataset.agentState='running';
  return give();
 }
 function follow(next:string):'started'|'user'|'busy'|'closed'{
  if(closed||!id||!agent||!run)return 'closed';
  if(frame?.controller==='user')return 'user';
  if(['running','reading','deciding','acting','approval'].includes(root.dataset.agentState||'')||!frame)return 'busy';
  run.goal=next.slice(0,600);run.steps=0;run.history=run.history.slice(-6);
  goal.textContent='Görev: '+run.goal;log.replaceChildren();log.hidden=true;
  agentAbort.abort();agentAbort=new AbortController();
  void model([]);
  return 'started';
 }
 // The tables and product data of the page as Hafize last read it, only while that reading is of the page now shown.
 const facts=():PageFacts|null=>{if(closed||!view||view.sensitive||!frame||view.url!==frame.url)return null;return {url:view.url,title:view.title,tables:view.tables??[],offers:view.offers??[]};};
 return {take,give,stop,follow,beginTask,facts,goal:()=>run?.goal??'',state:()=>closed?'closed':root.dataset.agentState||'starting',browsing:()=>Boolean(browse)&&!closed,url:()=>root.dataset.url&&root.dataset.url!=='hafize:yeni-sekme'?root.dataset.url:'',visit:(url:string)=>{if(!browse||closed)return false;void visit(url);return true;}};
}
