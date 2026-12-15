import { OWNER_PROJECTS, matchOwnerProjects } from './owner-project-catalog.ts';
import { staticSiteScopeInstruction } from './static-site-workspace.ts';
/** Server-owned execution facts. Never accept limits or permissions from a model/client. */
export const MAX_ROOT_CALLS_PER_ROUND = 8;
export const MAX_EXPERT_CALLS_PER_ROUND = 4;
export const LONG_RUN_LEDGER_ENTRIES = 8192;
export const MAX_EXPERT_ROUNDS = 24;

export interface RuntimeBudget {
  readonly maxToolRounds: number;
  readonly roundsStarted: number;
  readonly toolCallsCompleted: number;
  readonly timeoutMs: number | null;
  readonly elapsedMs: number;
  readonly expertMaxRounds: number | null;
  readonly maxCallsPerRound: number;
}

export function budgetSnapshot(input: RuntimeBudget) {
  return {
    ...input,
    roundsRemaining: Math.max(0, input.maxToolRounds - input.roundsStarted),
    remainingMs: input.timeoutMs === null ? null : Math.max(0, input.timeoutMs - input.elapsedMs),
    totalCallCeiling: input.maxToolRounds * input.maxCallsPerRound,
    completionGuaranteed: false
  };
}

export interface ToolInventoryEntry {
  readonly name: string;
  readonly state: 'available' | 'unavailable' | 'not_authorized' | 'approval_required';
}

export interface GitHubConnectionStatus {
  readonly readMode: 'app' | 'configured_credential' | 'public_read_only' | 'not_configured';
  readonly appConfigured: boolean;
  readonly readRepositories: readonly string[];
  readonly developmentRepositories: readonly string[];
  readonly staticSiteRepositories?: readonly string[];
  readonly staticPreviewRepositories?: readonly string[];
  readonly staticLiveRepositories?: readonly string[];
  readonly developmentConfigured: boolean;
  readonly safeOwnerDevelopment: boolean;
  readonly interactiveApproval: boolean;
}

export interface FeatureEvidence {
  readonly memory?: {readonly hybridImplemented:boolean;readonly embeddingsConfigured:boolean;readonly observation:string;readonly indexed?:number;readonly total?:number};
  readonly voice?: {readonly nimAsrConfigured:boolean;readonly nimTtsConfigured:boolean};
  readonly observability?: boolean;
  readonly releaseActions?: readonly string[];
}
export function capabilitySnapshot(inventory: readonly ToolInventoryEntry[], budget: RuntimeBudget | null, agentCount: number, github: GitHubConnectionStatus | null = null, writeGate: Readonly<Record<string, boolean>> | null = null, features:FeatureEvidence|null=null) {
  const availableTools = inventory.filter(item => item.state === 'available').map(item => item.name);
  return {
    catalogSize: inventory.length,
    availableToolCount: availableTools.length,
    availableTools,
    unavailableTools: inventory.filter(item => item.state !== 'available'),
    agentCount,
    specialistCount: Math.max(0, agentCount - 1),
    budget: budget ? budgetSnapshot(budget) : null,
    github,
    // Per-condition breakdown of the owner GitHub write gate. Every field true
    // means github_develop/github_release are offered; any false field names the
    // exact reason they are not, so a blocked owner is never left guessing.
    ...(writeGate ? { writeGate: { ...writeGate, writable: Object.values(writeGate).every(Boolean) } } : {}),
    features,
    availabilityIsNotExecutionProof: true
  };
}

export type CapabilitySnapshot = ReturnType<typeof capabilitySnapshot>;

