import {exportFileName,pageFactsWorkbook} from './page-facts-export.ts';
import {XLSX_MIME} from './xlsx-write.ts';
import {showHandoff,type HandoffAgent} from './browser-handoff.ts';
import type {BrowserPanelCommand} from './browser-panel-command.ts';
import { browserAddress, embeddedBrowserUrl, startBrowserHistory, visitBrowserHistory, stepBrowserHistory, MAX_BROWSER_TABS, type BrowserHistory } from './browser-panel-state.ts';
import { openVisibleBrowser } from './browser-open.ts';
import { browserChatContext } from './browser-chat-context.ts';
import { createRemoteViewport,remoteBrowserTarget,type RemoteRequest } from './remote-browser-viewport.ts';
import {createLocalBrowserClient,normalizeLocalPairingCode,type LiveTabClient,type LocalBrowserClient} from './local-browser-client.ts';
import {createCloudLiveClient,type CloudTransport} from './cloud-live-client.ts';
import {companionNote,companionState,fetchEngineVersions} from './engine-versions.ts';
import {chooseEngine,engineMessage,isMobileDevice,type EngineFacts,type EngineTask} from './engine-manager.ts';
type Tab = { id:number; history:BrowserHistory; frame:HTMLIFrameElement; status:string; timer?:number; revision:number; preview?:AbortController; image?:HTMLImageElement; remote?:ReturnType<typeof createRemoteViewport>; embeddedFallback?:string };
type Preview = { screenshotData?:string; loadEventObserved?:boolean };
type Options = { preview:(url:string,signal:AbortSignal)=>Promise<Preview>; ask:(url:string)=>void; remote?:RemoteRequest; document?:Document; decide?:HandoffAgent['decide']; report?:(message:string)=>void; cloud?:CloudTransport };
const INITIAL_STATUS='Yükleniyor…';
export function createBrowserPanel(options:Options) {
  const doc=options.document??document;
  const tabs:Tab[]=[];
  let active=0, nextId=0, panel:HTMLElement|null=null, lastFocus:HTMLElement|null=null;
  let comparing=false, compareButton:HTMLButtonElement;
  let interactionRevision=0;
  let releaseLayout:()=>void=()=>{};
  let dockSide:'left'|'right'='right';
  // Store a ratio, so the preferred width adapts to a resized window.
  let dockRatio:number|null=null;
  let tabBar:HTMLElement, address:HTMLInputElement, stage:HTMLElement, status:HTMLElement;
  let localClient:LocalBrowserClient|undefined,pairAbort:AbortController|undefined;
  let exercise:ReturnType<typeof showHandoff>|undefined,exerciseButton:HTMLButtonElement;
  let localVersion:EngineFacts['local']['version']='unknown';
  // The owner's live tab on the cloud worker: only when the server says general web is on there (default off).
  const cloudClient=options.cloud?createCloudLiveClient(options.cloud):undefined;
  let cloudChecked=0;
  function checkCloud(){
    if(!cloudClient||Date.now()-cloudChecked<600_000)return;
    cloudChecked=Date.now();
    void cloudClient.probe(AbortSignal.timeout(8000)).then(on=>{if(!on)cloudChecked=Date.now()-540_000;});
  }
  checkCloud();
  /** The engine for a live-tab task: the paired general-web companion, else the cloud worker, else a fixture-only companion. */
  function liveClient():LiveTabClient|undefined{
    if(localClient?.canBrowseWeb())return localClient;
    if(cloudClient?.canBrowseWeb())return cloudClient;
    return localClient?.canExercise()?localClient:undefined;
  }
  /** What the panel knows right now: probe results of the paired companion, the cloud map worker and the device. */
  const engineFacts=():EngineFacts=>({local:{paired:Boolean(localClient),exercise:Boolean(localClient?.canExercise()),generalWeb:Boolean(localClient?.canBrowseWeb()),version:localVersion},cloud:{configured:Boolean(options.remote),generalWeb:Boolean(cloudClient?.canBrowseWeb())},device:{mobile:isMobileDevice(doc.defaultView?.navigator)}});
  const engineFor=(task:EngineTask)=>chooseEngine(task,engineFacts());
  function startExercise(goal?:string){
    const client:LiveTabClient|undefined=goal?liveClient():localClient?.canExercise()?localClient:undefined;
    if(!client)return goal?engineMessage(engineFor('live-web')):'Yerel motoru --handoff-test ile başlatıp bağla.';
    if(exercise||tabs.length)return 'Önce açık testi veya sekmeleri kapat.';
    if(goal&&(!options.decide||!options.report))return 'Bu ekranda Hafize’nin modeline bağlanılamıyor.';
    interactionRevision++;
    panel!.dataset.exercise='true';
    exercise=showHandoff(doc,stage,client,message=>{
      exercise=undefined;
      if(panel){delete panel.dataset.exercise;update();status.hidden=false;status.textContent=message;}
    },goal?{goal,decide:options.decide!,report:options.report!}:undefined);
    return goal?(client.canBrowseWeb()?(client.engine==='cloud'?'Canlı sekmeyi bulut tarayıcıda açıyorum; ücretsiz işçi uyuyorsa uyanması bir dakikayı bulabilir. Gerekli':'Canlı sekmeyi açıyorum; gerekli')+' herkese açık sitelere ben gideceğim ve adımları ben seçeceğim. Gönderim, satın alma veya giriş gerekirse sana soracağım; istediğin an kontrolü devralabilirsin.':'Canlı sekmeyi açıyorum; adımları ben seçeceğim, göndermeden önce onayını isteyeceğim. Panelden izleyebilir, istediğin an kontrolü devralabilirsin.'):'Yerel devir testi başlatılıyor. Durumu tarayıcı panelinden takip et.';
  }
  /** The owner's own browsing: with a paired general-web companion the address opens in the real local Chromium, not in an embedded frame that many sites refuse. */
  function browseLive(url:string):'live'|'busy'|'no'{
    const client:LiveTabClient|undefined=localClient?.canBrowseWeb()?localClient:cloudClient?.canBrowseWeb()?cloudClient:undefined;
    if(!client||remoteBrowserTarget(url))return 'no';
    if(exercise)return exercise.browsing()&&exercise.visit(url)?'live':'busy';
    for(const tab of tabs){clearTimer(tab);cancelPreview(tab);closeRemote(tab);tab.frame.remove();}
    tabs.length=0;active=0;comparing=false;
    interactionRevision++;
    panel!.dataset.exercise='true';
    exercise=showHandoff(doc,stage,client,message=>{
      exercise=undefined;
      if(panel){delete panel.dataset.exercise;update();status.hidden=false;status.textContent=message;}
    },undefined,{url});
    return 'live';
  }
  /** A live-tab task from the chat: opens the panel if needed; the model chooses the steps. */
  function agentTask(goal:string):string{
    if(!liveClient()){mount();checkCloud();return engineMessage(engineFor('live-web'))+' Bağladıktan sonra isteğini tekrar gönder.';}
    mount();
    if(exercise?.browsing()){
      if(!options.decide||!options.report)return 'Bu ekranda Hafize’nin modeline bağlanılamıyor.';
      const at=exercise.url();
      const task=(goal+(at?' (Şu an açık sayfa: '+at+')':'')).slice(0,600);
      if(!exercise.beginTask({goal:task,decide:options.decide,report:options.report}))return 'Canlı sekme henüz hazır değil. Son işlemin bitmesini bekle.';
      return 'Aynı canlı sekmede devam ediyorum; adımları ben seçeceğim.';
    }
    if(exercise){
      const r=exercise.follow(goal);
      if(r==='started')return 'Aynı canlı sekmede devam ediyorum; adımları panelden izleyebilirsin.';
      if(r==='user')return 'Kontrol şu an sende. Önce “devam et” yaz ya da panelde “Hafize’ye geri ver”e bas, sonra bu isteği tekrar gönder.';
      if(r==='busy')return 'Hafize canlı sekmede hâlâ bir adım üzerinde. Bitince ya da “durdur” dediğinde yeni isteğini alırım.';
    }
    return startExercise(goal);
  }
  /** True when the paired companion can open public sites in the live tab. */
  const liveWeb=()=>Boolean(localClient?.canBrowseWeb()||cloudClient?.canBrowseWeb());
  const liveActive=()=>Boolean(exercise)&&exercise!.state()!=='closed';
  /** Hafize asked a question in the live tab and waits for the owner's answer. */
  const liveAsking=()=>liveActive()&&exercise!.state()==='ask';
  function answerLive(text:string):string{
    if(!exercise)return 'Canlı sekme açık değil.';
    return agentTask((exercise.goal()+' · Yanıtım: '+text).slice(0,600));
  }
  let more:HTMLDetailsElement;
  let pairForm:HTMLFormElement,pairInput:HTMLInputElement,pairStatus:HTMLElement,localButton:HTMLButtonElement,cloudButton:HTMLButtonElement,pairSubmit:HTMLButtonElement;
  let back:HTMLButtonElement, forward:HTMLButtonElement, reload:HTMLButtonElement, external:HTMLButtonElement, snapshot:HTMLButtonElement, ask:HTMLButtonElement, add:HTMLButtonElement, closeTab:HTMLButtonElement, expand:HTMLButtonElement;
  const syncToggle=(opened:boolean)=>{const trigger=doc.querySelector<HTMLElement>('#browserPanelBtn');if(trigger){const label=opened?'Tarayıcıyı kapat':'Tarayıcıyı aç';trigger.setAttribute('aria-expanded',String(opened));trigger.setAttribute('aria-label',label);trigger.title=label;}};
  const current=()=>tabs.find(t=>t.id===active);
  const element=<K extends keyof HTMLElementTagNameMap>(tag:K, cls?:string)=>{const node=doc.createElement(tag);if(cls)node.className=cls;return node;};
  function button(label:string, action:()=>void, description=label) {
    const b=element('button');b.type='button';b.textContent=label;b.title=description;b.setAttribute('aria-label',description);b.addEventListener('click',action);return b;
  }
  function setStatus(tab:Tab,message:string){tab.status=message;if(current()===tab&&panel){status.textContent=message;status.hidden=!message;}}
  function cancelPreview(tab:Tab){tab.preview?.abort();tab.preview=undefined;tab.image?.remove();tab.image=undefined;}
  function closeRemote(tab:Tab){tab.remote?.dispose();tab.remote=undefined;}
  function clearTimer(tab:Tab){if(tab.timer!==undefined){window.clearTimeout(tab.timer);tab.timer=undefined;}}
  function navigate(tab:Tab, tryRemote=true) {
    clearTimer(tab);cancelPreview(tab);closeRemote(tab);
    tab.revision++;
    const revision=tab.revision;
    tab.frame.hidden=false;
    const url=browserAddress(tab.history);
    if(tryRemote)tab.embeddedFallback=undefined;
    const fallback=tab.embeddedFallback===url;
    const fallbackMessage='Kent Rehberi’nin bağımsız tarayıcısına ulaşılamadı. Gömülü görünüm deneniyor.';
    setStatus(tab,fallback?fallbackMessage:INITIAL_STATUS);
    const request=localClient?.request??options.remote;
    const engine=localClient?'local':'cloud';
    if(request&&remoteBrowserTarget(url)&&!fallback){
      for(const other of tabs)if(other!==tab)closeRemote(other);
      tab.frame.remove();tab.frame=element('iframe');tab.frame.hidden=true;
      const view=createRemoteViewport({doc,url,request,engine,
        status:message=>{if(tabs.includes(tab)&&tab.revision===revision)setStatus(tab,message);},
        onUnavailable:(code)=>{
          if(!tabs.includes(tab)||tab.revision!==revision)return;
          if(engine==='local')return; // never route local activity to a cloud service silently
          if(code==='BROWSER_MEMORY_PRESSURE'){pairForm.hidden=false;pairStatus.textContent='Bulut belleği yetersiz. Bu bilgisayardaki yerel motoru eşleştir veya Harici aç seçeneğini kullan.';return;}
          tab.embeddedFallback=url;
          navigate(tab,false);
          void requestPreview(tab,true);
        }
      });
      tab.remote=view;stage.append(view.root);update();view.start();return;
    }
    // Use a new frame for each explicit navigation, so delayed load events cannot
    // report the result of a previous URL. Opaque origin, no forms/popups/downloads.
    const old=tab.frame;
    const frame=element('iframe','hz-browser-frame');
    frame.setAttribute('sandbox','allow-scripts');
    frame.setAttribute('referrerpolicy','no-referrer');
    frame.setAttribute('allow',"camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'");
    frame.title='Harici internet sitesi — '+new URL(url).hostname;
    frame.hidden=current()!==tab;
    tab.frame=frame;
    frame.addEventListener('load',()=>{
      if(!tabs.includes(tab)||tab.revision!==revision||tab.preview||tab.image)return;
      clearTimer(tab);
      setStatus(tab,'Gömülü görünüm; sitenin gerçekten görüntülendiği doğrulanmadı.');
    });
    frame.addEventListener('error',()=>{if(tabs.includes(tab)&&tab.revision===revision&&!tab.preview&&!tab.image){clearTimer(tab);setStatus(tab,'Gömülü görüntü yüklenemedi. Sunucu önizlemesini veya harici tarayıcıyı kullan.');}});
    frame.src=url;
    old.remove();stage.append(frame);
    tab.timer=window.setTimeout(()=>{if(tabs.includes(tab)&&tab.revision===revision)setStatus(tab,'Site henüz görünmüyor olabilir. Bazı siteler gömülmeyi veya bu güvenli çerçeveyi engeller.');},12000);
    update();
  }
  function selectTab(item:Tab){
    interactionRevision++;
    const previous=current();if(previous&&previous!==item)closeRemote(previous);
    active=item.id;delete address.dataset.newTab;address.value=browserAddress(item.history);
    if((localClient||options.remote)&&remoteBrowserTarget(browserAddress(item.history))&&!item.remote&&!item.embeddedFallback)navigate(item);else update();
  }
  function update(){
    if(!panel)return;
    const tab=current(),url=tab?browserAddress(tab.history):'';
    tabBar.replaceChildren();
    for(const item of tabs){
      const selected=item===tab;
      const control=button(new URL(browserAddress(item.history)).hostname,()=>selectTab(item),'Sekme: '+new URL(browserAddress(item.history)).hostname);
      control.setAttribute('aria-pressed',String(selected));
      control.className='hz-browser-tab';
      tabBar.append(control);
      item.frame.hidden=!selected||Boolean(item.image)||Boolean(item.remote);
      item.remote?.setVisible(selected&&!item.image);
      if(item.image)item.image.hidden=!selected;
    }
    const canCompare=tabs.length>1&&tabs.every(t=>!t.remote&&!t.image&&!t.preview);
    compareButton.disabled=!canCompare;
    stage.dataset.compare=String(canCompare&&comparing);
    compareButton.setAttribute('aria-pressed',String(canCompare&&comparing));
    if(doc.activeElement!==address&&address.dataset.newTab!=='true')address.value=url;
    status.textContent=tab?tab.status:'Adres gir';status.hidden=!status.textContent;
    back.disabled=!tab||tab.history.index===0;
    forward.disabled=!tab||tab.history.index>=tab.history.entries.length-1;
    reload.disabled=external.disabled=ask.disabled=closeTab.disabled=!tab;
    snapshot.disabled=!tab||Boolean(tab.preview);
    add.disabled=tabs.length>=MAX_BROWSER_TABS;
  }
  function addTab(url:string) {
    if(exercise||tabs.length>=MAX_BROWSER_TABS)return false;
    const tab:Tab={id:++nextId,history:startBrowserHistory(url),frame:element('iframe'),status:INITIAL_STATUS,revision:0};
    const previous=current();if(previous)closeRemote(previous);tabs.push(tab);active=tab.id;navigate(tab);return true;
  }
  function go(raw:string, fresh=false):boolean{
    interactionRevision++;
    // “google.com” is accepted as https://google.com, as in an ordinary address bar.
    const typed=raw.trim();
    const url=embeddedBrowserUrl(/^[a-z][a-z0-9+.-]*:/i.test(typed)||!typed?typed:'https://'+typed,doc.location.origin);
    if(!url){status.textContent='Bu adres gömülü tarayıcı için uygun değil. Herkese açık bir HTTPS alan adı gir.';return false;}
    const live=browseLive(url);
    if(live==='live'){address.value=url;status.hidden=false;status.textContent='Yerel Chromium’da canlı sekmede açılıyor; kontrol sende.';return true;}
    if(live==='busy'){status.hidden=false;status.textContent='Hafize canlı sekmede çalışıyor. Kontrolü devralıp canlı sekmenin adres çubuğunu kullan.';return false;}
    const tab=current();
    if(fresh||!tab){if(!addTab(url)){status.textContent='En fazla üç açık sekme. Önce bir sekmeyi kapat.';return false;}}
    else{tab.history=visitBrowserHistory(tab.history,url);navigate(tab);}
    address.value=url;return true;
  }
  function step(direction:-1|1){interactionRevision++;const tab=current();if(!tab)return;const history=stepBrowserHistory(tab.history,direction);if(history!==tab.history){tab.history=history;navigate(tab);address.value=browserAddress(history);}}
  function removeTab(){interactionRevision++;const index=tabs.findIndex(t=>t.id===active);if(index<0)return;const [tab]=tabs.splice(index,1);if(!tab)return;clearTimer(tab);cancelPreview(tab);closeRemote(tab);tab.frame.remove();active=tabs[Math.max(0,index-1)]?.id??0;address.value=current()?browserAddress(current()!.history):'';const next=current();if(next&&(localClient||options.remote)&&remoteBrowserTarget(browserAddress(next.history))&&!next.remote&&!next.embeddedFallback)navigate(next);else update();if(!tabs.length){delete address.dataset.newTab;address.focus();}}
  function releasePairing(){exercise?.stop();pairAbort?.abort();pairAbort=undefined;for(const tab of tabs)closeRemote(tab);localClient?.dispose();localClient=undefined;localVersion='unknown';if(pairInput)pairInput.value='';}
  function close(){interactionRevision++;releaseLayout();releaseLayout=()=>{};for(const tab of tabs){clearTimer(tab);cancelPreview(tab);closeRemote(tab);tab.frame.remove();}releasePairing();tabs.length=0;active=0;comparing=false;panel?.remove();panel=null;syncToggle(false);lastFocus?.focus();lastFocus=null;}
  async function requestPreview(tab=current(),automatic=false){
    if(!tab||tab.preview)return;
    clearTimer(tab);
    cancelPreview(tab);closeRemote(tab);
    const revision=tab.revision;
    const abort=new AbortController();tab.preview=abort;
    setStatus(tab,automatic?'Etkileşimli bağlantı kurulamadı. Kent Rehberi’nin anlık görüntüsü hazırlanıyor.':'Sunucu anlık ekran görüntüsü hazırlıyor; bu işlem canlı tarayıcı kontrolü değildir.');update();
    try{
      const result=await options.preview(browserAddress(tab.history),abort.signal);
      if(abort.signal.aborted||!tabs.includes(tab)||tab.revision!==revision)return;
      if(typeof result.screenshotData!=='string'||result.screenshotData.length>5600000||!/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(result.screenshotData))throw Error('PREVIEW_IMAGE_MISSING');
      tab.image?.remove();const img=element('img','hz-browser-preview');
      img.alt='Sunucunun aldığı anlık sayfa görüntüsü';img.hidden=current()!==tab;
      img.addEventListener('error',()=>{if(tab.image===img){img.remove();tab.image=undefined;setStatus(tab,'Önizleme görüntüsü çözülemedi.');update();}});
      img.src='data:image/png;base64,'+result.screenshotData;
      tab.image=img;stage.append(img);
      setStatus(tab,'Anlık sunucu görüntüsü (etkileşimli değil). Görüntünün içeriği doğrulanmadı. Yenile ile gömülü sayfaya dön.');
    }catch(error){if(!abort.signal.aborted&&tabs.includes(tab)&&tab.revision===revision){const code=String((error as {code?:unknown})?.code||'');setStatus(tab,code==='BROWSER_PREVIEW_BUSY'?'Önizleme sunucusu meşgul. Daha sonra elle yeniden dene.':code==='BROWSER_PREVIEW_HOST_NOT_ALLOWED'?'Bu site sunucu önizlemesi için izinli değil. Gömülü görünümü veya harici tarayıcıyı kullan.':'Sunucu önizlemesi alınamadı. Site erişimini veya harici tarayıcıyı kontrol et.');}}
    finally{if(tab.preview===abort)tab.preview=undefined;update();}
  }
  function syncEngine(){exerciseButton.hidden=!localClient?.canExercise();localButton.textContent=localClient?'Yerel ✓':'Yerel motoru bağla';localButton.title=localClient?'Yerel motor bağlı — eşleştirmeyi değiştir':'Yerel motoru bağla';cloudButton.disabled=!localClient;}
  async function pair(){
    const code=normalizeLocalPairingCode(pairInput.value);pairInput.value='';
    if(!code){pairStatus.textContent='Yardımcı uygulamanın gösterdiği 64 karakterlik eşleştirme kodunu gir.';return;}
    pairAbort?.abort();const abort=new AbortController();pairAbort=abort;pairSubmit.disabled=true;pairStatus.textContent='Bu bilgisayardaki motor doğrulanıyor…';
    let candidate:LocalBrowserClient|undefined;
    try{candidate=createLocalBrowserClient(code);await candidate.probe(abort.signal);if(abort.signal.aborted||!panel||pairAbort!==abort){candidate.dispose();return;}for(const tab of tabs)closeRemote(tab);localClient?.dispose();localClient=candidate;localVersion='unknown';pairStatus.textContent='Yerel motor bağlandı. Kod yalnızca bu panelin belleğinde tutulur.';const paired=candidate;void fetchEngineVersions(fetch,abort.signal).then(expected=>{const state=companionState(paired.source(),expected);if(localClient===paired)localVersion=state;const note=companionNote(state);if(note&&localClient===paired&&panel)pairStatus.textContent='Yerel motor bağlandı. '+note;});pairForm.hidden=true;syncEngine();const tab=current();if(tab&&remoteBrowserTarget(browserAddress(tab.history)))navigate(tab);}
    catch{candidate?.dispose();if(!abort.signal.aborted&&panel&&pairAbort===abort)pairStatus.textContent='Bağlantı kurulamadı. Yardımcı uygulamayı çalıştır, yeni kodu gir ve tarayıcının yerel ağ iznini kontrol et.';}
    finally{if(pairAbort===abort){pairAbort=undefined;pairSubmit.disabled=false;}}
  }
  function mount(){
    checkCloud();
    if(panel)return;
    lastFocus=doc.activeElement instanceof HTMLElement?doc.activeElement:null;
    panel=element('section','hz-browser-panel');panel.id='hafizeBrowserPanel';panel.setAttribute('role','region');panel.setAttribute('aria-label','Hafize yerleşik tarayıcı');
    const heading=element('header','hz-browser-heading');const title=element('strong');title.textContent='Hafize · Tarayıcı';heading.append(title);
    const resizeHandle=element('div','hz-browser-resize-handle');resizeHandle.tabIndex=0;resizeHandle.setAttribute('role','separator');resizeHandle.setAttribute('aria-orientation','vertical');resizeHandle.setAttribute('aria-label','Tarayıcı genişliği');resizeHandle.setAttribute('aria-controls','hafizeBrowserPanel');resizeHandle.title='Genişliği ayarlamak için sürükle; çift tıkla sıfırla';
    const moveSide=button('⇄',()=>setDockSide(dockSide==='right'?'left':'right'),'Tarayıcıyı diğer kenara taşı');moveSide.className='hz-browser-move-side';
    function setDockSide(side:'left'|'right'){dockSide=side;if(panel){panel.dataset.side=side;doc.documentElement.dataset.hzBrowserSide=side;moveSide.title=side==='right'?'Tarayıcıyı sola taşı':'Tarayıcıyı sağa taşı';moveSide.setAttribute('aria-label',moveSide.title);syncChatSpace();}}
    expand=button('Büyüt',()=>{const full=panel!.classList.toggle('hz-browser-expanded');expand.textContent=full?'Küçült':'Büyüt';expand.setAttribute('aria-pressed',String(full));doc.documentElement.setAttribute('data-hz-browser-dock',full?'expanded':'open');moveSide.disabled=full;resizeHandle.tabIndex=full?-1:0;syncWidth();});
    heading.append(moveSide,expand,button('Kapat',close,'Tarayıcıyı kapat'));
    title.className='hz-browser-drag-handle';title.title='Sağa veya sola sürükle';
    let drag:{id:number;start:number;left:number;min:number;max:number}|null=null;
    const clearDrag=()=>{drag=null;if(panel){delete panel.dataset.dragging;panel.style.removeProperty('--hz-browser-drag-left');}};
    title.addEventListener('pointerdown',event=>{if(!panel||event.button!==0||drag||panel.classList.contains('hz-browser-expanded')||(doc.defaultView?.innerWidth??0)<1000)return;const rect=panel.getBoundingClientRect();const viewport=doc.defaultView!.innerWidth;drag={id:event.pointerId,start:event.clientX,left:rect.left,min:10,max:Math.max(10,viewport-rect.width-10)};panel.dataset.dragging='true';panel.style.setProperty('--hz-browser-drag-left',rect.left+'px');try{title.setPointerCapture(event.pointerId);}catch{}event.preventDefault();});
    title.addEventListener('pointermove',event=>{if(!drag||drag.id!==event.pointerId||!panel)return;const left=Math.max(drag.min,Math.min(drag.max,drag.left+event.clientX-drag.start));panel.style.setProperty('--hz-browser-drag-left',left+'px');});
    title.addEventListener('pointerup',event=>{if(!drag||drag.id!==event.pointerId)return;const left=Math.max(drag.min,Math.min(drag.max,drag.left+event.clientX-drag.start));const side=left<(drag.min+drag.max)/2?'left':'right';clearDrag();setDockSide(side);});
    title.addEventListener('pointercancel',clearDrag);title.addEventListener('lostpointercapture',clearDrag);
    const tabsRow=element('div','hz-browser-tabs-row');tabBar=element('div','hz-browser-tabs');tabBar.setAttribute('aria-label','Açık sekmeler');
    add=button('+',()=>{address.value='';address.focus();address.dataset.newTab='true';status.textContent='Yeni sekme için adres gir ve Aç düğmesine bas.';},'Yeni sekme');
    closeTab=button('×',removeTab,'Etkin sekmeyi kapat');compareButton=button('Yan yana',()=>{interactionRevision++;comparing=!comparing;update();},'Sekmeleri yan yana göster');compareButton.className='hz-browser-compare';tabsRow.append(tabBar,compareButton,add,closeTab);
    const form=element('form','hz-browser-toolbar');form.noValidate=true;
    back=button('‹',()=>step(-1),'Önceki girilen adres');forward=button('›',()=>step(1),'Sonraki girilen adres');reload=button('↻',()=>{const t=current();if(t)navigate(t);},'Girilen adresi yeniden yükle');
    address=element('input');address.type='url';address.placeholder='https://…';address.autocomplete='off';address.spellcheck=false;address.setAttribute('aria-label','İnternet adresi');
    const submit=element('button');submit.type='submit';submit.textContent='Aç';
    form.append(back,forward,reload,address,submit);
    form.addEventListener('submit',e=>{e.preventDefault();const fresh=address.dataset.newTab==='true';if(go(address.value,fresh))delete address.dataset.newTab;});
    const actions=element('div','hz-browser-actions');
    more=element('details','hz-browser-more');const summary=element('summary');summary.textContent='⋯';summary.title='Diğer tarayıcı işlemleri';summary.setAttribute('aria-label','Diğer tarayıcı işlemleri');more.append(summary);
    const menu=element('div','hz-browser-menu');
    external=button('Tam tarayıcı (oturum aç)',()=>{const t=current();if(!t)return;const result=openVisibleBrowser(browserAddress(t.history));if(result!=='requested')setStatus(t,'Yeni sekme açılamadı; adresi kopyalayıp tarayıcında aç.');},'Cihaz tarayıcısında aç');
    snapshot=button('Sunucu önizlemesi',()=>void requestPreview());
    ask=button('Hafize’ye sor',()=>{const t=current();if(t)options.ask(browserAddress(t.history));});
    localButton=button('Yerel motoru bağla',()=>{pairForm.hidden=!pairForm.hidden;if(!pairForm.hidden)pairInput.focus();});
    cloudButton=button('Bulut motoruna geç',()=>{releasePairing();syncEngine();pairForm.hidden=true;const tab=current();if(tab&&remoteBrowserTarget(browserAddress(tab.history)))navigate(tab);});
    exerciseButton=button('Devir testini başlat',()=>{status.hidden=false;status.textContent=startExercise();});
    menu.append(exerciseButton,external,snapshot,ask,cloudButton);more.append(menu);menu.addEventListener('click',event=>{if((event.target as HTMLElement).closest('button'))more.open=false;});actions.append(localButton,more);
    pairForm=element('form','hz-browser-pairing');pairForm.hidden=true;
    const help=element('p','hz-browser-note');help.textContent='Terminaldeki kodu yalnızca buraya gir. Sohbette paylaşma.';
    const guide=element('a');guide.href='https://github.com/umitalgan061-sudo/hafize/blob/main/docs/LOCAL_BROWSER_COMPANION.md';guide.textContent='Kurulum talimatı';guide.target='_blank';guide.rel='noopener noreferrer';
    const controls=element('div','hz-browser-pair-controls');
    pairInput=element('input');pairInput.type='password';pairInput.autocomplete='off';pairInput.spellcheck=false;pairInput.maxLength=64;pairInput.placeholder='64 karakterlik eşleştirme kodu';pairInput.setAttribute('aria-label','Yerel tarayıcı eşleştirme kodu');
    pairSubmit=element('button');pairSubmit.type='submit';pairSubmit.textContent='Bağlan';
    pairStatus=element('p','hz-browser-note');pairStatus.setAttribute('role','status');
    controls.append(pairInput,pairSubmit);pairForm.append(help,guide,controls,pairStatus);pairForm.addEventListener('submit',event=>{event.preventDefault();void pair();});syncEngine();
    status=element('p','hz-browser-status');status.setAttribute('role','status');
    stage=element('div','hz-browser-stage');
    panel.append(resizeHandle,heading,tabsRow,form,actions,pairForm,status,stage);doc.body.append(panel);syncToggle(true);
    const root=doc.documentElement,win=doc.defaultView;
    const topbar=doc.querySelector<HTMLElement>('.main > .topbar');
    const widthBounds=()=>{const viewport=win?.innerWidth??0;return {viewport,min:340,max:Math.max(340,Math.min(Math.floor(viewport*0.75),viewport-320))};};
    // Use actual viewport geometry rather than assuming the fixed composer is
    // centred in the chat grid. The body, PWA, sidebar and CSS cascade may differ.
    function syncChatSpace(){
      if(!panel)return;
      const main=doc.querySelector<HTMLElement>('.main'), viewport=win?.innerWidth??0;
      const props=['--hz-chat-left','--hz-chat-width','--hz-chat-offset'];
      if(!main||viewport<1000||panel.classList.contains('hz-browser-expanded')){
        for(const prop of props)root.style.removeProperty(prop);return;
      }
      const rect=main.getBoundingClientRect(),style=win!.getComputedStyle(main);
      const left=Math.max(0,rect.left+parseFloat(style.paddingLeft||'0'));
      const right=Math.min(viewport,rect.right-parseFloat(style.paddingRight||'0'));
      const dock=panel.getBoundingClientRect();
      const start=dockSide==='left'?Math.max(left,dock.right+12):left;
      const end=dockSide==='right'?Math.min(right,dock.left-12):right;
      const width=Math.max(0,end-start);
      root.style.setProperty('--hz-chat-left',start+'px');
      root.style.setProperty('--hz-chat-width',width+'px');
      root.style.setProperty('--hz-chat-offset',Math.max(0,start-left)+'px');
    }
    function syncWidth(){
      if(!panel)return;
      const {viewport,min,max}=widthBounds();
      if(viewport<1000){root.style.removeProperty('--hz-browser-user-width');resizeHandle.tabIndex=-1;syncChatSpace();return;}
      resizeHandle.tabIndex=panel.classList.contains('hz-browser-expanded')?-1:0;
      const width=Math.round(Math.max(min,Math.min(max,dockRatio===null?Math.min(840,viewport*0.44):viewport*dockRatio)));
      if(dockRatio===null)root.style.removeProperty('--hz-browser-user-width');else root.style.setProperty('--hz-browser-user-width',width+'px');
      resizeHandle.setAttribute('aria-valuemin',String(min));resizeHandle.setAttribute('aria-valuemax',String(max));resizeHandle.setAttribute('aria-valuenow',String(width));resizeHandle.setAttribute('aria-valuetext',width+' piksel');syncChatSpace();
    }
    function setWidth(value:number){const {viewport,min,max}=widthBounds();if(viewport<1000||!Number.isFinite(value))return;dockRatio=Math.max(min,Math.min(max,value))/viewport;syncWidth();}
    let resizing:{id:number;start:number;width:number;side:'left'|'right'}|null=null;
    const finishResize=()=>{resizing=null;if(panel)delete panel.dataset.resizing;};
    resizeHandle.addEventListener('pointerdown',event=>{if(!panel||event.button!==0||resizing||drag||panel.classList.contains('hz-browser-expanded')||widthBounds().viewport<1000)return;resizing={id:event.pointerId,start:event.clientX,width:panel.getBoundingClientRect().width,side:dockSide};panel.dataset.resizing='true';try{resizeHandle.setPointerCapture(event.pointerId);}catch{}event.preventDefault();});
    resizeHandle.addEventListener('pointermove',event=>{if(resizing&&event.pointerId===resizing.id)setWidth(resizing.width+(event.clientX-resizing.start)*(resizing.side==='left'?1:-1));});
    resizeHandle.addEventListener('pointerup',event=>{if(!resizing||event.pointerId!==resizing.id)return;setWidth(resizing.width+(event.clientX-resizing.start)*(resizing.side==='left'?1:-1));finishResize();});
    resizeHandle.addEventListener('pointercancel',finishResize);resizeHandle.addEventListener('lostpointercapture',finishResize);
    resizeHandle.addEventListener('dblclick',()=>{dockRatio=null;syncWidth();});
    resizeHandle.addEventListener('keydown',event=>{if(!panel||panel.classList.contains('hz-browser-expanded')||widthBounds().viewport<1000)return;const {min,max}=widthBounds();const current=panel.getBoundingClientRect().width;const step=event.shiftKey?80:24;const delta=(dockSide==='left'?1:-1)*step;if(event.key==='ArrowRight')setWidth(current+delta);else if(event.key==='ArrowLeft')setWidth(current-delta);else if(event.key==='Home')setWidth(min);else if(event.key==='End')setWidth(max);else return;event.preventDefault();event.stopPropagation();});
    const position=()=>{if(!panel)return;const bottom=topbar?.getBoundingClientRect().bottom??0;const top=Math.max(10,Math.ceil(bottom)+8);panel.style.setProperty('--hz-browser-top',top+'px');syncWidth();};
    root.setAttribute('data-hz-browser-dock','open');setDockSide(dockSide);position();
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(position):null;if(topbar)observer?.observe(topbar);const main=doc.querySelector('.main');if(main)observer?.observe(main);
    win?.addEventListener('hafize:layout-changed',position);win?.addEventListener('hafize:workspace-changed',position);win?.addEventListener('resize',position);win?.addEventListener('scroll',position,{passive:true});win?.visualViewport?.addEventListener('resize',position);win?.visualViewport?.addEventListener('scroll',position);
    releaseLayout=()=>{observer?.disconnect();win?.removeEventListener('hafize:layout-changed',position);win?.removeEventListener('hafize:workspace-changed',position);for(const prop of ['--hz-chat-left','--hz-chat-width','--hz-chat-offset'])root.style.removeProperty(prop);win?.removeEventListener('resize',position);win?.removeEventListener('scroll',position);win?.visualViewport?.removeEventListener('resize',position);win?.visualViewport?.removeEventListener('scroll',position);root.removeAttribute('data-hz-browser-dock');root.removeAttribute('data-hz-browser-side');root.style.removeProperty('--hz-browser-user-width');finishResize();clearDrag();};
    panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}});
    update();
  }
  function isCbsAgriculturalPage(raw:string):boolean{
    try{const u=new URL(raw);return u.protocol==='https:'&&u.hostname==='cbs.ankara.bel.tr'&&!u.port&&!u.username&&!u.password&&(u.pathname==='/tarimsalcbs'||u.pathname.startsWith('/tarimsalcbs/'));}catch{return false;}
  }
  function open(url?:string){
    if(exercise&&!exercise.browsing())return false;
    mount();
    // Prefer the owner-only CBS browser for this one approved application so its DOM can reach the live-tab reader.
    if(url&&isCbsAgriculturalPage(url)&&(localClient?.canBrowseWeb()||cloudClient?.canBrowseWeb())){
      const live=browseLive(url);
      if(live==='live')return true;
      if(live==='busy')return false;
    }
    if(url){delete address.dataset.newTab;const result=go(url,false);if(!result)return false;}else address.focus();return true;
  }
  function openMany(raw:readonly string[],sideBySide=false){
    const urls=[...new Set(raw.map(u=>embeddedBrowserUrl(u,doc.location.origin)).filter((u):u is string=>Boolean(u)))].slice(0,MAX_BROWSER_TABS);
    if(exercise)return {opened:0,existing:0,skipped:urls.length};
    if(!urls.length)return {opened:0,existing:0,skipped:0};
    mount();delete address.dataset.newTab;
    let opened=0,existing=0,skipped=0;
    for(const url of urls){if(tabs.some(t=>browserAddress(t.history)===url)){existing++;continue;}if(addTab(url))opened++;else skipped++;}
    comparing=sideBySide;update();
    return {opened,existing,skipped};
  }
  function execute(command:BrowserPanelCommand):string{
    if(!panel)return 'Hafize tarayıcısı açık değil. Önce bir sayfa aç.';
    const tab=current();
    if(command.kind==='closePanel'){close();return 'Hafize tarayıcı panelini kapattım.';}
    if(command.kind==='exercise')return startExercise();
    if(command.kind==='exportExcel'){
      if(!exercise)return 'Canlı sekme açık değil. Excel’e aktarmak için önce sayfayı canlı sekmede aç ve Hafize’ye okut.';
      const facts=exercise.facts();
      if(!facts)return 'Hafize bu sayfayı henüz okumadı ya da sayfa o okumadan sonra değişti. “Canlı sekmede bu sayfadaki tabloyu oku” yaz, sonra yeniden iste.';
      const book=pageFactsWorkbook(facts);
      if(!book)return 'Hafize’nin bu sayfada okuduğu bir tablo ya da ürün listesi yok; Excel dosyası oluşturmadım.';
      const name=exportFileName(facts.title);
      const view=doc.defaultView;const url=view?.URL?.createObjectURL?.(new (view as typeof globalThis).Blob([book.bytes as Uint8Array<ArrayBuffer>],{type:XLSX_MIME}));
      if(!url)return 'Bu tarayıcı dosya indirmeyi desteklemiyor.';
      const link=doc.createElement('a');link.href=url;link.download=name;link.hidden=true;doc.body.append(link);link.click();link.remove();
      view?.setTimeout(()=>view.URL.revokeObjectURL(url),60_000);
      return `${name} dosyasını indirdim: ${book.sheets} sayfa, ${book.rows} satır. Hafize sayfanın görünen kısmını okur ve her tablodan en çok 8 satır alır; sayfadaki tüm satırlar olmayabilir.`;
    }
    if(command.kind==='take')return exercise?.take()?'Kontrol sende; Hafize bekliyor. Bitince “devam et” yazabilirsin.':'Devralınabilir canlı sekme yok.';
    if(command.kind==='give'){const agentMode=Boolean(exercise?.goal());return exercise?.give()?(agentMode?'Kontrol Hafize’de. Sayfayı yeniden okuyup senin değişikliklerinle kaldığım yerden devam ediyorum.':'Form yeniden okunuyor. Arama için panelde onay gerekiyor.'):(agentMode?'Kontrol zaten Hafize’de ya da son girişin daha bitmedi.':'Elle düzenlenen geçerli bir test formu gerekli.');}
    if(command.kind==='stopExercise'){exercise?.stop();return 'Yerel test denetimi kapalı.';}
    if(command.kind==='list')return tabs.length?tabs.map((item,i)=>`${i+1}. ${new URL(browserAddress(item.history)).hostname}${item===tab?' (etkin)':''}`).join('\n'):'Açık sekme yok.';
    if(command.kind==='switch'){const item=tabs[command.index];if(!item)return 'Bu numarada açık sekme yok.';selectTab(item);return `${command.index+1}. sekmeye geçtim.`;}
    if(command.kind==='compare'||command.kind==='single'){
      if(command.kind==='compare'&&(compareButton.disabled||(doc.defaultView?.innerWidth??0)<1000))return 'Yan yana görünüm için masaüstünde en az iki gömülü sekme gerekli.';
      interactionRevision++;comparing=command.kind==='compare';update();return comparing?'Sekmeleri yan yana görünümde açtım. Sitelerin görüntülendiği doğrulanmadı.':'Tek sekme görünümüne geçtim.';
    }
    if(!tab)return 'Etkin sekme yok.';
    if(command.kind==='closeTab'){removeTab();return 'Etkin sekmeyi kapattım.';}
    if(command.kind==='reload'){interactionRevision++;navigate(tab);return 'Etkin sekmeye yeniden yükleme isteği gönderdim.';}
    if(command.kind==='back'||command.kind==='forward'){
      const next=stepBrowserHistory(tab.history,command.kind==='back'?-1:1);
      if(next===tab.history)return 'Bu yönde kayıtlı adres yok.';
      step(command.kind==='back'?-1:1);return 'Kayıtlı adrese geçiş isteği gönderdim.';
    }
    return 'Tarayıcı komutu desteklenmiyor.';
  }
  return Object.freeze({open,openMany,close,execute,agentTask,engineFor,liveWeb,liveActive,liveBrowsing:()=>Boolean(exercise?.browsing()),liveAsking,answerLive,interactionRevision:()=>interactionRevision,toggle(){if(panel){close();return false;}return open();},isOpen:()=>Boolean(panel),activeContext(){const tab=panel?current():undefined;return tab?browserChatContext(browserAddress(tab.history),doc.location.origin,tab.image?'snapshot':tab.remote?'remote':'embedded'):null;}});
}
