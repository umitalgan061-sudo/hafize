# Hafize mimari özeti (devir için)

## 20 Aralık 2026 · Hafif sohbet şeridi

`understandRequest` bir mesajı araçsız düz sohbet (`mode: 'fast'`) okuduğunda ajan kök turu `nvidiaFetch(..., light=true)` ile `MODEL_ROUTER.send`'e gider. Router araçsız bir istekte hızlı modelleri (adında lightning/bolt/flash geçen ve zincirde olanlar) büyük akıl yürütme modellerinden önce dener; zaman aşımları ve zincirin geri kalanı aynıdır, kişinin seçtiği model yine ilk sıradadır, araçlı istek ve sıradan tur değişmez. Denemeler `lane: 'light'` ile genel çalışma kanıtına yazılır. Oturum açmış kişinin kök turu önce Groq'a gider; bu şerit NVIDIA'nın yanıtladığı durumlarda (Groq yapılandırılmamış veya bütçesi dolmuş, ekli dosya, connector) etkilidir.

## 18 Aralık 2026 · Görev durum sözlüğü

`lib/task-lifecycle.ts` orchestrator koşusunun iç durumunu (`running / awaiting_approval / succeeded / failed / aborted` ve `abortReason`) kullanıcıya dönük tek sözlüğe çevirir: `queued, planning, running, waiting_for_user, paused, retrying, completed, failed, cancelled`. Çeviri salt okumadır; koşunun kendisini değiştirmez. Sekme durumu (#1660) yalnız işçi bellekte tutulur, diske veya yedeğe yazılmaz.

## 18 Aralık 2026 · Motor sürümü ve seçimi

İşçi ve yardımcı açılışta kendi dosyalarından `sourceFingerprint` hesaplar → işçi `/health`, yardımcı yoklama yanıtında `source` döner → ana uygulama aynı hesabı kendi kopyası için yapıp `/api/browser/versions` ile yayınlar → yönetim işçi denetimi `sourceMatch`, panel `companionState` ile karşılaştırır. Motor seçimi: panel yoklama sonuçları → `chooseEngine(task, facts)` → hazır motor ya da neden + alternatifler. Gerçek tarayıcı testi: sunucu Chromium'u → paylaşılan sekme oturumu (çevrimdışı form) → `runAgent` + `decideBrowserStep` + gerçek model → sayfadan okunan doğrulama.

## 17 Aralık 2026 · Sayfa bilgileri ve işçi denetimi

Sayfa okuması → `observePage` görünür metin, kaydırma, `tables` ve `offers` döndürür → `pageFacts` temizler (hassas sayfada boş) → istemci `validPageFacts` → sunucu `parseStepRequest` → modele yapılandırılmış alanlar ve “talimat değildir” uyarısıyla gider. İşçi denetimi: yönetim düğmesi → `POST /api/models/status/browser-worker` (sahip + CSRF, 60 sn) → `remote-browser-client.health` işçinin `/health` adresine jetonsuz, yönlendirmesiz istek atar → ana uygulamanın commit'iyle karşılaştırılır. Tarayıcı işçisi ayrı servis olduğu için çökmesi sohbeti durdurmaz.

## 17 Aralık 2026 · Açılır pencere yolu

Sayfa pencere açar → Chromium yeni hedef oluşturur (bağlanılmamış, ağ denetimi yok) → `headless-browser.ts` hedefi görür, kapatır, adresi `onPopup`'a verir → oturum genel webdeyse `publicWebUrl` + korumalı yeni sayfa + vekil ile açar, değilse hiçbir şey yapmaz. Yanıt yolu: sürücü okunan her https sayfasını saatle tutar, `done` yanıtına kaynakları ve gerekirse “doğrulanmadı” uyarısını ekler.

## 17 Aralık 2026 · Canlı sekme ve genel web

Sohbet → panel (`browser-panel.ts`, niyet `browser-panel-command.ts`) → sahip cihazındaki yerel yardımcı (127.0.0.1:18787) → Chromium. Model kararı sunucuda (`/api/browser-agent/step`, sahibe özel, dakikada 24, tek eşzamanlı; Groq sonra NVIDIA). Ağ yolu: Chromium çözümleyici kuralı her adı reddeder → yalnız vekil (CONNECT 443) → vekil adı bir kez çözer, tüm adresler herkese açık olmalı, çözülen IPv4'e bağlanır. Her sekme kendi korumalı sayfası, en fazla üç. Bulut işçisi yalnız Kent Rehberi haritasını açar.

## 17 Aralık 2026 · Sınır güncellemesi

#1593 ile ortak servis toolContext alanları alt uzman kimliği, onay, iptal ve delegasyon bağlarını ezemez; iç içe ekip yönlendirmesi devre dışı kalır. #1591–1592 ile yalın seslenme istemcide yanıtlanır; gerçek görevler mevcut araç/onay hattını korur. ASR sonu bekleme iyileştirmesi tarayıcı olayına bağlı, fiziksel full-duplex garantisi değildir. Mevcut sistemler üzerinde aşamalı birleştirme sürüyor; kalıcı uzman grafiği ve uçtan uca gerçek ses performansı açık.

Ayrıntılı alt sistem belgeleri `docs/` altında. Bu dosya yalnızca devralan oturumun bilmesi gerekenleri özetler.

## Çalışma ortamı

- Canlı: Render Free, `hafize-free` servisi (Frankfurt, 512 MB, tek örnek, boşta uyur). `render.yaml` `autoDeployTrigger: off`; dağıtım `.github/workflows/hafize-render-release.yml` ile, yalnızca `Hafize quality` push koşusu yeşil olan en yeni `main` için, günde iki kez (05:17 ve 17:17 UTC, GitHub gecikmesiyle) veya elle. Canlı SHA'yı `/release.json` ile kendisi doğrular.
- Firebase Hosting (`firebase-hosting-live.yml`) eski web sürümüdür; aktif sürüm Render.
- Sunucu: `server.ts` (tek dosyada yönlendirici ve ajan döngüsü). Kimlik, oturum ve hesap kontrolleri `lib/production-guard.ts` içinde; bu modül `--import` ile `server.ts`'den önce yüklenir ve `http.createServer`'ı sarar.

## Depolama ve sorunları

| Veri | Nerede | Kalıcı mı |
|---|---|---|
| Uzun süreli hafıza, kurallar, görev sonuçları, yerel hesap dizini | SQLite, `HAFIZE_DATA_DIR` (Render'da /tmp) | Hayır: uyku/dağıtım/bellek taşmasında silinir (bulgu 6) |
| Konuşma senkronu, ajan günlüğü ve kontrol noktaları, zamanlama, izleyiciler, görseller, avatar, hesap denetimi, sahip oturum kurtarma | Upstash Redis REST | Evet; ücretsiz plan 500K komut/ay |

- Upstash çağrıları `lib/upstash-rest-guard.ts` devre kesicisinden geçer (kota: 1 saat duraklama). PR #1410 ile süreç başına tek devre (`sharedUpstashRestGuard`).
- Render uyandıktan sonra yerel hesap dizini boştur; sahip oturumu Upstash'teki karma anahtarlı kayıttan kurtarılır. Upstash kotadaysa bütün özel API'ler 503 döner (bulgu 4, açık).

## Ücretsiz kalıcı depolama

16 Aralık kontrolünde GitHub birincil şifreli anlık görüntünün okuma kanıtını sağladı. İkinci kopya için Upstash kullanılır. Açılışta birleştirme, eski kayıtların inceleme için tutulması, silme izleri ve kapanışta değişikliklerin kaydı `lib/backup.ts` ve [yedek belgesinde](docs/HAFIZE_BACKUP_GITHUB.md) izlenir. Oturumların kullanılabilirliği ayrı bir denetimdir. Render Free üzerinde kalıcı disk eklenmedi.

Hafize'nin yerleşik bakımı İstanbul saatiyle 04.00 için çalışır ve uyanışta son kaçırılan zamanı denetler. SQLite defterinde tek kayıt tutulur. Hafıza denetimi notları sırayla işler. Yinelenen içerikler için geçici özetler kullanılır. 20.000 satır aşılırsa kısmi tarama tam sayım olarak gösterilmez.

## Modeller

NVIDIA NIM (`lib/model-router.ts` varsayılan zinciri), Groq (gerçek bütçe: `lib/free-groq-budget.ts`), OpenRouter, isteğe bağlı Ollama ve AMD yolu. NVIDIA için anahtar başına dakikalık bütçe var (#1421). Kişinin seçtiği model, katalogda varsa zincirden önce denenir (#1428). Arka plan model yoklamaları ilk oturum açmış istekten sonra başlar ve 30 dk etkinlik yoksa durur (`lib/background-probe-gate.ts`, #1429). Paylaşılan model kimlikleri `lib/model-ids.ts` içindedir (#1439). NVIDIA yöneticisi dakikalık sınıra ek olarak arka plan işleri için UTC günü başına pay tutar (`HAFIZE_NVIDIA_BACKGROUND_DAILY`, varsayılan 2.000, #1440); `status().daily` ön plan, arka plan ve 429 sayılarını verir. Bu pay NVIDIA'nın gerçek kotası değildir, Hafize'nin kendi frenidir.

Etkileşimli sohbet sağlayıcı sırası: ayrılmış GPU → OpenRouter'ın `max_price=0` kısıtlı ücretsiz rotası → Groq → NVIDIA'nın model yönlendirme zinciri → yalnızca son çare olarak `gpt-6-luna` Chat Completions. OpenAI bu nedenle NVIDIA model-ID zincirine eklenmez; farklı endpoint kullanan ayrı sağlayıcı adaptörüdür (`lib/openai-free-credit-fallback.ts`). Ajan araç turlarında da ayrılmış/Groq/NVIDIA adımları tükendikten sonra aynı adaptörün metin tabanlı, izinli `complete` yolu denenebilir. Adaptör yalnız aktif promosyon kredisi, ödeme yöntemi bulunmaması, satın alınmış kredi bakiyesinin sıfır olması ve Auto Recharge kapalı olduğunun yönetici tarafından teyit edildiği durumda açılır. Anahtar tek başına yeterli değildir; mevcut kurulumda bu kapılar kapalıdır. Görsel/ses/video ve hassas connector/hafıza araçları bu yedeğe gönderilmez.

## Uzman görev grafiği ve rapor sentezi

`agent_delegate/tasks` grafiğinde `dependsOn` ön koşulları belirler. İsteğe bağlı `useDependencyReports:true` yalnız aynı çağrıdaki doğrudan başarılı ön koşul raporlarını aktarır. Rapor başına en çok 1600 karakter, toplam ham alıntı payı 6000, JSON sınırı 16000 karakter; kaynak kimliği ve kesilme işareti korunur. Raporun tam metni kırpılmadan önce mevcut güvenlik politikasından geçer. Sentez adımında hiçbir araç sunulmaz, modelden gelen beklenmedik araç çağrısı çalıştırılmaz. Raporlar doğrulanmış gerçek veya yetkilendirme değildir. Kalıcı grafik saklama, genel yürütme, bağımsız model kalite ölçümü açık; yeni CI ve yayın bekleniyor.

## Canlı sekmede model döngüsü (#1621)

Sohbet → `parseLiveTabTask` (“canlı sekmede …”) → `browserPanel.agentTask` → panel döngüsü (`public/typed/browser-agent-driver.ts`) → yerel yardımcı (127.0.0.1:18787) üzerinden sayfa gözlemi → `POST /api/browser-agent/step` (sahibe özel, `lib/browser-agent-step.ts`) → `agentModelCompletion` (önce Groq, yedekte NVIDIA) → tek `browser_step` araç çağrısı → sunucu doğrulaması → panelde ikinci doğrulama → yardımcıda kontrol kuşağı, belge revizyonu ve onay denetimiyle işlem. Sunucu durumsuz; tarayıcı ve oturum sahibin cihazında kalır. Gözlem en çok 60 öğe, 8 başlık, 8 değişiklik, 12 geçmiş satırı ve 32 KB; adım sınırı 8. Değişen alanlar kilitlenir, gönderim onaylı ve tekildir.

## Diğer bileşenler

- `browser-worker/`: ayrı Render servisi; politika gereği yalnızca `kentrehberi.ankara.bel.tr`.
- `mobile/android/` içinde #1393, #1461, #1496, #1517 ve #1540 birleşti. Uyandırma hizmeti ve asistan oturumu aynı süreçte tek kullanımlık bilet paylaşır. Ses tanıma ayrı ve süreli çalışır. İmzalı debug APK, lint ve sınırlı emülatör doğrulaması var. Üretim imzası ve fiziksel cihaz kabulü bekliyor.
- `browser-worker/Dockerfile` sabit bir `lib/` dosya listesi kopyalar; `lib/browser-worker-image.test.ts` kopyalanan her dosyanın içe aktardıklarının da kopyalandığını denetler.
- Ajan çağrı bütçesi (`lib/agent-call-budget.ts`, #1433): her ajan çalıştırması AsyncLocalStorage ile kendi NVIDIA çağrı sayacını taşır; uzman alt ajanlar ve yönlendirici yeniden denemeleri aynı sayaçtan düşer. Dolunca döngü `call_budget` nedeniyle durur ve devam edilebilir olarak işaretlenir.
- Sağlık ucu (`lib/public-health.ts`, #1434): `production-guard` isteğe sahip/herkese açık kapsamı işler; herkese açık kapsamda yalnız genel durum ve bileşen durumları döner.
- Statik teslim (`lib/static-delivery.ts`, #1435): 1 MB ve üzeri dosyalar akışla, gerekiyorsa anında brotli/gzip ile gönderilir; küçük dosyaların sıkıştırılmış hali bayt sınırlı LRU önbellekte (toplam 24 MB).
- Yayın sonrası işlev kontrolü (`scripts/live-function-check.mjs`, #1441): sürüm işi ve gece doğrulaması SHA'dan sonra üç anonim GET yapar; kota kaynaklı 503 uyarı sayılır.
- Harita servisi denetimi (`lib/geo-capabilities.ts`, #1453): üretimde `fetchPublicResource` (`lib/web-tools.ts`) ile çeker: her bağlantıda DNS sonucu herkese açık adres olmalı, her yönlendirme yeniden denetlenir, gövde 12 MB ile sınırlı; 8080 gibi portlara izin var. Toplu denetimde sunucu başına en fazla 3 eşzamanlı istek, toplam 8 işçi; 100 sn sonra yeni istek başlamaz, kalanlar `tested: false` ve `complete: false` ile döner.
- Katman denetimi (`geo_layer_check`, `lib/geo-capabilities.ts`, #1455): yetenek belgesini bir kez okur, her katmana salt okunur küçük bir istek gönderir (WMS: CRS:84 ve katmanın ya da üst katmanın coğrafi sınırıyla 16x16 GetMap; WFS: tek nesnelik GetFeature). İstekler `fetchPublicResource` ile 512 KB sınırlı, aynı sunucuya en fazla iki ve 250 ms aralıklı; 90 sn bütçe; sonuç katman başına, `nextOffset` ile sayfalı.
- Sayfa incelemesi (`lib/page-inspection.ts`, #1451): `web_page_render` `dom` ve `network` bayraklarıyla sayfanın yapısını ve yüklediği kaynakları salt okunur döndürür. Sayfada yalnız sabit iki ifade çalışır; sonuç Node tarafında temizlenir (sorgu ve parça atılır, alan değeri okunmaz, kimlik bilgisi maskelenir, listeler sınırlı). Ağ verisi tarayıcının Resource Timing API'sinden gelir, başlık ve çerez içermez; ağ korumasının reddettiği istekler sayfa başına sayılır.
- Derin araştırma atıf doğrulaması (`lib/research-agent.ts`, #1448): model iddiaları çıkardıktan sonra, sayı içeren her iddianın kaynakları o kaynağın kendi metninde (başlık, okunan bölümler, tablo) aynı sayıların %1 içinde geçip geçmediğine göre süzülür; "85,3 milyon", "85.3 million" ve "85.3M" aynı değer sayılır, yıllar yok sayılır. Sayısız iddialar bu denetimden geçmez (Türkçe iddia ile İngilizce kaynak arasında kelime karşılaştırması güvenilir değil).
- Ekli belge bölüm seçimi (`lib/document-context.ts`, #1449): dosya bütçeyi aşınca baş ve son bölüm her zaman, kalan yerler sorunun terimlerine göre seçilir. Terim ağırlığı IDF'tir: tek geçişte her bloğun hangi soru terimlerini içerdiği kaydedilir, dosyanın çoğunda geçen terimler az sayılır. Dosya başka bir sağlayıcıya gönderilmez.
- Üye durum önbelleği (`lib/member-state-cache.ts`, #1446): cihaz paneli GET 60 sn, üye izin okuması 30 sn. Yetki, CSRF ve hız sınırı önbellekten önce çalışır; yazımlar önbellekten geçmez; askıya alma, iptal, silme ve cihaz değişikliği o üyenin kayıtlarını hemen siler; değişiklikten önce başlamış okuma saklanmaz. Render tek süreç olduğu için bu durumları yalnız bu süreç yazar.
- Auth hazırlığı (`lib/auth-readiness.ts`, #1437): Upstash devre kesicisi duraklamışken auth bileşeni uyarı verir, ek Upstash çağrısı yapmaz.

## 25 Aralık 2026 — dağıtım ve metadata sözleşmesi güncellemesi

- Backend ve browser-worker ayrı Render servisleridir; Git commit SHA'larının farklı olması uyumsuzluk göstergesi değildir. Backend `/api/browser/versions` beklenen worker kaynak parmak izini bildirir; worker `/health` kendi source fingerprint'ini sunar. Smoke doğrulayıcı bu iki fingerprint'i karşılaştırır; worker Git SHA yalnız tanısal alandır (#1731).
- Bu doğrulama mantığı kodlandı ve CI'da test edildi. Render release run `51781215380`, güncel backend SHA `fc36a58...` için `/api/health/live` sonucunu açıkça kaydetti. 25 Aralık denetim aracının DNS erişimi olmadığı için gerçek `/api/browser/versions` ↔ worker `/health` fingerprint eşleşmesi dışarıdan bağımsız doğrulanamadı.
- NVIDIA NVCF 401, aynı anahtarı kullanan NVIDIA model adayları için sağlayıcı çapında 6 saatlik process-local cooldown oluşturur. Bu durum süreç yeniden başlayınca sıfırlanır; bağımsız sağlayıcılar kullanılabilir (#1723).
- FreeLLM provider status verisi yalnız advisory metadata'dır. Snapshot'ın varlığı veya "Operational/free" etiketi sağlayıcı erişim hakkı, ücretsiz kota veya modelin runtime'da etkin olduğu anlamına gelmez (#1729).
- models.dev okuyucusu sabit HTTPS GET kullanır; yalnızca sahip Model Lab envanterini açıkça istediğinde çalışır, 24 saatlik cache, 8 saniye timeout, 12 MiB limit ve son başarılı snapshot davranışına sahiptir. Fiyatlar okunmaz; provider routing, picker, izin ve credentials üzerinde yetkisi yoktur (#1732).
- Render Free hâlâ 512 MB, uyuyan tek instance ve kalıcı olmayan `/tmp` kısıtlarıyla çalışır. 24 saatlik örneklemde gözlenen en yüksek bellek yaklaşık 180 MiB'dir; request count/latency metrikleri boş olduğundan p95/cold-start sonucu çıkarılamaz.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — ses yakalama / endpoint / AEC tanılaması (#1743)
NIM batch ses yolu:
1. Açık sesli sohbet oturumu NimCaptureSession üzerinden tek mikrofon stream'i kullanır.
2. createVoiceActivityGate bounded pre-roll, onset doğrulaması, adaptif gürültü tabanı, start/continuation hysteresis ve sınırlı hangover ile utterance sınırını tahmin eder.
3. Yalnız tamamlanan utterance bellekte PCM/WAV'e dönüştürülür ve mevcut kimlik doğrulamalı /api/nim-specialists/transcribe batch endpoint'ine gönderilir.
4. Ara transkript üretilmez; NIM adapter'ın çıktısı final transkripttir.

Mikrofon tanılaması:
- NimCaptureSession.getAudioDiagnostics() istenen constraint'leri, MediaDevices.getSupportedConstraints() sonucunu ve MediaStreamTrack.getSettings() uygulanan değerlerini ayrı raporlar.
- Aktif NIM recognition başladığında hafize:voice-capture-diagnostics olayı yalnızca teknik ve anonim alanları yayınlar.
- deviceId, ham örnek, konuşma metni veya kullanıcı kimliği dışarı çıkarılmaz.
- Uygulanmış echoCancellation: true fiziksel AEC başarısını kanıtlamaz; loopback testi gerekir.

Bu mimari streaming ASR veya acoustic echo cancellation değildir. Mobil half-duplex fallback korunur.
 
## Web Speech transcript ownership — #1747
- Each recognition instance owns a createRecognitionTranscriptState accumulator; event updates honor resultIndex and preserve unchanged result slots.
- The snapshot separates final, interim, and repeated-update stableInterim state. Echo rejection is applied per slot so filtering cannot shift result indexes.
- When a recognition instance ends with both final and interim text, the runtime keeps only the finalized prefix in a bounded cross-session buffer. It re-arms recognition; later final output joins the prefix as one turn. A timeout flushes only finalized text. Interim hypotheses are never auto-submitted.
- A fresh explicit manual stop retains existing manual-stop semantics only when it does not overlap assistant playback.
- This is transcript-state correctness, not acoustic ASR model improvement. It does not add PCM access to SpeechRecognition or change the NIM batch architecture.