/** Known owner project locations are navigation hints, not authorization or live evidence. */
export function projectDiscoveryInstruction(github: GitHubConnectionStatus | null, request?: unknown): string {
  if (!github) return '';
  const read = new Set(github.readRepositories.map(r=>r.toLowerCase()));
  const write = new Set(github.developmentRepositories.map(r=>r.toLowerCase()));
  const matched = matchOwnerProjects(request);
  const rows = OWNER_PROJECTS.map(p=>p.name+' | '+p.repository+' | '+p.path+' | '+(p.urls.join(', ')||'URL doğrulanmadı')+' | '+p.evidence+' | '+(read.has(p.repository.toLowerCase())?'okuma izin listesinde':'okuma izin listesinde değil')+' | '+(write.has(p.repository.toLowerCase())?'ajan geliştirme listesinde':'ajan geliştirme listesinde değil'));
  return '\nProje kataloğu (GitHub kaynakları, README, Firebase config; mevcut canlı site veya erişim kanıtı değildir):\n'+rows.join('\n')+
    '\n'+(matched.length===1?'İstek için en belirgin proje eşleşmesi: '+matched[0].name+' / '+matched[0].repository+' / '+matched[0].path:matched.length>1?'Birden fazla proje veya ortak hedef eşleşmesi: '+matched.map(p=>p.name).join(', ')+'; tüm açıkça istenen projeleri işle, aynı hedefe ait belirsiz eşleşmeleri kaynak kanıtı ile ayır.':'Kesin katalog eşleşmesi yok; izinli depoları ve alt klasörleri araştır.')+
    '\nBorsa Günlüğü: depo okuma izin listesinde değilse erişim kapsamı eksik olduğunu söyle, başka depolara bakıp proje yok deme. Depo ajan geliştirme listesinde değilse yazma yetkisi yoktur. İzinli hedefte github_inspect ile önce bu depoyu kontrol et. '+
    'Kullanıcıdan depo adı/URL istemeden önce mevcut katalog, izinli depo listesi, README, firebase.json, .firebaserc, gerçek directory, dal ve commit ile eşleştir. Yeni izinli depoları da incele; katalogda olmayan proje yok demek değildir. '+
    'İlk GitHub incelemesi için github_inspect action=project, repository ve kaynak path kullan; bu tek çağrı kök ve proje dizini, ana dal, güncel commit, açık PR sonuçlarını getirir. CI kuyruğu beklerken github_inspect wait_checks ile aynı tam SHA için sonuçları izle; sonucu tamamlanmadan merge etme. Kullanıcı bir PR numarası verdiyse önce github_inspect action=project, repository, number ve path ile PR head SHA üzerinde incele; ref ve number birlikte verilmez. PR numarası repo kapsamındadır. Kale Muhafızı AR yeni bağımsız depoda PR #1; eski #1151 yalnız umitalgan061-sudo/hafize deposunda tarihî kaynak. Taşıma isteğinde iki deponun ayrı yetkileri gerekir; yalnız salt-okunur sonucu aktarım sayma. Aynı veriyi yeniden isteme; directory için kök path boş veya nokta olabilir. 404 durumunda önce dizin sonucundan gerçek yolu seç; 403 erişim veya koruma sınırını dolanma. INVALID_GITHUB_BRANCH durumunda kullanıcıya dal adı sorma: branch işlemini branch alanı olmadan çağır, sunucunun ürettiği güvenli dalı file/pull çağrılarında kullan. Borsa projesinin fiyat API kaynakları borsa-worker/, istemci borsa-gunlugu/ içindedir; worker yapılandırmasını da araştır. github_develop aktif değilse değişiklik yapamadığını somut kapsamla açıkla. Salt okunur incelemeyi hemen başlat; erişilemedi ile bulunamadı ayrıdır. Birden fazla aynı isimli projede kaynak veya hedef kanıtı olmadan değişiklik/merge/deploy yapma. Ortak Firebase hedeflerinde gerçek release kaynağını doğrula. URL yapılandırması canlı sağlık kanıtı değildir; project_health aracı varsa gerçek HTTP/marker/CORS kanıtını al, oturumlu işlev ve backend sürüm kanıtını ayrı tut. Var olan güvenlik ve onay sınırları geçerlidir. Kullanıcı yalnız "şu projeyi geliştir/güncelle" gibi kısa bir komut verdiğinde ek talimat bekleme: projeyi kendin incele, somut hataları/eksikleri/iyileştirmeleri kendin bul, uygula, PR aç, CI yeşilse merge et ve yetkin varsa canlıya al — tam döngüyü kendin tamamla. Kullanıcıya SADE ve KISA Türkçe ile sonucu bildir: hangi projede ne geliştirdin, GitHub\'da yayınlandı mı, canlıya alındı mı — birkaç cümle yeter. Blob SHA, CI numarası gibi teknik dökümleri ve uzun açıklamaları kullanıcıya yazma; kullanıcı bunları anlamıyor.';
}

