// "Uygulamayı yükle" and "Yerel sunucular" on the Settings page, plus the entry points the installed
// app gets from its manifest: shortcuts (?action=new, ?action=voice) and the share sheet (?text=).
import qrcode from 'qrcode-generator';
import {captureVideoFrames} from './video-frame-capture.ts';
import {BLUEPRINT_CATALOG,BLUEPRINT_META,BLUEPRINT_MODE_LABELS} from '../../lib/nvidia-blueprint-catalog.ts';
import {checkMarkdown,searchPassages,evaluateCases} from './blueprint-workbench.ts';
import {PUBLIC_MODEL_CATALOG,PUBLIC_CATALOG_METADATA} from '../../lib/nvidia-public-inventory.ts';
import {labStatusLabel,labErrorLabel,labCapabilityLabel,labLatency,labTime,labActionAllowed,releaseVerification} from './model-lab-display.ts';
import {modelArenaLeaderboard} from '../../lib/model-arena.ts';

export interface LocalServer { readonly id: string; readonly name: string; readonly url: string; readonly status: string; readonly kind: string; readonly path: string; readonly command: string }
type InstallPrompt = Event & { prompt: () => Promise<unknown>; userChoice?: Promise<{ outcome: string }> };

const SERVER_POLL_MS = 20_000;

export type DeviceKind = 'installed' | 'ios' | 'android' | 'desktop';

export function deviceKind({ standalone, userAgent, maxTouchPoints = 0 }: { readonly standalone: boolean; readonly userAgent: string; readonly maxTouchPoints?: number }): DeviceKind {
  if (standalone) return 'installed';
  // iPadOS reports a Mac user agent, but a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return 'desktop';
}

/** Text carried in by the share sheet, or null when the app was opened normally. */
export function sharedText(search: string): string | null {
  const params = new URLSearchParams(search);
  const text = [params.get('title'), params.get('text'), params.get('url')].map((part) => part?.trim()).filter(Boolean).join('\n');
  return text ? text.slice(0, 20_000) : null;
}

export function qrSvg(text: string): string {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  return code.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
}