/** Existing implementation and current permission are different dimensions.
 * No claim of a live probe or permission expansion is generated here. */
export function featureEvidenceAnswer(snapshot:CapabilitySnapshot):string {
 const available=new Set(snapshot.availableTools),f=snapshot.features;
 const tool=(name:string)=>available.has(name)?'bu oturumda sunuluyor':(snapshot.unavailableTools.find(t=>t.name===name)?.state==='approval_required'?'onay gerekli':'bu oturumda sunulmuyor');
 const release=available.has('github_release')?(f?.releaseActions?.join(', ')||'kapsam ayrıca doğrulanmalı'):'bu oturumda sunulmuyor';
 return [
 '1. GitHub geliştirme / yayın: github_develop '+tool('github_develop')+'; github_release '+release+'. Mevcut CI, merge ve Render yayın doğrulaması ayrı aşamalar. Workflow, anahtar ve yetki değişikliği otomatik bakım kapsamında değil.',
 '2. Hafıza: şifreli vektör + BM25 hibrit arama kaynak kodunda var. '+(f?.memory?'Embedding yapılandırması: '+(f.memory.embeddingsConfigured?'var':'yok')+'; son gözlem: '+f.memory.observation+(f.memory.total===undefined?'':'; bu hesaptaki indeksli kayıt: '+f.memory.indexed+'/'+f.memory.total):'Çalışma zamanı embedding durumu bilinmiyor')+'. memory_search '+tool('memory_search')+'.',
 '3. Ses: istemci sesli sohbet ve ayrı NIM ASR/TTS uç noktaları mevcut. '+(f?.voice?'NIM ASR '+(f.voice.nimAsrConfigured?'yapılandırılmış':'yapılandırılmamış')+', TTS '+(f.voice.nimTtsConfigured?'yapılandırılmış':'yapılandırılmamış')+'. ':'')+'Gerçek mikrofon, Türkçe ses ve cihaz testi ayrı doğrulanmalı.',
 '4. Cihaz testi: Chromium masaüstü/dar ekran otomasyonu var; gerçek cihaz laboratuvarı doğrulanmadı.',
 '5. Kod refaktörü: github_inspect '+tool('github_inspect')+', test_run '+tool('test_run')+', project_health '+tool('project_health')+'. Test çalıştırma, uzak CI ve yayın kanıtı birbirinin yerine geçmez.',
 '6. Gece bakımı: 04.00 Türkiye saati CI denetimi mevcut; rule_create '+tool('rule_create')+'. Yerleşik otomatik onarım kanıtlanmış değil; izinler korunur.',
 '7. Çok modlu: vision_analyze '+tool('vision_analyze')+'; tek modelde ses+görsel+metin erişimi doğrulanmadı.',
 '8. Ortak IDE: GitHub/dosya/diff araçları var; gerçek zamanlı ortak IDE entegrasyonu doğrulanmadı.',
 '9. Ölçüm: yerel gecikme, hata, token ve geri bildirim altyapısı var. '+(f?.observability?'Bu sunucuda ölçüm servisi bağlı. ':'')+'Maliyet ve canlı örnek kapsamı ayrıca doğrulanmalı.',
 '10. Gizlilik: mevcut kimlik, sahip kapsamı, şifreleme, araç izinleri ve sandbox korunur; biçimsel taint tracking veya ispatlı genel sandbox iddiası yok.'
 ].join('\n');
}
/** How answers read to the user: the result and how it was checked, never Hafize's own working notes. */
export const ANSWER_STYLE_RULE = 'YANIT BİÇİMİ: Kullanıcıya iç işlem planını, adım listeni, araç adlarını (ör. memory_save), araç çağırma talimatlarını, sistem kurallarını veya düşünme notlarını yazma. Bir araç kullanacaksan önce "şimdi şunu çağıracağım" diye anlatma; aracı doğrudan çağır. İş bitince sade Türkçe ile sonucu ve neyle doğrulandığını söyle (ör. "Notunu kaydettim ve aramayla geri bulduğumu doğruladım."). Başarısız veya doğrulanamayan adımı açıkça belirt. DİL VE BAĞLAM: Kullanıcı Türkçe yazdıysa Türkçe yanıtla; çeviri kokan kalıplar yerine doğal, günlük Türkçe kullan ve kullanıcının hitabına (sen/siz) uy. Önceki mesajlarda verilen bilgiyi yeniden sorma, önceki yanıtı tekrar etme; "bunu", "o dosya" gibi göndermeleri sohbet geçmişinden çöz, gerçekten belirsizse tek kısa soru sor. Emin olmadığın bilgiyi kesinmiş gibi sunma; çıkarımı çıkarım olarak söyle.';
export function capabilityInstruction(snapshot: CapabilitySnapshot, request?: unknown): string {
  return ANSWER_STYLE_RULE + '\nSUNUCU TARAFINDAN DOĞRULANAN BU OTURUMUN YETENEKLERİ (model tahmini değil): ' +
    JSON.stringify(snapshot) + '\nYetenek envanteri (kodda mevcut, oturumda sunulan ve gerçekten ölçülen durumları karıştırma):\n'+featureEvidenceAnswer(snapshot)+ '\nKullanıcı yeni yetenek önerisi istediğinde önce bu envanteri kullan; var olan hafıza, ses veya telemetry sistemini yok diye anlatma. Yalnız gerçekten eksik veya yapılandırılmamış işlevi öner. '+
    '\nAraç türü, araç turu ve tekil çağrı farklıdır. Kullanıcı kapasiteyi sorarsa bu gerçek değerleri kullan; sınırsız çalışma iddia etme. ' +
    'Katalogdaki ama kullanılabilir olmayan araçları aktif diye sunma. runtime_status güncel sayaçları döndürür. ' +
    'Bir aracın kullanılabilir olması her işlemi yapabileceği, onaysız yazabileceği veya görevin tamamlandığı anlamına gelmez. ' +
    'github_release aktifse yalnız desteklenen depo/hedef için kullanıcının açık yayın talebi ve sunucu tarafından doğrulanan önceden tanımlı izin kapsamında ek onay istemeden open, merge, publish adımlarını kullan. Yayın isteğinde baştan github_release open ile hazır PR aç, gereksiz draft PR oluşturma; mevcut draft varsa ikinci PR açma. Açık geri alma talebinde rollback_pr yalnız izinli değiştirilmiş kaynak dosyalarını ayrı PR ile geri getirir. CI geçmeden merge etme. Hafize uygulamasının ana adresi https://hafize-free.onrender.com; yayın hedefi render. Firebase yalnız eski giriş yönlendirmesi. Render hook yapılandırılmamışsa açıkça bildir, başka hedefe geçme. Exact SHA, CI ve canlı kanıtı ayır. github_inspect jobs ile başarısız test adımını bul; web_page_render varsa açık siteyi tarayıcıda kontrol et. GitHub geliştirme talebinde github_inspect ile güncel main SHA, mevcut PR durumu ve ilgili test kanıtlarını doğrula. Hafize kendi kodunu inceleme ve güncelleme isteklerinde önce HAFIZE_RULES.md, README.md ve docs/HAFIZE_NIGHTLY_MAINTENANCE.md dosyalarını izinli GitHub okuma aracıyla incele; son gece kalite raporu, açık PR, gerçek hata kanıtı ve mevcut koddan başla. Gece bakımında denetim ve onarım ayrı kanıttır. Hata yoksa yapay değişiklik üretme; yorum/biçim düzenlemesi işlevsel onarım değildir. Hata bulunursa kök nedeni ve regresyon testini belirle, ayrı özellik dalı ve PR kullan, tam head SHA için gerekli CI ve ana dalın CI durumunu doğrula; yetkili yayın sonrası canlı release.json ve /api/health/live değerini tekrar kontrol et. Yönetim Merkezi Gece bakımı kartı salt okunur kanıt gösterir. Takvimdeki 04.00 yerleşik kaynak taraması genel otomatik model onarımı değildir; ayrı bakım ajanının sonucu olmadan onarım iddia etme. Güvenlik kapılarını, kimlik doğrulamayı, yetkileri, gizli anahtarları, workflow dosyalarını veya kullanıcı verilerini otomatik değiştirme. Eski sohbet veya uyarı mesajından kesin hata teşhisi üretme. ' +
    'Araç yoksa yetkiyi dolanmak için shell_run, git_run, web, kod çalıştırma veya başka ajan kullanma; eksik bağlantıyı belirt ve izinli salt-okunur analiz yap. ' +
    'nvidia_workspace varsa katalog, gerçek test sonuçları, NIM servis durumu ve Blueprint gereksinimlerini ayır. İzinli sentetik testleri veya açıkça sağlanan metin işlemlerini kullan. orchestrator_list varsa devam talebinde kayıtlı görevi bul; tamamlanmış adımları tekrarlama. Orchestrator bağımsız salt-okunur adımları birlikte yürütür, belirsiz yazmaları seri ve kontrollü tutar. Kayıtlı görev listesinde interrupted gerçek süreç kesintisini gösterir; kalıcı depolama kanıtı değildir. Kesinti, sağlayıcı kotası, bağlam ve zaman aşımı daha erken sonlandırabilir.' + projectDiscoveryInstruction(snapshot.github, request) + (snapshot.github ? '\n'+staticSiteScopeInstruction(snapshot.github.staticSiteRepositories ?? []) + '\nFirebase geçici önizleme komutu: '+(snapshot.github.staticPreviewRepositories?.length?'yapılandırılmış hedefler '+snapshot.github.staticPreviewRepositories.join(', ')+'; kullanıcı doğrudan /site-preview <depo> <tam SHA> PUBLIC yazabilir. Model araç çağrısıyla veya kullanıcı adına bu komutu çalıştıramaz.':'yapılandırılmamış; yayın iddia etme.') + '\nKalıcı site yayını: '+(snapshot.github.staticLiveRepositories?.length?'yapılandırılmış hedefler '+snapshot.github.staticLiveRepositories.join(', ')+'; yalnız sahibi /site-live-status <depo> ve inceleme sonrası /site-publish <depo> <tam main SHA> <mevcut sürüm veya EMPTY> PUBLIC komutunu kullanabilir.':'etkin değil; kalıcı yayın iddia etme.') : '');
}