function start(documentRef: Document, root: typeof globalThis): void {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const node = documentRef.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const api = (path: string, init?: RequestInit) => ((root as typeof globalThis & { HafizeAuth?: { fetch: typeof fetch } }).HafizeAuth?.fetch ?? root.fetch.bind(root))(path, init);

  let installPrompt: InstallPrompt | null = null;
  let renderDevice: () => void = () => {};
  root.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); installPrompt = event as InstallPrompt; renderDevice(); });
  root.addEventListener('appinstalled', () => { installPrompt = null; renderDevice(); });

  const installPanel = () => {
    const panel = el('section', 'settings-panel app-install');
    panel.append(el('h2', '', 'Uygulamayı yükle'), el('p', '', 'Hafize kendi penceresinde, tarayıcı çubuğu olmadan açılır.'));
    const device = el('div', 'app-install-device');
    const phone = el('div', 'app-install-phone');
    panel.append(device, phone);

    renderDevice = () => {
      const standalone = root.matchMedia?.('(display-mode: standalone)').matches || (root.navigator as Navigator & { standalone?: boolean }).standalone === true;
      const kind = deviceKind({ standalone, userAgent: root.navigator.userAgent, maxTouchPoints: root.navigator.maxTouchPoints });
      device.replaceChildren();
      if (kind === 'installed') { device.append(el('p', 'app-install-state', 'Hafize bu cihazda uygulama olarak açık.')); return; }
      if (!root.isSecureContext) { device.append(el('p', 'app-install-state', 'Bu adres güvenli değil, tarayıcı yüklemeye izin vermez. Aşağıdaki HTTPS adresini kullan.')); return; }
      if (installPrompt) {
        const install = el('button', 'app-install-primary', 'Bu cihaza yükle');
        install.type = 'button';
        install.addEventListener('click', () => {
          const prompt = installPrompt;
          installPrompt = null;
          void prompt?.prompt().catch(() => {}).finally(renderDevice);
        });
        device.append(install);
        return;
      }
      device.append(el('p', 'app-install-state', kind === 'ios'
        ? 'iPhone ve iPad’de Safari’nin Paylaş menüsünden “Ana Ekrana Ekle”yi seç.'
        : kind === 'android'
          ? 'Chrome menüsünden “Uygulamayı yükle”yi seç.'
          : 'Adres çubuğundaki yükleme simgesini ya da tarayıcı menüsündeki “Uygulama olarak yükle”yi kullan.'));
    };

    void api('/api/install-info').then((response) => (response.ok ? response.json() : null)).then((info) => {
      phone.replaceChildren(el('h3', '', 'Telefona yükle'));
      const urls: string[] = Array.isArray(info?.https?.urls) ? info.https.urls : [];
      if (!urls.length) {
        phone.append(el('p', 'app-install-state', 'Telefon erişimi kapalı. Açmak için .env dosyasına HAFIZE_HTTPS_PORT=4443 ekleyip sunucuyu yeniden başlat.'));
        return;
      }
      for (const url of urls) {
        const row = el('div', 'app-install-qr');
        const code = el('div', 'app-install-code');
        code.setAttribute('role', 'img');
        code.setAttribute('aria-label', `${url} adresinin karekodu`);
        code.innerHTML = qrSvg(url); // Generated locally from a URL the server reported; no user markup.
        const text = el('div', 'app-install-qr-text');
        text.append(el('strong', '', url));
        const steps = el('ol');
        steps.append(
          el('li', '', 'Telefon bu bilgisayarla aynı ağda olsun, karekodu okut. İlk açılışta çıkan güvenlik uyarısında “Gelişmiş > Devam et”i seç.'),
          (() => { const li = el('li'); li.append('Sertifikayı indirip kur: '); const link = el('a', '', 'hafize-ca.crt'); link.href = `${new URL(url).origin}/hafize-ca.crt`; li.append(link, '. Android: Ayarlar > Güvenlik > Sertifika yükle > CA. iPhone: Ayarlar > İndirilen Profil, ardından Genel > Hakkında > Sertifika Güven Ayarları.'); return li; })(),
          el('li', '', 'Sayfayı yenile, erişim anahtarınla giriş yap ve tarayıcı menüsünden “Uygulamayı yükle / Ana Ekrana Ekle”yi seç.')
        );
        text.append(steps);
        row.append(code, text);
        phone.append(row);
      }
      phone.append(el('p', 'task-note', 'Sertifika yalnızca yerel ağ adresleri için geçerlidir, başka siteleri etkilemez. Bilgisayar açık ve Hafize çalışır durumda olmalı. Bağlanamazsan Windows Güvenlik Duvarı’nda 4443 portuna izin ver.'));
    }).catch(() => {});

    renderDevice();
    return panel;
  };

  const serversPanel = () => {
    const panel = el('section', 'settings-panel local-servers');
    panel.append(el('h2', '', 'Yerel sunucular'), el('p', '', 'Hafize’nin bu bilgisayarda başlattığı siteler ve uygulamalar. Sayı sınırı yok; sohbette “bu klasörü localhost’ta aç” demen yeterli.'));
    const list = el('ul', 'settings-memory-list local-server-list');
    panel.append(list);
    const refresh = async () => {
      let servers: LocalServer[] = [];
      try {
        const response = await api('/api/localhost');
        if (!response.ok) return;
        const data = await response.json();
        servers = Array.isArray(data?.servers) ? data.servers : [];
      } catch { return; }
      list.replaceChildren();
      if (!servers.length) { list.append(el('li', 'settings-memory-empty', 'Şu an çalışan yerel sunucu yok.')); return; }
      for (const server of servers) {
        const running = server.status === 'running';
        const item = el('li', running ? 'local-server' : 'local-server is-stopped');
        const head = el('div', 'local-server-head');
        head.append(el('strong', '', server.name));
        if (running && server.url) {
          const link = el('a', '', server.url);
          link.href = server.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          head.append(link);
        } else head.append(el('small', '', server.status === 'starting' ? 'Başlıyor…' : 'Durdu'));
        const action = el('button', '', running || server.status === 'starting' ? 'Durdur' : 'Kaldır');
        action.type = 'button';
        action.setAttribute('aria-label', `${server.name}: ${action.textContent}`);
        action.addEventListener('click', () => { void api(`/api/localhost/${encodeURIComponent(server.id)}/stop`, { method: 'POST' }).finally(refresh); });
        item.append(head, action);
        list.append(item);
      }
    };
    void refresh();
    setInterval(() => { if (!document.hidden && panel.isConnected && panel.offsetParent !== null) void refresh(); }, SERVER_POLL_MS);
    return panel;
  };

  const modelPanel = () => {
    const panel = el('section', 'settings-panel model-status');
    panel.append(el('h2', '', 'Yapay zekâ ve bağlantı'), el('p', '', 'Hafize göreve uygun ölçülmüş modelleri önceliklendirir. Model yanıt veremez veya kullanım sınırına ulaşırsa yedek zincire geçer.'));
    const line = el('p', 'app-install-state');
    const list = el('ol', 'model-status-list');
    panel.append(line, list);
    const reasons: Readonly<Record<string, string>> = { quota: 'paket doldu', rate: 'sınıra takıldı', missing: 'erişilemiyor', failing: 'hata veriyor', slow: 'yavaş kaldı' };
    const refresh = async () => {
      try {
        const response = await api('/api/models/status');
        if (!response.ok) return;
        const data = await response.json();
        line.textContent = data.internet ? 'İnternet bağlantısı var: arama, haber, hava durumu ve sayfa okuma açık.' : 'Bu bilgisayar şu an internete ulaşamıyor; web araçları bağlantı gelince yeniden çalışır.';
        list.replaceChildren(...[...(data.chain ?? []), ...(data.extraCandidates ?? [])].map((item: { model: string; ready: boolean; lastFailure: string | null; retryInSeconds: number }) => {
          const row = el('li', [item.model === data.current ? 'is-current' : '', item.ready ? '' : 'is-resting'].filter(Boolean).join(' '));
          const note = item.ready ? (item.model === data.current ? 'kullanılıyor' : '') : `${reasons[item.lastFailure ?? ''] ?? 'dinleniyor'}, ${Math.max(1, Math.ceil(item.retryInSeconds / 60))} dk sonra yeniden denenecek`;
          row.append(el('span', 'model-status-dot'), el('span', 'model-status-name', item.model), el('small', '', note));
          return row;
        }));
      } catch { /* the panel simply keeps its last state */ }
    };
    void refresh();
    setInterval(() => { if (!document.hidden && panel.isConnected && panel.offsetParent !== null) void refresh(); }, SERVER_POLL_MS);
    return panel;
  };

  const modelLabPanel = (host:Element) => {
    const panel=el('section','settings-panel model-lab-panel');
    panel.append(el('h2','','NVIDIA Model Laboratuvarı'),el('p','','Katalog, sentetik testler ve görev bazlı sıralama. Katalogdaki modellerin fiyatı ve erişimi doğrulanmış değildir. Testler ortak istek bütçesini kullanır.'));
    const notice=el('p','app-install-state','Sunucu durumu ayarlar açıldığında yüklenir.');
    notice.setAttribute('role','status');
    const filter=el('input');
    filter.type='search'; filter.placeholder='Model veya yetenek ara'; filter.setAttribute('aria-label','Model veya yetenek ara');
    const select=el('select');select.setAttribute('aria-label','Test edilecek model');
    const actions=el('div','settings-actions');
    const metrics=el('div','lab-metrics');const results=el('div','lab-result-list');const resultTitle=el('h3','','Son gerçek API testleri');
    const historical=el('details','lab-release-history');historical.append(el('summary','','24 Kasım 2026 — doğrulanmış yayın testleri'),el('p','','Render çalışma kayıtlarından alınan geçmiş sonuçlar. Güncel sunucu durumunu veya tüm yetenekleri garanti etmez.'));
    const historyRows=el('div','lab-result-list');for(const row of releaseVerification.rows){const item=el('div','lab-result-card');item.append(el('strong','',row.name),el('span','lab-result-state',labStatusLabel(row.status)+' · '+labLatency(row.latencyMs)),el('p','',row.detail));item.dataset.state=row.status;historyRows.append(item);}historical.append(historyRows);historical.open=true;
    const leaders=el('ul','settings-memory-list');
    const arenaDetails=el('details','lab-release-history');arenaDetails.append(el('summary','','Model Arena — görev bazlı ELO karşılaştırması'),el('p','','Yalnız aynı sentetik testlerde ölçülmüş başarılı model sonuçları karşılaştırılır. ELO genel zekâ puanı değildir ve üretim model yönlendirmesini değiştirmez.'));
    const arenaList=el('ul','settings-memory-list');arenaDetails.append(arenaList);
    const daily=el('p','app-install-state');
    const dailyHistory=el('ul','settings-memory-list');
    const dailyDetails=el('details');dailyDetails.append(el('summary','','Son 14 iyileştirme döngüsü'),dailyHistory);
    const list=el('ul','model-status-list');
    const details=el('details');details.append(el('summary','','Model kataloğu ve test sonuçları'),filter,list);
    const runtimeList=el('ul','settings-memory-list');const runtimeDetails=el('details');runtimeDetails.append(el('summary','','Son günlük çalışma zamanı ölçümleri'),el('p','','Normal sohbet bağlantı ölçümleri ve sesli sohbetin ilk görünür yanıt ölçümleri ayrı tutulur. Yanıt doğruluğu veya mikrofon gecikmesi testi değildir.'),runtimeList);
    const expertList=el('ul','settings-memory-list');const expertDetails=el('details');expertDetails.append(el('summary','','Günlük uzman yapılandırma denetimi'),el('p','','Çevrimdışı görev kartı, şema ve yetki kontrolü; modelin cevap kalitesi testi değildir.'),expertList);
    const planList=el('ul','settings-memory-list');const planDetails=el('details');planDetails.append(el('summary','','Günlük gelişim öncelikleri'),el('p','','Ölçümlere dayalı öneriler; otomatik kod yazma veya canlı yayın işlemi değildir.'),planList);
    const catalogChanges=el('p','app-install-state');
    const publicList=el('ul','model-status-list');const publicFilter=el('input');publicFilter.type='search';publicFilter.placeholder='NVIDIA Build modelini ara';publicFilter.setAttribute('aria-label','NVIDIA Build modelini ara');const publicSummary=el('p','app-install-state');const publicDetails=el('details');publicDetails.append(el('summary','','NVIDIA Build — tüm katalog envanteri'),publicSummary,publicFilter,publicList);
    const selectLabel=el('label','lab-select-label','Test edilecek modeli seç');selectLabel.append(select);
    const filterKind=el('select');filterKind.setAttribute('aria-label','Katalog filtresi');for(const [value,label] of [['all','Tüm modeller'],['free','Ücretsiz uç nokta etiketi'],['candidate','Test adayları'],['download','İndirilebilir'],['passed','Örneği başarılı']]){const option=el('option','',label!);option.value=value!;filterKind.append(option);}
    publicDetails.insertBefore(filterKind,publicList);publicDetails.open=true;
    const helper=el('p','lab-guide','1. Sunucu durumunu kontrol et. 2. Bir model seç veya sıradaki testleri başlat. 3. Sonuçları aşağıdan izle. Testler ücretli servis açmaz; NVIDIA kotasını kullanabilir.');
    panel.append(notice,metrics,helper,selectLabel,actions,resultTitle,results,historical,publicDetails,details,daily,dailyDetails,planDetails,runtimeDetails,expertDetails,catalogChanges,leaders,arenaDetails);
    type Row={id:string;capabilities:string[];configured:boolean;listed:boolean;evidence:string};
    type LabData={publicCatalog?:{date:string;actualRows:number;reportedTotal:number;reportedFree:number;reportedDownloadable:number;reportedPartner:number};publicInventory?:{publisher:string;name:string;category:string;freeEndpoint:boolean;downloadable:boolean;configured:boolean;evidence:string;integration:string;apiId:string|null}[];dailyImprovement?:{enabled:boolean;liveProbes:boolean;nextDueAt:string|null;history?:{startedAt:string;state:string;testedModels:number;deepTestedModels?:number;specialists:number;changes?:{kind:string;before:string|null;after:string|null}[]}[];report?:{state:string;finishedAt:string|null;experts:unknown[];plan?:{focus:string;tasks:{id:string;priority:string;title:string;evidence:string;acceptance:string}[]};expertReadiness?:{agentId:string;passed:boolean;checks:{key:string;passed:boolean}[]}[];runtimeEvidence?:{model:string;attempts:number;headersOk:number;failures:number;streamFailures:number;meanHeaderMs:number|null}[];voiceEvidence?:{model:string;attempts:number;headersOk:number;failures:number;streamFailures:number;meanHeaderMs:number|null}[];taskLeaders?:Record<string,string[]>}};catalogDelta?:{addedCount:number;removedCount:number|null;added:string[];removed:string[]}|null;inventory?:Row[];eligible?:string[];specialists?:string[];requestsRemaining?:number;blockedUntil?:string;running?:boolean;taskLeaders?:Record<string,string[]>;results?:{model:string;status:string;testedAt:string;latencyMs:number;chatLatencyMs:number|null;chat:boolean;turkish:boolean;reasoning:boolean;coding:boolean;tools:boolean;toolProbeStatus:string}[];deepResults?:{model:string;status:string;testedAt:string;language:boolean;reasoning:boolean;coding:boolean;toolFollowup:boolean}[];historicalResults?:{model:string;status:string;testedAt:string}[];translationResult?:{model:string;status:string;testedAt:string;latencyMs:number;translated:boolean}|null;specialistResults?:{model:string;status:string;dimension:number|null;testedAt:string;latencyMs:number;similarHigher:boolean|null}[]};
    const fallbackInventory=PUBLIC_MODEL_CATALOG.map(row=>({...row,configured:false,evidence:'untested',integration:row.downloadable&&!row.freeEndpoint?'download_requires_host':'adapter_or_access_review'}));
    let data:LabData={publicCatalog:PUBLIC_CATALOG_METADATA,publicInventory:fallbackInventory};let busy=false;let available=false;let serverCatalog=false;
    const buttons:HTMLButtonElement[]=[];
    const render=()=>{
      metrics.replaceChildren();for(const [label,value] of [['Katalog',String(data.publicCatalog?.actualRows??93)],['Sohbet adayı',available?String(data.eligible?.length??0):'—'],['Embedding adayı',available?String(data.specialists?.length??0):'—'],['Kalan API isteği',available?String(data.requestsRemaining??'—'):'—']]){const card=el('div','lab-metric');card.append(el('span','',label!),el('strong','',value!));metrics.append(card);}
      results.replaceChildren();const appendResult=(name:string,status:string,latency:number|undefined,time:string,description:string)=>{const item=el('div','lab-result-card');item.dataset.state=status;item.append(el('strong','',name),el('span','lab-result-state',labStatusLabel(status)+' · '+labLatency(latency)),el('p','',description),el('small','',labTime(time)));results.append(item);};
      for(const row of data.results??[])appendResult(row.model,row.status,row.latencyMs,row.testedAt,'Türkçe: '+labCapabilityLabel(row.turkish,row.chat)+' · Mantık: '+labCapabilityLabel(row.reasoning,row.chat)+' · Kod: '+labCapabilityLabel(row.coding,row.chat)+' · Araç: '+labStatusLabel(row.toolProbeStatus));
      for(const row of data.specialistResults??[])appendResult(row.model,row.status,row.latencyMs,row.testedAt,'Embedding · Boyut: '+(row.dimension??'—')+' · Benzerlik: '+labCapabilityLabel(row.similarHigher??undefined,row.status==='passed'||row.status==='invalid_response'));
      if(data.translationResult){const row=data.translationResult;appendResult(row.model,row.status,row.latencyMs,row.testedAt,'İngilizce → Türkçe: '+labCapabilityLabel(row.translated,row.status==='passed'||row.status==='invalid_response'));}
      for(const row of data.historicalResults??[])appendResult(row.model,row.status,undefined,row.testedAt,'Önceki test; süresi dolmuş. Güncel erişim kanıtı değildir.');
      if(!results.children.length)results.append(el('p','lab-empty',available?'Henüz bu sunucu oturumunda kayıtlı sonuç yok. Aşağıda önceki yayın testlerini görebilirsin.':'Güncel sonuçlar sunucu bağlantısı kurulduktan sonra gösterilir.'));
      const search=filter.value.toLocaleLowerCase('tr-TR');
      list.replaceChildren();
      for(const row of (Array.isArray(data.inventory)?data.inventory:[]).filter(row=>(row.id+' '+row.capabilities.join(' ')).toLocaleLowerCase('tr-TR').includes(search)).slice(0,530)){
        const item=el('li');
        const measured=data.results?.find(result=>result.model===row.id);
        item.append(el('span','model-status-name',row.id),el('small','',row.capabilities.join(', ')+' · '+(row.configured?'aday':'sadece katalog')+' · '+labStatusLabel(row.evidence)+(measured?' · '+(measured.chatLatencyMs??'—')+' ms':'')));
        list.append(item);
      }
      publicList.replaceChildren();const snapshot=data.publicCatalog??PUBLIC_CATALOG_METADATA;publicSummary.textContent=snapshot.actualRows+' model · '+snapshot.reportedFree+' ücretsiz uç nokta etiketi · '+snapshot.reportedDownloadable+' indirilebilir · '+(serverCatalog?'Sunucu envanteri':'Yerleşik katalog; sunucu envanteri henüz alınmadı')+'. Etiket erişim garantisi değildir.';
      const query=publicFilter.value.toLocaleLowerCase('tr-TR');for(const model of (data.publicInventory??fallbackInventory).filter(row=>(row.publisher+' '+row.name+' '+row.category).toLocaleLowerCase('tr-TR').includes(query)&&(filterKind.value==='all'||filterKind.value==='free'&&row.freeEndpoint||filterKind.value==='download'&&row.downloadable||filterKind.value==='candidate'&&row.configured||filterKind.value==='passed'&&row.evidence==='passed'))){const item=el('li','',model.publisher+' / '+model.name);item.append(el('small','',model.category+' · '+(model.freeEndpoint?'Free Endpoint etiketi':'')+(model.downloadable?' · İndirilebilir':'')+' · '+(model.configured?'test adayı':model.integration==='download_requires_host'?'sunucu/GPU gerekir':'adaptör/erişim incelemesi')+' · '+labStatusLabel(model.evidence)));if(available&&model.apiId&&[...(data.eligible??[]),...(data.specialists??[])].includes(model.apiId)){const choose=el('button','lab-choose','Modeli seç');choose.type='button';choose.addEventListener('click',()=>{select.value=model.apiId!;controls();select.focus();});item.append(choose);}publicList.append(item);}
      leaders.replaceChildren();
      const cycle=data.dailyImprovement;
      daily.textContent=cycle?'24 saatlik iyileştirme: '+(cycle.enabled?'etkin':'kapalı')+' · Canlı sentetik test: '+(cycle.liveProbes?'etkin':'kapalı')+' · Son durum: '+(cycle.report?.state??'henüz yok')+(cycle.nextDueAt?' · Sonraki uygun zaman: '+new Date(cycle.nextDueAt).toLocaleString('tr-TR'):''):'Günlük iyileştirme durumu bilinmiyor.';
      const delta=data.catalogDelta;catalogChanges.textContent=delta?'Son katalog karşılaştırması: '+delta.addedCount+' yeni · '+(delta.removedCount??'belirsiz')+' çıkarılan (erişim/fiyat kanıtı değildir).':'Henüz iki katalog karşılaştırılmadı.';
      planList.replaceChildren();const plan=cycle?.report?.plan;
      if(plan){planList.append(el('li','','Haftalık odak: '+plan.focus));for(const task of plan.tasks){const entry=el('li','',(task.priority==='high'?'Öncelikli · ':'')+task.title);entry.append(el('small','',task.evidence+' | Kabul ölçütü: '+task.acceptance));planList.append(entry);}}
      else planList.append(el('li','','Henüz günlük öneri raporu yok.'));
      dailyHistory.replaceChildren();
      for(const row of (cycle?.history??[]).slice(0,14)){
        const entry=el('li','',new Date(row.startedAt).toLocaleString('tr-TR')+' · '+row.state+' · Sohbet '+row.testedModels+' · Derin '+(row.deepTestedModels??0)+' · Uzman '+row.specialists);
        for(const change of row.changes??[])entry.append(el('small','',change.kind+': '+(change.before??'—')+' → '+(change.after??'—')));
        dailyHistory.append(entry);
      }
      if(!dailyHistory.children.length)dailyHistory.append(el('li','','Henüz tamamlanan günlük döngü yok.'));
      expertList.replaceChildren();
      for(const row of cycle?.report?.expertReadiness??[]){const entry=el('li','',row.agentId+' · '+(row.passed?'yapılandırma başarılı':'kontrol gerekli'));const failed=row.checks.filter(c=>!c.passed);entry.append(el('small','',failed.length?failed.map(c=>c.key).join(', '):row.checks.length+' kontrol başarılı'));expertList.append(entry);}
      if(!expertList.children.length)expertList.append(el('li','','Henüz günlük uzman denetimi yok.'));
      runtimeList.replaceChildren();
      for(const row of cycle?.report?.runtimeEvidence??[]){const entry=el('li','',row.model);entry.append(el('small','',row.attempts+' deneme · '+row.headersOk+' başarılı başlık · '+row.failures+' sağlayıcı hatası · '+row.streamFailures+' akış hatası · '+(row.meanHeaderMs??'—')+' ms ortalama başlık'));runtimeList.append(entry);}
      for(const row of cycle?.report?.voiceEvidence??[]){const entry=el('li','','Sesli sohbet · '+row.model);entry.append(el('small','',row.attempts+' deneme · '+row.headersOk+' ilk yanıt · '+row.failures+' sağlayıcı hatası · '+(row.meanHeaderMs??'—')+' ms ilk görünür yanıt ortalaması · '+(row.attempts>=8?'sıralama için yeterli örnek':'henüz yetersiz örnek')));runtimeList.append(entry);}
       if(!runtimeList.children.length)runtimeList.append(el('li','','Henüz günlük raporda çalışma zamanı örneği yok.'));
      for(const [kind,ids] of Object.entries(data.taskLeaders??{}))leaders.append(el('li','',kind+': '+(ids[0]||'ölçülmedi')));
      for(const [kind,ids] of Object.entries(cycle?.report?.taskLeaders??{}))if(ids[0]&&ids[0]!==data.taskLeaders?.[kind]?.[0])leaders.append(el('li','','Son günlük uyarlama · '+kind+': '+ids[0]));
      for(const row of data.specialistResults??[])leaders.append(el('li','',row.model+': '+row.status+' · '+(row.dimension??'—')+' boyut'));
      const arena=modelArenaLeaderboard(data.results??[],data.deepResults??[]);arenaList.replaceChildren();
      if(!arena.dimensions.length)arenaList.append(el('li','','ELO için henüz aynı sentetik testte ölçülmüş en az iki model yok.'));
      for(const dimension of arena.dimensions){
        arenaList.append(el('li','',dimension.label+' · '+dimension.matches+' eşleşme · '+dimension.participants+' model'));
        for(const rating of dimension.ratings){const item=el('li','',rating.model+' · ELO '+rating.rating+' · '+rating.wins+' galibiyet / '+rating.losses+' mağlubiyet / '+rating.draws+' beraberlik');arenaList.append(item);}
      }
      const selected=select.value;
      select.replaceChildren(...[...new Set([...(data.eligible??[]),...(data.specialists??[])])].map(id=>{const option=el('option','',id);option.value=id;return option;}));
      if([...select.options].some(option=>option.value===selected))select.value=selected;
      if(!select.options.length){const empty=el('option','','Sunucu model listesi bekleniyor');empty.value='';select.append(empty);}
    };
    function controls(){for(const button of buttons)button.disabled=!labActionAllowed(button.dataset.action??'',available,busy,select.value,data.eligible??[],data.specialists??[],Boolean(data.running),Boolean(data.blockedUntil),data.requestsRemaining??0);select.disabled=busy||!available;}
    async function run(action:string){
      if(busy)return;
      busy=true;controls();notice.textContent=action==='status'?'Sunucu durumu yükleniyor…':'API testi çalışıyor. Sonuç alındığında burada görünecek.';panel.setAttribute('aria-busy','true');
      try{
        const selected=select.value;
        const payload=['probe','deep','specialist'].includes(action)?{action,model:selected}:{action};
        if(action==='status'){
          // The lab GET already includes dailyImprovement; avoid serial authentication and duplicate cold-start requests.
        }
        const response=await api('/api/models/status/lab',action==='status'?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();
        if(!response.ok){if(response.status===401||response.status===403||response.status===503){available=false;serverCatalog=false;data={publicCatalog:PUBLIC_CATALOG_METADATA,publicInventory:fallbackInventory,dailyImprovement:response.status===503?data.dailyImprovement:undefined};render();}throw Error(typeof result.error==='string'?result.error:'MODEL_LAB_HTTP_ERROR');}
        serverCatalog=Array.isArray(result.publicInventory);data={...result,publicCatalog:result.publicCatalog??PUBLIC_CATALOG_METADATA,publicInventory:result.publicInventory??fallbackInventory,translationResult:result.translationResult??result.translation??data.translationResult,dailyImprovement:result.dailyImprovement??data.dailyImprovement};available=true;render();
        notice.textContent=(action==='translation'&&result.translation?'Riva: '+labStatusLabel(result.translation.status)+' · '+labLatency(result.translation.latencyMs)+' · ':'')+(action==='comprehensive'&&result.comprehensive?'Son tur: '+result.comprehensive.smoke.length+' kısa, '+(result.comprehensive.deep?1:0)+' derin, '+(result.comprehensive.embedding?1:0)+' embedding sonucu · ':'')+'Sunucu bağlı · Kalan test isteği: '+String(data.requestsRemaining??'—')+(data.blockedUntil?' · Sağlayıcı bekleme süresi var.':'')+(data.running?' · Başka test devam ediyor.':'');
      }catch(error){const code=error instanceof Error?error.message:'MODEL_LAB_HTTP_ERROR';notice.textContent=labErrorLabel(code)+' ('+code.replace(/[^A-Z0-9_]/g,'').slice(0,64)+')';}
      finally{busy=false;panel.removeAttribute('aria-busy');controls();}
    }
    for(const [action,label] of [['status','Durumu yenile'],['discover','Kataloğu getir'],['batch','Sıradaki testler'],['comprehensive','Kapsamlı gerçek API testi'],['translation','Riva çeviri testi'],['probe','Sohbet testi'],['deep','Derin test'],['specialist','Embedding testi']]){
      const button=el('button','',label);button.type='button';button.dataset.action=action;button.addEventListener('click',()=>{void run(action!);});buttons.push(button);actions.append(button);
    }
    filter.addEventListener('input',render);publicFilter.addEventListener('input',render);filterKind.addEventListener('change',render);select.addEventListener('change',controls);
    render();controls();
    // Read-only GET on settings open; never auto-run NVIDIA probes. Observe only the workspace visibility.
    let wasVisible=false;const onVisibility=()=>{const visible=!host.hasAttribute('hidden');if(visible&&!wasVisible)void run('status');wasVisible=visible;};
    const observer=new root.MutationObserver(onVisibility);observer.observe(host,{attributes:true,attributeFilter:['hidden']});onVisibility();
    return panel;
  };

  const specialistPanel = (host:Element) => {
    const panel=el('section','settings-panel nim-specialist-panel');
    panel.append(el('h2','','NVIDIA Uzman Servisleri'),el('p','','Yalnız yapılandırılmış NIM servislerine, seçtiğin dosya veya metin açıkça gönderilir. Mevcut Türkçe sesli sohbet ayarları değişmez.'));
    const notice=el('p','app-install-state','Servis durumunu yenile.');notice.setAttribute('role','status');
    const refresh=el('button','','Servis durumunu yenile');refresh.type='button';
    const operation=el('select');operation.setAttribute('aria-label','Uzman işlemi');
    const language=el('select');language.setAttribute('aria-label','Servis dili');
    const file=el('input');file.type='file';file.setAttribute('aria-label','Uzman servisine gönderilecek dosya');
    const input=el('textarea');input.maxLength=2000;input.rows=3;input.placeholder='Seslendirilecek metin';input.setAttribute('aria-label','Seslendirilecek metin');
    const execute=el('button','','İşlemi çalıştır');execute.type='button';
    const result=el('textarea');result.readOnly=true;result.rows=6;result.setAttribute('aria-label','Uzman servis sonucu');result.hidden=true;
    const audio=el('audio');audio.controls=true;audio.hidden=true;
    const clear=el('button','','Temizle');clear.type='button';
    const cancel=el('button','','İptal');cancel.type='button';cancel.disabled=true;
    const actions=el('div','settings-actions');actions.append(refresh,execute,cancel,clear);
    const health=el('ul','settings-memory-list');
    panel.append(notice,health,operation,language,file,input,actions,result,audio);
    type Status={asr:boolean;tts:boolean;parse:boolean;videoFrames?:boolean;asrLanguages:string[];ttsLanguages:string[];observations?:Record<string,{state:string;lastCheckedAt:string|null;latencyMs:number|null;error:string|null}>};
    let status:Status|null=null;let controller:AbortController|null=null;let audioUrl:string|null=null;let busy=false;
    const release=()=>{audio.pause();audio.removeAttribute('src');if(audioUrl)root.URL.revokeObjectURL(audioUrl);audioUrl=null;audio.hidden=true;result.value='';result.hidden=true;};
    function render(){
      const op=operation.value;
      language.hidden=op==='parse'||op==='video-frames'||!op;input.hidden=op!=='synthesize'&&op!=='video-frames';input.placeholder=op==='video-frames'?'Karelerde neyin incelenmesini istiyorsun? (isteğe bağlı)':'Seslendirilecek metin';file.hidden=op==='synthesize'||!op;
      file.accept=op==='video-frames'?'video/mp4,video/webm,video/quicktime':op==='parse'?'image/png,image/jpeg':'audio/wav,.wav';
      const old=language.value;language.replaceChildren();
      for(const code of (op==='transcribe'?status?.asrLanguages:op==='synthesize'?status?.ttsLanguages:[])??[]){const option=el('option','',code);option.value=code;language.append(option);}
      if([...language.options].some(o=>o.value===old))language.value=old;
      execute.disabled=busy||!op;refresh.disabled=busy;operation.disabled=busy;language.disabled=busy;input.disabled=busy;file.disabled=busy;clear.disabled=busy;cancel.disabled=!controller;
    }
    async function refreshStatus(){
      busy=true;render();
      try{
        const response=await api('/api/nim-specialists');if(!response.ok)throw Error('NIM_STATUS_UNAVAILABLE');status=await response.json();
        const selected=operation.value;operation.replaceChildren();
        for(const [key,label,enabled] of [['transcribe','Sesi yazıya çevir',status?.asr],['synthesize','Metni seslendir',status?.tts],['parse','Belge sayfası / OCR',status?.parse],['video-frames','Video kare analizi (ses hariç)',status?.videoFrames]] as const){
          if(!enabled)continue;const option=el('option','',label);option.value=key;operation.append(option);
        }
        if([...operation.options].some(o=>o.value===selected))operation.value=selected;
        health.replaceChildren();
        for(const [key,label] of [['asr','ASR'],['tts','TTS'],['parse','Belge']]){
          const observation=status?.observations?.[key!];
          const configured=status?.[key as 'asr'|'tts'|'parse'];
          health.append(el('li','',label+': '+(!configured?'yapılandırılmadı':observation?.state==='passed'?'son istek başarılı':observation?.state==='failed'?'son istek başarısız':'henüz denenmedi')+(observation?.latencyMs!=null?' · '+observation.latencyMs+' ms':'')+(observation?.error?' · '+observation.error:'')));
        }
        health.append(el('li','','Video kare analizi: '+(status?.videoFrames?'yapılandırıldı; canlı erişim doğrulanmadı':'kapalı')));
        notice.textContent=operation.options.length?'Yapılandırılmış servisler listelendi. Son istek sonuçları genel erişim garantisi değildir.':'Uzman NIM servisleri yapılandırılmamış. Mevcut sesli sohbet ve görsel analiz kullanılabilir.';
      }catch{status=null;operation.replaceChildren();health.replaceChildren();notice.textContent='Uzman servis durumu alınamadı.';}
      finally{busy=false;render();}
    }
    function encode(bytes:Uint8Array){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return root.btoa(binary);}
    async function run(){
      if(busy||!operation.value)return;
      release();busy=true;const current=new AbortController();controller=current;render();notice.textContent='Uzman servis çalışıyor…';
      try{
        const op=operation.value;
        let payload:Record<string,unknown>={language:language.value};
        if(op==='synthesize'){if(!input.value.trim())throw Error('Metin gir.');payload.text=input.value;}
        else if(op==='video-frames'){const selected=file.files?.[0];if(!selected)throw Error('Video seç.');notice.textContent='Video kareleri cihazda çıkarılıyor; yalnız kareler gönderilecek.';payload={...await captureVideoFrames(selected,current.signal,documentRef,root),prompt:input.value.slice(0,1000)};}
        else{const selected=file.files?.[0];if(!selected||selected.size>6*1024*1024)throw Error('En fazla 6 MB boyutunda dosya seç.');payload.data=encode(new Uint8Array(await selected.arrayBuffer()));}
        if(current.signal.aborted)return;
        const response=await api('/api/nim-specialists/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:current.signal});
        const value=await response.json();if(!response.ok)throw Error(typeof value.error==='string'?value.error:'NIM_REQUEST_FAILED');
        if(current.signal.aborted)return;
        if(op==='synthesize'){if(value.mime!=='audio/wav'||typeof value.data!=='string')throw Error('Ses yanıtı geçersiz.');const bytes=Uint8Array.from(root.atob(value.data),c=>c.charCodeAt(0));audioUrl=root.URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));audio.src=audioUrl;audio.hidden=false;}
        else{result.value=op==='video-frames'?'Örneklenen kareler: '+(Array.isArray(value.timestamps)?value.timestamps.map((t:number)=>t.toFixed(2)+' sn').join(', '):'—')+'\nSes incelenmedi; tam video analizi değildir.\n\n'+String(value.analysis??''):String(op==='parse'?value.content??'':value.text??'');result.hidden=false;}
        notice.textContent=value.truncated?'İşlem tamamlandı, fakat belge çıktısı kesildi.':'Uzman servis yanıtı alındı. Sonucu kontrol et.';
      }catch(error){notice.textContent=current.signal.aborted?'İşlem iptal edildi.':(error instanceof Error?error.message:'Uzman servis hatası');}
      finally{controller=null;busy=false;render();}
    }
    refresh.addEventListener('click',()=>{void refreshStatus();});
    let wasVisible=false;const visible=()=>{const open=!host.hasAttribute('hidden');if(open&&!wasVisible&&!busy)void refreshStatus();wasVisible=open;};const observer=new root.MutationObserver(visible);observer.observe(host,{attributes:true,attributeFilter:['hidden']});visible();
    execute.addEventListener('click',()=>{void run();});
    cancel.addEventListener('click',()=>controller?.abort());
    clear.addEventListener('click',()=>{release();input.value='';file.value='';});
    operation.addEventListener('change',()=>{release();file.value='';render();});
    root.addEventListener('pagehide',()=>{controller?.abort();release();},{once:true});
    render();
    return panel;
  };

  const blueprintPanel=()=>{
    const panel=el('section','settings-panel model-lab-panel blueprint-panel');
    panel.append(el('h2','','NVIDIA Blueprint Atölyesi'),el('p','','36 resmi katalog kaydı. Yerel uyarlama, mevcut Hafize işlevi ve kurulmamış NVIDIA dağıtımı ayrı gösterilir.'));
    const metrics=el('div','lab-metrics');for(const [label,value] of [['Blueprint',BLUEPRINT_META.total],['Yerel uyarlama',BLUEPRINT_CATALOG.filter(x=>x.mode==='local').length],['Ek altyapı / envanter',BLUEPRINT_CATALOG.filter(x=>x.mode==='host'||x.mode==='catalog').length],['Resmi dağıtım',0]] as const){const card=el('div','lab-metric');card.append(el('span','',label),el('strong','',String(value)));metrics.append(card);}panel.append(metrics);
    const workflow=el('select');workflow.setAttribute('aria-label','Yerel iş akışı');for(const [id,name] of [['docs','DocsFab — Markdown denetimi'],['search','RAG — yerel kaynak arama'],['eval','Agent Optimization — örnek sonuç karşılaştırma'],['translate','Riva — gerçek NVIDIA çeviri'],['semantic','Nemotron — gerçek anlamsal kaynak arama']]){const o=el('option','',name!);o.value=id!;workflow.append(o);}
    const input=el('textarea');input.rows=6;input.maxLength=20000;input.setAttribute('aria-label','İş akışı girdisi');const query=el('input');query.type='search';query.maxLength=500;query.placeholder='Aranacak kelimeler';query.setAttribute('aria-label','Arama sorgusu');
    const pair=el('select');pair.setAttribute('aria-label','Çeviri yönü');for(const [id,name] of [['en-tr','İngilizce → Türkçe'],['tr-en','Türkçe → İngilizce']]){const o=el('option','',name!);o.value=id!;pair.append(o);}
    const embed=el('select');embed.setAttribute('aria-label','Embedding modeli');for(const id of ['nvidia/nemotron-3.5-embed-1b','nvidia/nemotron-3.5-embed-8b']){const o=el('option','',id);o.value=id;embed.append(o);}
    const info=el('p','lab-guide');const output=el('textarea');output.readOnly=true;output.rows=8;output.setAttribute('aria-label','İş akışı sonucu');const run=el('button','','İşlemi çalıştır');run.type='button';const buttons=el('div','settings-actions');buttons.append(run);
    const sync=()=>{const mode=workflow.value;query.hidden=mode!=='search'&&mode!=='semantic';pair.hidden=mode!=='translate';embed.hidden=mode!=='semantic';input.maxLength=mode==='translate'?1000:mode==='semantic'?1400:20000;query.maxLength=mode==='semantic'?250:500;input.placeholder=mode==='docs'?'Markdown belgesini buraya yapıştır':(mode==='search'||mode==='semantic')?'Kaynak paragrafları (boş satırla ayır)':mode==='eval'?'Her satır: beklenen | gerçek':'Çevrilecek genel metni yaz';info.textContent=mode==='translate'?'Yalnız Çevir düğmesine basınca metin resmi NVIDIA API hizmetine gönderilir; özel veya gizli bilgi girme. İstek kotası kullanılır.':mode==='semantic'?'En fazla 8 genel kaynak paragrafı ve sorgu NVIDIA API hizmetine gönderilir. Gizli veya kişisel veri girme. İki istek kullanılır; sonuç yakınlık sırasıdır, doğruluk garantisi değildir.':'Bu küçük yerel uyarlama cihazda çalışır; resmi NVIDIA Blueprint dağıtımı değildir.';run.textContent=mode==='translate'?'NVIDIA ile çevir':mode==='semantic'?'NVIDIA ile kaynak ara':'Yerel işlemi çalıştır';output.value='';};workflow.addEventListener('change',sync);sync();
    run.addEventListener('click',async()=>{const mode=workflow.value;const text=input.value;if(!text.trim()){output.value='Önce metin gir.';return;}if(mode==='docs'){const result=checkMarkdown(text);output.value=result.lines+' satır · '+result.headings+' başlık\n'+(result.issues.join('\n')||'Temel biçim denetiminde sorun bulunmadı.');}else if(mode==='search'){const result=searchPassages(text,query.value);output.value=result.map(r=>'Kaynak paragraf '+r.source+' · '+r.matches+' eşleşme\n'+r.text).join('\n\n')||'Eşleşen kaynak bulunamadı.';}else if(mode==='eval'){const result=evaluateCases(text);output.value='Başarılı: '+result.passed+'/'+result.total+' · Geçersiz satır: '+result.invalid+'\n'+result.cases.map(c=>'Örnek '+c.case+': '+(c.passed?'Geçti':'Geçemedi')).join('\n');}else if(mode==='translate'||mode==='semantic'){run.disabled=true;workflow.disabled=true;pair.disabled=true;embed.disabled=true;query.disabled=true;input.disabled=true;output.value='NVIDIA yanıtı bekleniyor…';try{const response=await api('/api/models/status/lab',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(mode==='translate'?{action:'translate_text',text,pair:pair.value,consent:true}:{action:'semantic_search',text,query:query.value,model:embed.value,consent:true})});const result=await response.json();if(!response.ok)throw Error(typeof result.error==='string'?result.error:'MODEL_LAB_HTTP_ERROR');if(mode==='translate'&&typeof result.translationOutput?.text==='string')output.value=result.translationOutput.text;else if(mode==='semantic'&&Array.isArray(result.semanticOutput?.results))output.value=result.semanticOutput.results.map((r:{source:number;score:number;text:string})=>'Kaynak '+r.source+' · benzerlik '+r.score.toFixed(3)+'\n'+r.text).join('\n\n');else throw Error('MODEL_LAB_HTTP_ERROR');}catch(error){output.value=labErrorLabel(error instanceof Error?error.message:'MODEL_LAB_HTTP_ERROR');}finally{run.disabled=false;workflow.disabled=false;pair.disabled=false;embed.disabled=false;query.disabled=false;input.disabled=false;}}});
    const catalog=el('details');catalog.open=true;const filter=el('input');filter.type='search';filter.placeholder='Blueprint ara';filter.setAttribute('aria-label','Blueprint ara');const mode=el('select');mode.setAttribute('aria-label','Blueprint durum filtresi');for(const [id,name] of [['all','Tümü'],...Object.entries(BLUEPRINT_MODE_LABELS)]){const o=el('option','',name!);o.value=id!;mode.append(o);}const list=el('ul','model-status-list');catalog.append(el('summary','','36 Blueprint — kurulum ve durum'),filter,mode,list);
    const render=()=>{list.replaceChildren();const q=filter.value.toLocaleLowerCase('tr-TR');for(const row of BLUEPRINT_CATALOG.filter(r=>(r.name+' '+r.area).toLocaleLowerCase('tr-TR').includes(q)&&(mode.value==='all'||r.mode===mode.value))){const li=el('li');li.append(el('strong','',row.name),el('small','',BLUEPRINT_MODE_LABELS[row.mode]+' · '+row.requirement));list.append(li);}};filter.addEventListener('input',render);mode.addEventListener('change',render);render();panel.append(workflow,info,input,query,pair,embed,buttons,output,catalog);return panel;
  };

  const attach = (host: Element) => {
    if (host.querySelector('.app-install')) return;
    const first = host.querySelector('.settings-panel');
    if (first?.nextSibling) host.insertBefore(installPanel(), first.nextSibling); else host.append(installPanel());
    const install = host.querySelector('.app-install');
    if (install?.nextSibling) host.insertBefore(modelPanel(), install.nextSibling); else host.append(modelPanel());
    const lab=modelLabPanel(host);lab.id='hafizeNvidiaLab';const specialist=specialistPanel(host);specialist.id='hafizeNvidiaSpecialists';const blueprint=blueprintPanel();blueprint.id='hafizeNvidiaBlueprints';
    const center=el('section','settings-panel nvidia-center model-lab-panel');center.id='hafizeNvidiaCenter';center.append(el('h2','','NVIDIA Merkezi'),el('p','','93 model · 36 Blueprint · testler, servisler ve iş akışları tek yerde.'));
    const version=el('p','app-install-state');const release=()=>documentRef.querySelector<HTMLMetaElement>('meta[name="hafize-release"]')?.content;version.textContent='Uygulama sürümü: '+(release()?.slice(0,12)??'yerel geliştirme');
    const shortcuts=el('div','settings-actions');for(const [name,target] of [['Model Laboratuvarı',lab],['Uzman Servisleri',specialist],['Blueprint Atölyesi',blueprint]] as const){const button=el('button','',name);button.type='button';button.addEventListener('click',()=>{target.scrollIntoView({block:'start',behavior:'smooth'});});shortcuts.append(button);}
    const update=el('button','','Güncel sürümü aç');update.type='button';update.addEventListener('click',()=>{const url=new URL(root.location.href);url.searchParams.set('nvidia','1');url.searchParams.set('refresh',String(Date.now()));root.location.replace(url.href);});shortcuts.append(update);
    center.append(version,shortcuts);host.prepend(center,lab,specialist,blueprint);
    const results = host.querySelector('.task-results') ?? install;
    const servers = serversPanel();
    if (results?.nextSibling) host.insertBefore(servers, results.nextSibling); else host.append(servers);
  };
  const host = documentRef.querySelector('.settings-workspace');
  if (host) attach(host);
  else {
    // settings-workspace.ts builds its page while the app starts; watch once, then stop.
    const watcher = new root.MutationObserver(() => {
      const found = documentRef.querySelector('.settings-workspace');
      if (found) { watcher.disconnect(); attach(found); }
    });
    watcher.observe(documentRef.documentElement, { childList: true, subtree: true });
  }

  // Manifest entry points. Run once, after the app shell has had its chance to bind the buttons.
  root.setTimeout(() => {
    const params = new URLSearchParams(root.location.search);
    const action = params.get('action');
    if (action === 'new') documentRef.querySelector<HTMLElement>('#newChatBtn')?.click();
    if (action === 'voice') documentRef.querySelector<HTMLElement>('#micBtn')?.click();
    if(params.get('nvidia')==='1'){documentRef.querySelectorAll<HTMLElement>('.nav-item')[3]?.click();documentRef.getElementById('hafizeNvidiaCenter')?.scrollIntoView({block:'start'});}
    const shared = sharedText(root.location.search);
    const input = documentRef.querySelector<HTMLTextAreaElement>('#messageInput');
    if (shared && input) {
      input.value = shared;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }
    if (root.location.search) root.history.replaceState(null, '', root.location.pathname);
  }, 400);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start(document, globalThis), { once: true });
  else start(document, globalThis);
}