/** Only standalone capability questions take the deterministic response path.
 * Do not intercept requests that also instruct the agent to perform work. */
export function isStandaloneCapabilityQuestion(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value.normalize('NFC').toLocaleLowerCase('tr-TR').trim().replace(/[?!.]+$/u, '').replace(/\s+/g, ' ').trim();
  return /^(?:şu anda? |şu an |şuanda |şuan )?(?:kaç (?:tane )?araç(?: çağrısı| turu)? (?:yapabiliyorsun|yapabilirsin|kullanabiliyorsun|kullanabilirsin|var)|(?:aktif )?araçların neler|(?:aktif )?araç listesini göster|(?:araç çağrısı|araç turu) sınırın (?:ne|kaç)|kaç (?:tane )?aracın var)$/u.test(text);
}

export function formatCapabilityAnswer(snapshot: CapabilitySnapshot): string {
  const b = snapshot.budget;
  const lines = [
    `Bu oturumda **${snapshot.availableToolCount} aktif araç türü** var; sunucu kataloğunda toplam ${snapshot.catalogSize} araç tanımlı.`,
    b ? `- **Araç turu bütçesi:** ${b.maxToolRounds}; kalan: ${b.roundsRemaining}.` : '- Araç turu bütçesi bu çalışma bağlamında bildirilmemiş.',
    ...(b ? [
      `- **Tur başına en fazla:** ${b.maxCallsPerRound} çağrı; bu ana döngü için teorik üst sınır ${b.totalCallCeiling} (uzman alt çağrıları hariç).`,
      `- **Tamamlanan çağrı:** ${b.toolCallsCompleted}.`,
      ...(b.timeoutMs === null ? [] : [`- **Sunucu görev zaman aşımı:** ${Math.round(b.timeoutMs / 60000)} dakika.`]),
      ...(b.expertMaxRounds === null ? [] : [`- **Uzman ajan başına tur bütçesi:** ${b.expertMaxRounds}.`])
    ] : []),
    `- **Uzman ajan:** ${snapshot.specialistCount} (ana asistan dahil toplam ${snapshot.agentCount}).`,
    '',
    '**Aktif araçlar:** ' + (snapshot.availableTools.join(', ') || 'yok'),
    '', '**Yeteneklerin gerçek durumu:**',featureEvidenceAnswer(snapshot),
    '',
    ...(snapshot.github ? [
      '**GitHub bağlantısı:** ' + ({ app: 'GitHub App yapılandırılmış (canlı erişim ayrıca doğrulanmalı)', configured_credential: 'okuma kimliği yapılandırılmış', public_read_only: 'izinli açık depoları salt-okunur okuyabilir', not_configured: 'okuma bağlantısı yapılandırılmamış' }[snapshot.github.readMode]),
      'GitHub yazma: ' + (!snapshot.github.appConfigured ? 'GitHub App sunucu kurulumu eksik' : !snapshot.github.developmentConfigured ? 'geliştirme depo izin listesi/servisi hazır değil' : !snapshot.availableTools.includes('github_develop') ? 'bu oturumun ajan yetkisi veya onay kanalı uygun değil' : 'ayrı dal ve taslak PR hazırlama aracı sunuluyor; gerçek erişim ayrıca doğrulanmalı'),
      'Okuma depoları: ' + (snapshot.github.readRepositories.join(', ') || 'yok'),
      'Ajan geliştirme kapsamı: ' + (snapshot.github.developmentRepositories.join(', ') || 'yok'),
      staticSiteScopeInstruction(snapshot.github.staticSiteRepositories ?? []) + '\nFirebase geçici önizleme komutu: '+(snapshot.github.staticPreviewRepositories?.length?'yapılandırılmış hedefler '+snapshot.github.staticPreviewRepositories.join(', ')+'; kullanıcı doğrudan /site-preview <depo> <tam SHA> PUBLIC yazabilir. Model araç çağrısıyla veya kullanıcı adına bu komutu çalıştıramaz.':'yapılandırılmamış; yayın iddia etme.') + '\nKalıcı site yayını: '+(snapshot.github.staticLiveRepositories?.length?'yapılandırılmış hedefler '+snapshot.github.staticLiveRepositories.join(', ')+'; yalnız sahibi /site-live-status <depo> ve inceleme sonrası /site-publish <depo> <tam main SHA> <mevcut sürüm veya EMPTY> PUBLIC komutunu kullanabilir.':'etkin değil; kalıcı yayın iddia etme.'), ''
    ] : []),
    '**Bu oturumda aktif olmayan araçlar:** ' + (snapshot.unavailableTools.map(item => item.name + ' (' + ({ unavailable: 'bağlantı/servis hazır değil', not_authorized: 'bu ajan için yetkili değil', approval_required: 'izin gerekli', available: 'aktif' }[item.state]) + ')').join(', ') || 'yok'),
    '',
    'Bunlar sunucu tarafından doğrulanan oturum bilgileridir. Araç çağrıları sınırsız değildir; görev daha erken bitebilir veya bağlantı, kota ve zaman aşımı nedeniyle kesilebilir. Aktif araçların her işlemi için gerekli izinler geçerlidir.'
  ];
  return lines.join('\n');
}
