# Hafize test matrisi

## 21 Aralık 2026 · OpenAI son çare sağlayıcı kapısı

| Test | Kapsam | Durum |
|---|---|---|
| `lib/openai-free-credit-fallback.test.ts` | Hesap başına ayrı promosyon/faturalama kapısı; `OPENAI_API_KEY2` önceliği ve `OPENAI_API_KEY` yedeği; 429 ve kredi tükenmesinde hesaplar arası geri dönüş; tek başına anahtarın sağlayıcıyı açmaması; akış/araç sözleşmesi; hassas içerik engeli; ortak USD 1 bütçe ve günlük istek freni | Vitest'e eklendi; PR CI bekliyor |
| Canlı OpenAI API isteği | Gerçek kredi tüketimi | Bilerek yapılmadı |
| Render etkinleştirme değişkenleri | $0,00 bakiye ve promosyon teyidi yok | Kapalı bırakıldı |
| Gerçek son sağlayıcı entegrasyonu | Önce ücretsiz ayrılmış/Groq/OpenRouter/NVIDIA yolları, sonra OpenAI | Kod dalında; PR/CI/yayın bekleniyor |

## 20 Aralık 2026 · Türkçe yönlendirme, ikinci tur

| Küme | Sonuç |
|---|---|
| Bağımsız v2 (kilitli, 230) | %91,7 (taze 221: %91,4); hedef %95 tutmadı |
| Geliştirme v2 (343, üç tur) | %100 |
| Eski havuz (525) | %98,5 |
| İstek anlama tr-holdout-5 | main'e göre gerileme yok |

## 20 Aralık 2026 · Türkçe yönlendirme ölçümleri

| Küme | Rol | Sonuç |
|---|---|---|
| `turkish-routing-holdout-v2.json` (230, kilitli) | Bağımsız ölçüm, kaçanlarına bakılmadı | İlk %85,2 → %90,9 (taze 221 cümle %90,5); hedef %95 tutmadı |
| `turkish-routing-dev-v2.json` (243) | Kural ayarı | %99,6 |
| `turkish-routing-pool.json` (525) | Eski havuz, holdout kirlendi | %98,3 |
| `evals/intent/tr-holdout-5` (80) | İstek anlama test kümesi | main dalına göre bir doğru fazla, gerileme yok |

## 20 Aralık 2026 · Ses testleri

| Alan | Test | Durum |
|---|---|---|
| iPhone mikrofon döngüsü | `voice-listening-runtime.test.ts`: gönderimden konuşma bitene kadar mikrofon kapalı, küreye dokunmak açıyor, ses oturumu auto → playback → auto | Geçti |
| Mikrofon bırakma kapısı | `createMicReleaseGate`: sıra korunuyor, en fazla 900 ms, iptal edilen yanıt düşüyor | Geçti |
| Ses öğesi kilidi | `voice-audio-unlock.test.ts`: her dokunuşta yeniden açma, çalarken dokunmama, tam ses | Geçti |
| Yedek ses | `voice-phone.test.ts`: indirilen ses başlamazsa cihaz sesi, yanıt başına bir kez | Geçti |
| Gerçek iPhone hoparlörü | Sahibin cihazında | Bekliyor |

## 19 Aralık 2026 · Sesli sohbet sesi, yönlendirme, Excel'e aktarma, shapefile

| Kanıt türü | Durum |
|---|---|
| Birim, sesli sohbet | Geçti: `public/typed/voice-listening-runtime.test.ts`. iPhone ve Android'de yanıt başlarken tanıyıcı iptal ediliyor, konuşma sürerken yeni tanıyıcı açılmıyor, bitince 650 ms sonra açılıyor; küreye dokunmak dinlemeyi açıyor; sessiz mod uyarısı bir kez. Masaüstünde dinleme konuşma sırasında sürüyor. |
| Fiziksel iPhone'da sesin duyulması | Ölçülmedi; Ümit'in denemesi gerekiyor. |
| Yönlendirme değerlendirmesi | `node scripts/eval-turkish-routing.mjs`: 504/525 → 508/525; ayrık küme %93,8 → %95,7. Düzeltmeler ayrık kümedeki kaçanlara bakılarak yapıldığı için bu küme artık bağımsız değil; %95 hedefi için yeni kilitli küme gerekli. |
| Birim, Excel'e aktarma | Geçti: `public/typed/page-facts-export.test.ts` (dosya `xlsxToText` ile geri okunuyor). Gerçek canlı sekmede denenmedi. |
| Birim, shapefile | Geçti: `public/typed/shapefile-text.test.ts`, pyshp ile yazılmış gerçek dosya (Windows-1254 ve UTF-8). |

## 18 Aralık 2026 · Yeni dosya biçimleri ve coğrafi hesap

| Kanıt türü | Durum |
|---|---|
| Birim, dosya biçimleri | Geçti: `public/typed/pptx-write.test.ts`, `lib/text-artifacts.test.ts`, `lib/pdf-write.test.ts` (metin pdfjs ile geri okunuyor), `lib/geo-artifacts.test.ts`, `lib/hafize-db.test.ts` (üç geçiş satırları değiştirmeden kopyalıyor). |
| Dış başvuru, koordinat | Geçti: `lib/geo-compute.test.ts` pyproj/PROJ değerleriyle; dönüşüm milimetre, mesafe santimetre, alan 1e-7 göreli fark içinde. |
| Dış başvuru, QR | Geçti: iki kod OpenCV QRCodeDetector ile çözüldü, Türkçe metin birebir döndü; görüntü hash'leri testte sabit. |
| Gerçek model ile araç seçimi | Ölçülmedi; modelin bu araçları doğru isteklerde seçtiği sahibin oturumunda denenmedi. |
| Fiziksel cihaz | Ölçülmedi |

## 18 Aralık 2026 · Tek görev kartı ve üretilen dosya süresi

| Kanıt türü | Durum |
|---|---|
| Birim, sentetik görev (üretim verisi yok) | Geçti: `lib/task-card.test.ts`. Süreç adım ortasında durunca kart "Çalışıyor" göstermiyor, etkin adım boş, Duraklat/İptal yok; salt okunur görevde yalnız Sürdür. Yeniden başlatmadan sonra onay bekleyen adım kendiliğinden çalışmıyor, yeniden onay soruluyor (reddedince atlanıyor). Sonucu bilinmeyen dış işlem bir kez çalışıyor, tekrarlanmıyor. Kaynaklar yalnız başarılı adımların okuduğu sayfalar, oturum parametresiz; dosya yalnız sunucunun verdiği `/api/files/file_…` bağlantısı. |
| Birim, dosya süresi | Geçti: `lib/artifact-store.test.ts`. 24 saat eksi 1 ms'de indirilebilir, 24 saatte silinir; süresi dolmuş kayıt temizlenmeden önce de verilmez; dolu sahip yeniden dosya üretebilir. Biçim, bayt, başka sahip ve indirme testleri ayrı ve geçiyor. |
| Gerçek tarayıcıda kart görünümü (masaüstü/mobil) | Ölçülmedi |
| Fiziksel cihaz | Ölçülmedi |

## 18 Aralık 2026 · Otel araştırması yolu (sabit sayfalarla)

| Kanıt türü | Durum |
|---|---|
| Birim (sabit sayfa, betikli karar) | Geçti: `lib/browser-hotel-research.test.ts`. Sahibin cümlesinde tarih, kişi ve para birimi yok; Hafize hiçbir sayfaya dokunmadan bunları soruyor. Yanıttan sonra iki sekme, her fiyat için sayfa ve okuma tarihi/saati; okunmayan fiyat "doğrulanamadı". Kontrolü devralıp geri verince okunmuş sayfalar korunuyor. Oturum parametreleri (sid, token, sessionId…) sonuçta görünmüyor; parola veya kart isteyen sayfa kaynak olarak tutulmuyor. |
| Gerçek Chromium (sabit sayfa) | Henüz yok |
| Gerçek model ve gerçek sağlayıcı | Sahibin oturumu gerekiyor; ölçülmedi |
| Fiziksel cihaz | Ölçülmedi |

## 18 Aralık 2026 · Türkçe canlı sekme komutları (Paket 2)

| Komut | Yol | Kanıt | Tür |
|---|---|---|---|
| Google'ı aç. | site açma | `browser-panel-command.test.ts` | birim |
| Biraz aşağı kaydır. / Diğer sekmeye geç. / Önceki sekmeye dön. | modelsiz sabit hareket | `tests/real-browser/general-web.mjs` | gerçek Chromium + gerçek internet |
| İkinci sonucu aç. / Bu sayfadaki tabloyu incele. / Bu sayfada ne anlatılıyor? / Şu an hangi sayfadayız? / Formu doldur ama göndermeden önce bana göster. | açık sayfa, model adımı | yönlendirme birim testi; gönderim onayı `panel-agent.mjs` (betikli politika) | birim + gerçek Chromium (model yok) |
| Üç farklı kaynaktan araştır. / En uygun seçenekleri karşılaştır. | web / site | yönlendirme birim testi | birim; sonuç kalitesi ölçülmedi |
| Çalışmayı durdur. / Kaldığın yerden devam et. | canlı sekme yanıtı | birim | birim |
| Buradaki bilgileri Excel'e aktar. | yok | — | Henüz geliştirilmedi |

## 18 Aralık 2026 · Sekme durumu ve Türkçe yönlendirme havuzu

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Sekme değişiminde durum koruma | `tests/real-browser/tab-state.mjs` (ubuntu + Windows), `lib/browser-multi-tab.test.ts` 2 durum | gerçek Chromium (Render değil) | Render işçisinde bulut sekmesiyle deneme (sahip) |
| Görev sözlüğü | `lib/task-lifecycle.test.ts`, `lib/orchestrator-control.test.ts` | birim | Arayüzde gösterim |
| Türkçe yönlendirme (15 kategori, 525 cümle) | `lib/turkish-routing-eval.test.ts`: toplam ≥%95, ayrık ≥%93, kategori ≥%85; ölçülen %96 / %93,8 | birim (modelsiz) | Gerçek modelle yanıt doğruluğu ve görev tamamlama |

## 18 Aralık 2026 · Türkçe niyet sınama seti 3

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Türkçe tarayıcı niyeti | `tests/eval/browser-intent-holdout-3.json` 50 cümle: önce %84, sonra %98; dört sette sohbet cümlesi için yanlış açma 0; `browser-panel-command.test.ts` 9 yeni durum | birim (modelsiz) | Gerçek modelin Türkçe yanıt kalitesi (sahip denemesi) |

## 18 Aralık 2026 · Gizli sekme, motor sürümleri ve gerçek tarayıcı görevi

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Gizli sekme yoklaması | `lib/hidden-tab-polling.test.ts` 5 test, `task-notifications.test.ts` gizli sekme bölümü | birim | Render panelinde uyku gözlemi |
| Motor kod özeti | `lib/browser-engine-versions.test.ts` 9 test (CRLF, sıra, Dockerfile kapsamı, sağlık ve yoklama alanı, güncelleme planı) | birim + canlı (`/api/browser/versions`) | İşçi yeniden dağıtımı, yardımcı güncellemesi |
| Gerçek model + gerçek Chromium görevi | `lib/browser-e2e-check.test.ts`: doğru politika 6/6, yanlış şehir yalnız alan ve başlık denetiminde düşüyor | gerçek Chromium + betikli politika (LLM değil), CI | Yönetim düğmesiyle gerçek model sonucu |
| Motor seçimi | `public/typed/engine-manager.test.ts` 8 test | birim | Telefonda ve bilgisayarda panel mesajı gözlemi |
| Yayın kalite kararı | `scripts/render-release-plan.test.mjs` | birim | — |

## 17 Aralık 2026 · Kaynak bütçesi ve kısa ses komutları kabulü

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Gizli sekmede durum sorgusu | `lib/resource-budgets.test.ts` (görünürlük kuralı) | sim | Tarayıcıda arka plan sekmesiyle Render uyku gözlemi |
| Bütçe tablosu | aynı dosya: sekme, adım, sorgu ve işçi süreleri sayfa/sunucu/işçide aynı | sim | — |
| Kısa ses komutları | `public/typed/browser-quick-move.test.ts` 8 test; `general-web.mjs` kaydırma ve sekme geçişi, model çağrısı yasak | sim + Chromium (Linux, Windows) | Cihazda sesle deneme (senaryo 11) |

## 17 Aralık 2026 · Genel web programı: 20 kabul senaryosu

Tür sütunu: **sim** = simülasyon/birim, **mock** = betikli politika veya sahte model, **gerçek model**, **Chromium** = CI'da gerçek Chromium (Linux ve Windows), **cihaz** = fiziksel telefon, **üretim** = canlı Render.

| # | Senaryo | Kanıt | Tür | Durum |
|---|---|---|---|---|
| 1 | Türkçe komutla gerçek site açma | `general-web.mjs` example.org; niyet kümeleri (#1631) | Chromium + mock; sim | Geçti (model olmadan) |
| 2 | Gerçek LLM'in tarayıcı aracını kullanması | Yönetimde “Canlı sekme ajanını sına” (#1624) | gerçek model, tarayıcısız | Açık: sahibin oturumu gerekiyor |
| 3 | Genel web araştırması | `general-web.mjs`, kaynaklı yanıt (#1628) | Chromium + mock | Geçti |
| 4 | Üç sekme | `general-web.mjs` (#1625) | Chromium + mock | Geçti |
| 5 | Sekmeler arası geçiş | `general-web.mjs` (#1625) | Chromium + mock | Geçti |
| 6 | Fiyat ve içerik karşılaştırma | `browser-research-note.test.ts`, `browser-page-facts.test.ts`, tablo ve teklif kontrolü (#1632) | sim + Chromium | Geçti; gerçek mağaza sayfasıyla deneme yok |
| 7 | Dinamik sayfalar | `general-web.mjs` sonradan eklenen tablo ve form | Chromium | Geçti |
| 8 | Kullanıcıya devir | `general-web.mjs` görev ortasında devir (#1634), `panel-handoff.mjs` | Chromium + mock | Geçti |
| 9 | Kontrolü geri alma | aynı test, `userChanges` doğrulaması | Chromium + mock | Geçti |
| 10 | Aynı oturumda devam | aynı test, `performance.timeOrigin` değişmedi | Chromium + mock | Geçti |
| 11 | Ses kontrolü | ses niyeti birim testleri; kısa komutlar modelsiz (#1638) gerçek Chromium'da | sim + Chromium | Açık: cihazda sesle deneme |
| 12 | Yerel yardımcı bağlantı kopması | istemci zaman aşımı ve hata testleri | sim | Gerçek kopma denemesi yok |
| 13 | Bulut işçisi çökmesi | `remote-browser-client.test.ts` (#1635), sohbetin işçiden bağımsızlığı | sim | Üretimde çökme denenmedi (bilerek) |
| 14 | Eski komutların reddi | `BROWSER_CONTROL_CHANGED` (#1634) | Chromium + mock | Geçti |
| 15 | İstem enjeksiyonunun engellenmesi | sayfa metni talimat sayılmıyor; enjeksiyon testleri | sim + Chromium | Geçti; gerçek modelle denenmedi |
| 16 | Özel ağ engeli | `general-web.mjs` 127.0.0.1 ve meta veri erişimi reddi | Chromium | Geçti |
| 17 | Hassas veri koruması | hassas sayfada metin, tablo ve teklif boş (#1632) | sim + Chromium | Geçti |
| 18 | Kota dolu | 429 ve kota hata simülasyonları | sim | Gerçek kota tüketilmedi (bilerek) |
| 19 | Uzun süreli bellek | sürüm iş akışında bellek ölçümü (127–147 MB / 512 MB) | üretim | Kısa ölçüm; uzun koşu yok |
| 20 | Canlı uygulamada gerçek modelle tarayıcı görevi | — | — | Açık: sahibin oturumu ve yerel yardımcı gerekiyor |

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Niyet doğruluğu | `lib/browser-intent-eval.test.ts`: %96,4 / %96,0 / %95,1, yanlış açılış 0 | sim (kör kümeler dahil) | Gerçek kullanıcı cümleleriyle ölçüm |
| Tablo ve teklif | `lib/browser-page-facts.test.ts` 9 test; `general-web.mjs` tam eşleşme | sim + Chromium | Gerçek mağaza sayfası |
| Açılış yeniden denemesi | `lib/headless-browser-retry.test.ts` 2 test | sim | Windows CI'da gözlem |
| İşçi denetimi | `remote-browser-client.test.ts` 3, `runtime-intelligence-display.test.ts` 2 test | sim | Sahibin düğmeye basması, işçinin yeniden dağıtılması |

## 17 Aralık 2026 · Açılır pencere, kaynak ve tam ekran kabulü

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Açılır pencere | `lib/browser-popups.test.ts` 9 test; `general-web.mjs`: yerel sunucuya açılan pencere açılmadı (ulaşan 0), example.org penceresi korumalı ikinci sekme oldu, o sekmede 127.0.0.1 ve meta veri istekleri engellendi | birim + gerçek Chromium + gerçek internet (Linux, Windows) | Sahibin cihazında deneme |
| Kaynaklı yanıt | `lib/browser-research-note.test.ts` 10 test (TR ve EN sayı biçimi, görülmeyen tutar, sayfa okunmadan fiyat); `general-web.mjs` kaynak listesini doğruluyor | birim + gerçek Chromium | Gerçek modelle fiyat araştırması |
| Tam ekran | `panel-handoff.mjs`: 1360×900 pencereyi kaplıyor, 1100×800 oranı ve pencere içinde, Esc oturumu kapatmıyor | gerçek Chromium (Linux, Windows) | Android web görünümünde deneme |

## 17 Aralık 2026 · Genel web ve canlı sekme kabulü

| Alan | Kanıt | Tür | Açık kabul |
|---|---|---|---|
| Adres ve vekil politikası | `lib/browser-general-web.test.ts` 15 test: gerçek TCP vekil, sahte DNS ile loopback, LAN, CGNAT, meta veri, karışık yanıt, IPv6, DNS zaman aşımı | birim + gerçek soket | — |
| Gerçek site | `tests/real-browser/general-web.mjs`: example.com, bağlantı, geri, yerel adrese çözülen ad (localtest.me) reddi, sayfa betiğinden 127.0.0.1 / localhost / 169.254.169.254 / 10.0.0.1 istekleri engellendi, yerel sunucuya ulaşan 0 | betikli politika + gerçek Chromium + gerçek internet, Linux ve Windows | — |
| İkinci sekme | aynı senaryo: ikinci sekmede de aynı engeller, açılamayan sekme geride kalmıyor, Hafize'nin sekme geçişi ve kapatması | gerçek Chromium (#1625) | — |
| Doğal dil yönlendirme | `browser-panel-command.test.ts` 84 test (yazım hatası, bağlam, bilgi sorusu sohbette) | birim | 95% zeka hedefi için bağımsız değerlendirme kümesi |
| Gerçek model | yönetim merkezi düğmesi: dört sabit görev, gerçek model + gerçek doğrulayıcı, tarayıcı yok | gerçek model | Sahibin düğmeye basması; tarayıcıyla uçtan uca gerçek model koşusu |
| Çoklu sekme | `lib/browser-multi-tab.test.ts` 10 test | birim | Sahibin cihazında deneme |

## 17 Aralık 2026 · Word ve kota devamı

- #1614 2541/2541, dört kontrol; gerçek XLSX, sahip kapsamlı HTTP testleri ve SHA-256 geri okuma. Fiziksel Office/gerçek model kabulü açık.
- #1615 2544/2544, dört kontrol; aynı SQLite kota gözlemi, ay geçişi, tutarsız toplamda arka plan kapalı.
- Bu Word paketi gerçek OOXML, başlık, liste, tablo, XML doğrulama, okuyucu round-trip, format ve sahip kapsamlı HTTP indirme; CI ayrı. Görsel, sayfa numarası, PPTX/PDF üretimi ve fiziksel Office kabulü açık.

## 17 Aralık 2026 · Üretkenlik ve kota kabulü

| Alan | Kanıt | Açık kabul |
|---|---|---|
| XLSX | #1612 4/4, 341 dosya / 2534 test; gerçek OOXML, XML doğrulama, ZIP CRC, okuyucu round-trip, formül ve sınır kontrolü | Fiziksel Excel, genel sohbet dosya teslimi, DOCX/PPTX/PDF |
| Görev bütçesi | #1611 tip düzeltmesi ve 4/4, dinamik tamamlanma token sınırı | Kesin toplam token rezervasyonu, araç içi model çağrısı |
| Upstash | #1613 aynı disk SQLite ve ay geçişi testleri, CI ayrı | Tam disk kaybı, uzak işçiler, gerçek sağlayıcı sayacı |
| Ses | #1610 2529/2529, erken ilk parça ve başarısız tur muhasebesi | Fiziksel ilk ses, kesme, gerçek cihaz |




## 17 Aralık 2026 · Acil durdurma ve üretim kabulü

| Alan | Kanıt | Açık kabul |
|---|---|---|
| Yerel latch | #1604 dört CI, 2511/2511, gerçek SQLite dosyasını yeniden açma testi | Fiziksel canlı durdurma |
| Otonom girişler | #1605 dört CI, HTTP start, scoped worker queue-load race | Dışarı gönderilmiş işlemler, ayrı süreçler |
| Bulut latch | #1606 sentetik özel GitHub ref CAS, readback, boş SQLite, erişim kesintisi, eşzamanlı stop/release testleri; CI ayrı | Gerçek özel depo, ilk sahibi onayı, ayrı süreç senkronu, Upstash-only |
| Yayın | Render 556df39, dep-dchohi1ksfps739ud4vg | Yeni main canlı ve işlev kontrolleri |



## 17 Aralık 2026 — Birleşik geliştirme ve üretim kabul matrisi

Kaynak: Ümit'in 22 bölümlük Unified Intelligence programı, 17 bölümlük Real-Time Intelligence programı ve önceki altı paket. Bu tablo önceki ayrıntılı senaryoları silmez. Kanıt kesiti: main `5b3e37d`, [CI 49981823967](https://github.com/umitalgan061-sudo/hafize/actions/runs/49981823967), 339 dosya/2499 test; Render dağıtım kaydı `52c8784` (dep-dchhsdhksfps73966isg). Doğrudan canlı HTTP uçları bu oturumda erişilemedi. 

K = kod var, T = otomatik/sentetik test kanıtı, M = main'e birleşti, L = canlıda, G = gerçek kullanım kabulü. + = belirtilen sınırlı kapsam için kanıt; ~ = kısmi veya önceki belgede kayıtlı; ? = doğrulanmadı; — = yok/uygulanamaz. L ve G birbirinin yerine geçmez; geçmiş belge kanıtı yeni sürümde yeniden ölçüm değildir. Bir satırdaki + tüm programın bittiği anlamına gelmez.

| Bölüm | K | T | M | L | G | Açık kabul ve öncelik |
|---|---|---|---|---|---|---|
| 1 Merkezi geliştirme | + | ~ | + | — | — | Bu matris ve kalıcı belgeler; her yeni pakette kanıt/SHA güncelle. |
| 2 CI ve yayın | + | + | + | ~ | ? | P0 #1591–1593 birleşti; #1594 atomik test fixture düzeltmesi birleşti (9aa4dc0); Windows CDP zaman aşımı kök nedeni açık; korumalı yayın ve SHA doğrulama. |
| 3 Unified Intelligence Core | ~ | ~ | ~ | ~ | ? | P1 mevcut niyet, hafıza, router ve araç bütçesini ortak karar/kanıt akışında test et; yeni paralel motor yazma. |
| 4 Türkçe genelleme | + | ~ | + | ~ | ? | 497 senaryo, son belgeli bağımsız 68/80 (%85); yeni ölçüm, 1000 senaryo hedefi, yanlış araç/mutasyon oranı ve %95 bağımsız hedef açık. |
| 5 Otonom görev yürütme | ~ | ~ | ~ | ~ | ? | P1 orchestrator/checkpoint mevcut; gerçek uzun görev, idempotency ve kesintide kalıcı grafik kabulü açık. |
| 6 Task Workspace | + | + | + | ~ | ? | #1573/74/81 kontrol ve ilerleme; gerçek uzun göreve yeni talimat ve Render kesintisi doğrulanacak. |
| 7 Uzman ve model işbirliği | + | + | + | ~ | ? | #1593 zorunlu nested simülasyon ve sınırları; kalıcı uzman grafiği ve gerçek model kalitesi ayrı açık. |
| 8 Artifact Engine | ~ | ? | ~ | ? | ? | P1 her istenen formatı gerçek dosya, imza/biçim, içerik, güvenli indirme ve boyut sınırıyla ayrı kanıtla. |
| 9 Connector Engine | ~ | ~ | ~ | ~ | ? | P1 mevcut OAuth ve izinler; her bağlayıcı için erişim/okuma/yazma/kanıt durumu. Desteklenmeyenleri hazır gösterme. |
| 10 Personal Context | + | ~ | + | ~ | ? | SQLite/şifreli yedek, hibrit arama; çelişkili bilgi ve hesap izolasyonu, yeni gerçek kullanıcı kabulü. |
| 11 Deep Research | + | ~ | + | ~ | ? | Sayısal iddia, kopya kaynak grubu; gerçek çok kaynaklı PDF/tablo araştırması ve dosya çıktısı. |
| 12 Browser/Computer Use | + | + | + | ~ | ? | #1580 gerçek Chromium 16/16 Linux + 16/16 Windows tarihsel kanıtı; izinli Windows cihazda gerçek görev ayrı. |
| 13 Real-Time Voice | + | + | + | ? | ? | P0 #1591–1592 merge; 100 çeşitli ses senaryosu, gecikme aşamaları, p50/p95, 500 ms / 1–2 sn hedefleri; fiziksel iOS/Android ayrı. |
| 14 Proactive Intelligence | + | ~ | + | ~ | ? | Tıklanabilir koşullu izleme ve düzenleme var; yeni örnekler gerçek görev kaydı/bildirim ile kabul. |
| 15 Bakım/zamanlama | + | ~ | + | ~ | ~ | #36 GitHub cron gecikmesi, 04:00 kesin garanti yok; telafi, kilit, bütçe ve gerçek başlangıç kaydı. |
| 16 Native Android | + | ~ | + | — | ? | Debug APK/emülatör tarihsel kanıt; #39 izinli uyandırma verisi, fiziksel test, üretim imzası ayrı. |
| 17 Self-Improvement | + | ~ | + | ~ | ? | #1582 kontrollü öğrenme; gerçek onaylı örnekten PR/CI/kabul zinciri; yetki ve kural dosyası sabit. |
| 18 Yönetim merkezi | + | ~ | + | ~ | ? | Benchmark 2.0 ve ölçülen değerler; ses aşamaları ve eksik gerçek metrikler ayrı gösterilecek. |
| 19 Performans/güvenlik | ~ | ~ | ~ | ~ | ? | P0 512 MB, Upstash kota ve 1 Ocak güvenli birleştirme; yük, veri izolasyonu, SSRF/XSS/CSRF ve izin testleri. |
| 20 Intelligence Benchmark | + | ~ | + | ~ | ? | 19 alan Benchmark 2.0 tarihsel kanıtı; yeni bağımsız görev ve fiziksel/gerçek model katmanları, 4.0 hedefi açık. |
| 21 Bağımsız eksiklik keşfi | + | ~ | ~ | — | — | Kök nedeni doğrulanan küçük güvenli paketler, ör. #1594; yapay satır/özellik hacmi yok. |
| 22 Uygulama/yayın | + | + | + | ~ | ? | Her PR dört zorunlu kontrol; Render yalnız korumalı workflow. Son canlı commit ile fark kapanmadı. |

Takip: #1594 dört zorunlu PR kontrolü başarılı (CI 49981940231, 2499/2499), 9aa4dc0 ile merge edildi; bu kesit yalnız test dosyası değişikliğidir.

Bağımsız ilerlemeyi durdurmayan kullanıcı müdahalesi: NVIDIA laboratuvarı (sorun 38), izinli Hey Hafize ses verisi ve fiziksel cihaz (sorun 39). Gerçek performans/veri ölçülmeden sonuç veya sağlayıcı sırası değiştirilmez.



## 16 Aralık 2026

- #1549 CI: [2343/2343, dört zorunlu kontrol](https://github.com/umitalgan061-sudo/hafize/actions/runs/49744646651). Takip paketi `agent-cognitive-benchmark.test.ts`: doğrudan rapor seçimi, boyut ve kaynak etiketi, geçersiz mod, güvenlik denetimi kırpmadan önce, gerçek uzman çalıştırıcısında araçsız sentez ve sentetik modelin beklenmeyen araç çağrısının engellenmesi. Yeni CI bekleniyor.

- #1548 CI: [2.338/2.338, 325 dosya ve dört zorunlu kontrol](https://github.com/umitalgan061-sudo/hafize/actions/runs/49742585023). Takip grafiği kabul senaryoları: `agent-cognitive-benchmark.test.ts` içinde bağımlılık sırası, geçersiz grafik, zincirleme bloklama, iptal ve mevcut araç sınırı. Sentetik sağlayıcı, canlı model kalitesi ölçümü değil; yeni CI bekleniyor.

- Takip paketi (CI bekliyor): `agent-call-budget.test.ts` eşzamanlı uzmanlar için kesin sınırı; `model-router.test.ts` fallback ve uyumluluk tekrarında aynı sınırı; `upstream-circuit-breaker.test.ts` nötr yarı açık kontrolün serbest bırakılmasını ve eski kontrolün yeni kilidi açmamasını sınar. Gerçek NVIDIA çağrısı yapılmadan çalışır.

| Alan | Ortam | Kanıt |
|---|---|---|
| Tam regresyon | GitHub Actions, `5d91638` | [2.316/2.316, Node 24, Node 26 ve Windows Chromium](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732861526) |
| Android | Yerel ve CI | 33 yerel birim testi, lint, debug APK. API 30 emülatöründe uygulamadan çıkış, bildirimden durdurma ve ekran kapanışı. Ses eşleştirme için fiziksel kabul açık |
| Sesli web | Chromium | Derleme ardından `node scripts/test-voice-wake-browser.mjs`. Yapay mikrofon olayı, gerçek DOM. Otomatik gönderim yok |
| Yedek, bakım, zamanlama | Bellek içi SQLite, yalıtılmış sağlayıcılar | Seçili 19 dosyada 120 test. Kesintide birleştirme, silme izleri, zaman sınırı, eksik sağlık verisi ve kayıt karşılığının sınanması |
| Çalışan hizmet | Render | 16 Aralık 04.00 uygulama olayı ve 45 uzman. [Deneme sınırları](docs/HAFIZE_DEVIR_2026-12-16.md) |

### Genelleme ve yetenek tamamlama programı: gereksinim denetimi (16 Aralık 2026)

16 Aralık 14.02 programının 11 bölümü. "Canlıda" = Render sürüm işi yayını ve gerçek işlev kontrolünü doğruladı. "Birleşti" = `main`'de, çalışma zamanını değiştirmediği için yayın gerekmedi.

| Bölüm | İş | Kanıt | Durum |
|---|---|---|---|
| 1. Türkçe genelleme | #1577, #1578, #1586 | 497 senaryo: eğitim 160, geliştirme 257, mühürlü test 80 (`evals/intent/splits.json`). Mühürlü test kurallardan önce yazıldı: eski `main` 63/80, yeni 68/80 (%85). Önceki test kümesi `tr-holdout-4` 42/58 iken artık geliştirme kümesi ve 58/58 | Kısmen. %95 hedefine ulaşılmadı; kalan 12 hata README'de listeli |
| 2. Hibrit niyet | #1578 | `scripts/test-light-turn.mjs`: selamlaşma ve tek sorguda ek model çağrısı yok; anlama önce kural, normalleştirme ve benzerlikle yerelde | Canlıda |
| 3. Benchmark 2.0 | #1583, #1585 | 19 alan; başarı, süre, model çağrısı, hata türü. Model, deterministik, simülasyon ve gerçek kullanım katmanları ayrı. Yönetim merkezinde gerçek kullanım tablosu ilk yanıt p50/p95 ve model çağrısıyla | Canlıda |
| 4. Dinamik araç bütçesi | #1576, #1579 | `scripts/test-adaptive-rounds.mjs`: hızlı mod 3, standart 8 tur; ilerleme sürdükçe bütçe büyür | Canlıda |
| 5. NVIDIA gerçek model değerlendirmesi | #1585 | Gerçek kullanımda ilk yanıt süresi ve tur başına model çağrısı ölçülüyor. Modeller arası karşılaştırma için anahtar yalnız Render'da; sahibin Ayarlar'daki NVIDIA Model Laboratuvarı çalıştırması gerekiyor. Model sıralaması değiştirilmedi | Engel: sahibin laboratuvar çalıştırması (bilinen sorun 38) |
| 6. Gerçek tarayıcı testleri | #1580 | `hafize-real-browser.yml`: gerçek Chromium, Linux 16/16, Windows 16/16; yerel test sunucusu, sahte testlerden ayrı iş akışı | Birleşti |
| 7. Hey Hafize uyanma modeli | #1584 | `mobile/wake-model/`: izin, lisans ve konuşmacı ayrımı denetimi, eğitim, int8, altın dosya; Android `TrainedKeywordTest` 4/4. Sentetik model `"ready": false` | Engel: izinli ses verisi ve fiziksel cihaz yok (bilinen sorun 39). Prosedür `mobile/wake-model/README.md` |
| 8. Görev takibi | #1573, #1574, #1581 | Duraklat, sürdür, talimat ekle, takip düzenle; ilerleme görünümü. Kayıt noktası SQLite'ta, yeniden başlatmada sürer | Canlıda |
| 9. Kontrollü öğrenme | #1582 | Yalnız sahibin onayladığı örnek regresyona girer; kural dosyası ve güvenlik kuralları değişmez; değişiklik PR, CI ve sürümden geçer | Canlıda |
| 10. Gereksinim denetimi | bu tablo | Önceki programların satırları yukarıdaki matriste | Tamam |
| 11. Uygulama, test, yayın | #1576–#1586 | Her PR zorunlu kontrollerle birleşti; çalışma zamanı değişenler Render'da doğrulandı. Son yayın `f710baf` (#1585 ve #1586 birlikte): açılış 7,4 sn, bellek 136 MB, yedek geri okundu. Ek ücret, yeni servis, dal koruması değişikliği yok | Tamam |

Açık kalan, başka geliştiricinin alanında: iç içe devretme simülasyonu (`scripts/test-nested-delegation.mjs`) başarısız (bilinen sorun 40).

"Otomatik" = CI'da koşan test. "Simülasyon" = sahte sağlayıcıyla. "Gerçek" = canlı ortam veya fiziksel cihaz.

| Senaryo (kullanıcı listesi) | Test | Tür | Durum |
|---|---|---|---|
| Upstash kotasının dolması | `scripts/test-owner-login-quota-outage.mjs`, `lib/upstash-rest-guard.test.ts` | Simülasyon | Var, CI'da |
| Upstash bağlantısının kesilmesi | `scripts/test-account-session-shell-outage.mjs` (hesap dizini erişilemez), `scripts/test-owner-login-upstash-network-cut.mjs` (DNS/ağ hatası: doğrulanmış sahip yerel oturumla girer, diğer hesaplar ve bilinmeyen oturumlar kapalı kalır) | Simülasyon | Var, CI'da |
| Polling başına denetim yazımı | `lib/durable-audit-policy.test.ts` | Birim | #1410 |
| Render yeniden başlatılması / SQLite kaybı | `scripts/test-render-restart-restore.mjs` (gerçek `server.ts`, simüle özel GitHub yedek deposu) | Uçtan uca simülasyon | Var, CI'da (16 Aralık). İlk açılışta kaydedilen not şifreli olarak yükleniyor (depoda düz metin yok), sunucu boş diskle yeniden açıldığında aynı ana anahtarla not geri geliyor ve `hafize.backup.restored` kaydı yazılıyor. Upstash'e bağlı oturum kurtarma (bulgu 4) ayrı |
| NVIDIA ve Groq kesintileri, 429/5xx | `lib/model-router*.test.ts` ve ilgili | Simülasyon | Kısmen; 429'un anahtar geneli davranışı eksik |
| Oturum süresinin dolması | `scripts/test-member-access.mjs` | Simülasyon | Kısmen |
| Yetkisiz yönetim merkezi erişimi | `scripts/test-account-session-shell-outage.mjs`, `scripts/test-member-access.mjs` | Simülasyon | Var |
| Bellek yetersizliği | `lib/memory-headroom.test.ts`, `lib/remote-browser-memory.test.ts`, `lib/http-runtime.test.ts` | Birim | Kısmen (16 Aralık'ta satır düzeltildi). Kapsayıcının cgroup bellek sınırı okunuyor; 512 MB'nin 503 MB'si doluyken bulut tarayıcısı başlatılmıyor ve kullanıcıya "bellek yetersiz" açıklaması gidiyor, API süreci korunuyor. Büyük istek gövdesi 413 ile reddediliyor. Eksik: API sürecinin kendisinin bellek sınırına yaklaşması için yük testi; Render'da gerçek kesinti yaratmadan yapılamıyor |
| Eş zamanlı kullanıcı istekleri | `lib/rate-limit.test.ts`, `scripts/test-concurrent-requests.mjs` (gerçek `server.ts`, yavaş NVIDIA simüle) | Birim ve uçtan uca simülasyon | Var, CI'da (16 Aralık). Aynı istemciden aynı anda 10 mesajda sınır kadarı gerçek yanıt alıyor, gerisi açık 429 (500 veya yarım yanıt yok), ardından istemci yeniden yanıt alıyor; 25 farklı ve 5 aynı not paralel kaydedilince her biri tam bir kez saklanıyor |
| Türkçe niyet anlama ve hafif tur | `lib/request-understanding.test.ts`, `lib/turkish-normalize.test.ts`, `lib/intent-similarity.test.ts` (497 senaryo: eğitim 160, geliştirme 257, bağımsız test 80; bağımsız test `tr-holdout-5` çalışma öncesi 63/80, sonrası 68/80 (%85,0), %95 hedefinin altında; sohbet örnekleri araçsız 7/7; önceki test kümesi 42/58 ile ölçülmüştü; ölçüm `node scripts/intent-score.mjs`), `scripts/test-light-turn.mjs` (gerçek `server.ts`: selamlaşma 44 araç olmadan modele gider, istek 67 KB yerine 35 KB; araç isteyen ve önceki tura gönderme yapan mesajlar araçları korur) | Deterministik + uçtan uca simülasyon | Var, CI'da |
| Araç yetenek kataloğu | `lib/tool-capability-catalog.test.ts` (47 aracın her biri için durum, maliyet, doğrulama yöntemi ve gerçek alternatifler; planlandı / çalıştı / doğrulandı / başarısız ayrımı; çalışma kaydında `ok` yerine `executed` veya `verified`), `scripts/test-light-turn.mjs` (gerçek `server.ts`: e-posta bağlantısı olmayan oturumda e-posta isteği modele "bu yetenek kullanılamıyor" notuyla gider; hava durumu aracı varken not eklenmez) | Deterministik + uçtan uca simülasyon | Var, CI'da |
| Yönetim panelinde çalıştı / doğrulandı ayrımı | `lib/request-understanding.test.ts` (gereken aracı olmayan turlar ve eksik yetenek türleri sayılır; araç çağrılarında çalıştı ve doğrulandı ayrı sayılır), `lib/tool-capability-catalog.test.ts` (gerçek araç çağrısının ölçüm kaydı aşamasını taşır) | Deterministik | Var, CI'da |
| Uyarlanabilir ve dinamik araç turu bütçesi | `lib/request-understanding.test.ts` (selamlaşma 3, tek sorgu 8 tur; derin araştırma, geliştirme ve önceki göreve dayanan mesajlar tam sınırı korur), `lib/tool-round-budget.test.ts` (yeni araca ulaşan veya doğrulanması gereken yazma yapan tur uzar; aynı araçlar, tekrarlanan çağrı, başarısız tur, model çağrısı yedeği ve sağlayıcının dakikalık sınırı uzatmayı durdurur; en çok 3 uzatma, sunucu sınırı aşılmaz; "devam et" tam bütçeyle sürer), `scripts/test-adaptive-rounds.mjs` (gerçek `server.ts`, her turda araç isteyen sahte model: aynı aracı tekrarlayan hava isteği 8 turda durur, her turda yeni araca ulaşan istek bir kez 12 tura uzar ve tekrarlanan çağrıda durur, derin araştırma 14 turluk sınırın tamamını kullanır; hepsinde araçsız son yanıt yazılır ve bütçe dolduğunda son yanıta neden durduğu ile nasıl sürdürüleceği söylenir) | Deterministik + uçtan uca simülasyon | Var, CI'da |
| Çalışan göreve sonradan talimat ekleme | `lib/orchestrator-instructions.test.ts` (çalışan göreve gelen talimat bir sonraki değerlendirme turunda görülür, tekrarlar yok sayılır, tamamlanan adımlar yeniden çalışmaz, bitmiş göreve talimat reddedilir, duraklatılmış görevde saklanır, en çok 20 talimat), `lib/hafize-platform.test.ts` (başkasının veya olmayan görev 404, beklenmeyen alan 400) | Deterministik | Var, CI'da |
| Benchmark 2.0 raporu ve yönetim merkezi gösterimi | `lib/benchmark-report.test.ts` (hata türü adlandırma; en yeni sonuç dosyası seçilir, ölçülmeyen katman ölçülmedi kalır, gerçek model katmanında vaka ve süre; gerçek kullanım niyet başına tur, çözülen, araç hatası, belirsiz, bütçe ve p50/p95 süre), `lib/hafize-platform.test.ts` (bağlayıcı belirteci 403; depodaki gerçek sonuç dosyasından en az 18 alan) | Deterministik | Var, CI'da; canlıda gerçek kullanım tablosu sunucunun kendi turlarını gösterir |
| Gerçek kullanımda ilk yanıt süresi ve model çağrısı | `lib/benchmark-report.test.ts` (yalnız ölçülen turlar sayılır, eksik ölçüm sıfır yazılmaz), `scripts/test-adaptive-rounds.mjs` (sunucu uçtan uca: her tur ilk yanıt süresini ve model çağrısı sayısını kaydeder, yönetim merkezi niyet başına gösterir) | Simülasyon (sağlayıcı süreç içinde taklit) | Var, CI'da; Render'da gerçek turlarla dolacak |
| Kontrollü öğrenme döngüsü | `lib/learning-loop.test.ts` (tur kayıtlarından yedi sorun türü; beğenilmeyen yanıt yalnız çağıranın kendi geri bildiriminden sayılır; örnek izin olmadan, beklenmeyen alanla, bilinmeyen niyetle veya 500 karakteri aşınca reddedilir; örnek sahibin anahtarıyla şifreli saklanır, başka hesap göremez, onaylayamaz, silemez; tekrar eden örnek tek kayıt; dışa aktarım yalnız onaylananları değerlendirme kümesi biçiminde verir; hesap başına en çok 200 örnek), `lib/hafize-platform.test.ts` (bağlayıcı belirteci 403, izinsiz örnek 400, onaya beklenmeyen alan 400, başka hesabın örneği 404) | Deterministik | Var, CI'da; gerçek kullanıcı örneğiyle denenmedi |
| Görev takibi: duraklat, sürdür, ilerleme görünümü | `lib/orchestrator-control.test.ts` (arka plan araştırması kayıt noktasında duraklar, tamamlanan/çalışan/sıradaki/onay bekleyen/başarısız adımları gösterir, duraklatılmış göreve talimat kaydedilir; aynı veritabanı üzerinde yeni süreçle, yani sunucu yeniden başladıktan sonra, kaldığı yerden sürer ve tamamlanan adımlar yeniden çalışmaz; başka hesap göremez ve sürdüremez; bitmiş, bütçesi tükenmiş veya ön planda çalışmış görev sürdürülemez), `lib/hafize-platform.test.ts` (duraklat/sürdür yalnız sahibin kendi görevinde, bağlayıcı belirteciyle sürdürme 403, acil durdurma açıkken sürdürme 503) | Deterministik | Var, CI'da; Render'da gerçek görevle denenmedi |
| Hey Hafize eğitilmiş model hattı ve Android yükleyici | `mobile/wake-model/test_hey_hafize.py` (izinsiz, lisanssız veya konuşmacısız kayıt dışarıda kalır; konuşmacılar eğitim ve teste bölünür; int8 kodlama geri okunur; sentetik model kartı hazır değil), `TrainedKeywordTest.kt` (Python ile aynı MFCC ve puan, SHA-256, biçim, sentetik ve her kapı için ret, pencere dolmadan puan yok), `hafize-wake-model.yml` (altın dosya güncel) | Deterministik | Var, CI'da; gerçek izinli veri ve fiziksel cihaz denemesi yapılmadı, uygulamada model yok |
| Koşullu takipte duraklatma, sürdürme ve düzenleme | `lib/proactive-watch-store.test.ts` (duraklatılan takip kontrol edilmez, duraklatma anında süren kontrol sonuç yazamaz, düzenleme kontrol geçmişini sıfırlar ve bitiş tarihini uzatmaz, başkasının takibi 404, bitmiş takip düzenlenemez, aynı koşul iki kez etkin olamaz), `public/typed/proactive-watch-controls.test.ts` (ekrandaki düğmeler sunucuya tek istek gönderir ve listeyi sunucunun kaydettiği durumdan yeniden çizer) | Deterministik | Var, CI'da |
| Yarım kalan ajan görevleri | ajan günlüğü testleri | Simülasyon | Kısmen |
| Veri migrasyonu hatası | `lib/hafize-db.test.ts` | Birim (gerçek SQLite dosyası) | Var (16 Aralık). Başarısız adım tümüyle geri alınıyor; önceki adımlar, mevcut satırlar ve sürüm numarası korunuyor; düzeltilmiş adım sonra tamamlanıyor; dosya yeniden açılınca veri yerinde; daha yeni sürümün yazdığı veritabanına (geri dönüş yayını) dokunulmuyor |
| Başarısız dağıtım | `scripts/render-release-plan.test.mjs` | Birim | Var |
| Birden fazla sağlayıcının aynı anda devre dışı kalması | `scripts/test-provider-outage.mjs` (gerçek `server.ts`, NVIDIA 503 ve Groq 429 simüle), `lib/model-router.test.ts` | Uçtan uca simülasyon | Var, CI'da (16 Aralık). Sohbet ve ajan yolu dürüst 503 veriyor, uydurma yanıt yok; kesinti sürerken her mesaj NVIDIA'da en çok 2 model deniyor (önceden zincirdeki 6 modelin hepsi), Groq'un `retry-after` süresine uyuluyor; sağlayıcılar dönünce aynı sunucu gerçek yanıt veriyor |
| Şifreli yedeğin geri okunup doğrulanması (1 Ocak sonrası) | `lib/backup-upstash.test.ts`, `public/typed/runtime-intelligence-display.test.ts` | Simülasyon | Var, CI'da (#1430); gerçek doğrulama Upstash kotası açılınca |
| Tarayıcı işçisi imajının eksik dosyayla çökmesi | `lib/browser-worker-image.test.ts` | Birim | Var (#1427) |
| Uyanışta arka plan yoklamaları | `lib/background-probe-gate.test.ts` | Birim | Var (#1429) |
| Ajan çalıştırmasında NVIDIA çağrı bütçesi | `lib/agent-call-budget.test.ts`, `lib/agent-continuation-recovery.test.ts` | Birim | Var (#1433) |
| Anonim sağlık ucunda yapılandırma sızıntısı | `lib/public-health.test.ts`, `scripts/test-member-access.mjs` | Simülasyon | Var (#1434) |
| Büyük statik dosyaların akışla gönderilmesi | `lib/static-delivery.test.ts` | Birim (gerçek HTTP) | Var (#1435) |
| Upstash hesap deposu duraklaması sağlıkta görünür | `lib/auth-readiness.test.ts`, `lib/system-readiness.test.ts` | Birim | Var (#1437) |
| Model kimliklerinin tek yerde kalması | `lib/model-ids.test.ts` | Birim | Var (#1439) |
| NVIDIA arka plan günlük payı | `lib/nvidia-request-governor.test.ts` | Birim | Var (#1440) |
| Kural dosyasındaki güvenlik ve test kuralları | `lib/hafize-rules.test.ts` | Birim | Var (#1443) |
| Yayın sonrası gerçek işlev kontrolü | `scripts/live-function-check.test.mjs`, sürüm işi | Birim + canlı | Var (#1441); canlıda geçti (49283092927) |
| Android APK imza ve bütünlük | `hafize-android.yml` (apksigner, aapt2, SHA256SUMS) | Otomatik | Var (#1442); koşu 49283061994 geçti |
| Üye durum önbelleği (süre, temizleme, yarış) | `lib/member-state-cache.test.ts`, `scripts/test-member-access.mjs` | Birim + simülasyon | Var (#1446) |
| Araştırma: sayısal iddia yalnız sayıyı içeren kaynağa atıf yapar | `lib/research-agent.test.ts` | Birim + boru hattı | Var (#1448) |
| Belge bölüm seçimi: nadir terimler ağır basar | `lib/document-context.test.ts` (eski puanlamada başarısız, yenisinde geçer) | Birim | Var (#1449) |
| Sayfa yapısı ve ağ özeti: değer ve sorgu dizesi sızmaz | `lib/page-inspection.test.ts` (gerçek Chromium dahil) | Birim + tarayıcı | Var (#1451); CI'da 6/6 koştu |
| Gerçek tarayıcıda gezinme araçları (Linux ve Windows) | `tests/real-browser/run.mjs`, ayrı iş akışı `hafize-real-browser.yml` (Hafize'nin kendi `runBrowseSteps` ve ağ koruması gerçek Chromium'da; yerel test sayfaları, genel siteye çıkış yok): sayfa açma ve okuma, açık gölge DOM, erişilebilirlik ağacı, düğme ve sonuç doğrulama, olmayan sonucun başarı sayılmaması, kaydırma, bağlantıyla sayfa değişimi, onaysız form gönderilmemesi, onayla tek gönderim, parola alanına yazılmaması, yeni sekme ve etkin sekme, aracın indirmeyi çalıştırmaması, tarayıcı indirmesi ve dosya içeriği, ağ hatası ve kurtarma, geç yüklenen sonuç, yerel adresin ağ korumasıyla engellenmesi | Gerçek tarayıcı (simülasyondan ayrı raporlanır) | Var (16 Aralık, #1580): Linux 16/16, Windows 16/16. Tarayıcı bulunamazsa test başarısız sayılır |
| Harita servisi: iç ağ adresleri engellenir, sunucu başına 3 istek, denenmeyen "denenmedi" | `lib/geo-capabilities.test.ts` (yeni üç test eski kodda başarısız) | Birim | Var (#1453) |
| Katman denetimi: katman başına sonuç, istek biçimi, sayfalama, en fazla 2 eşzamanlı istek, süre sınırı | `lib/geo-capabilities.test.ts` (beş yeni test) | Birim | Var (#1455) |
| `main` dal koruması | GitHub kural seti (`rules/branches/main`) | Platform | Etkin (14 Ara) |
| Android: derleme, birim testleri, lint | `.github/workflows/hafize-android.yml`, `CommandPolicyTest.kt` | Otomatik (GitHub Actions) | #1393 + main ile geçti (koşu 49274855897) |
| Android: sesli yanıt metin bölme | `SpeechTextTest.kt` | Otomatik (GitHub Actions) | Geçti (koşu 49296534936, `claude-android-tts` dalı) |
| Android: sistem asistanı, Hey Hafize, turuncu animasyon, sesli komut | — | Gerçek cihaz | Yapılmadı: imzalı APK ve cihaz yok |
| Android: gerçek telefonda yapılacaklar | — | Gerçek cihaz | Yapılmadı. Liste: APK kurulumu; Android 10/12/14/15 ve farklı üreticilerde asistan rolü seçimi; yan tuş veya uzun basışla açılma; mikrofon izni ver, reddet, sonradan geri al; yerel Türkçe ses tanıma var ve yok; sistem ses tanıma onayı; kilitli ekranda engelleme; ekran döndürme ve arka plana alma; WhatsApp, alarm, zamanlayıcı, pil, ayarlar komutları; turuncu kenarın dinleme sırasında sese tepki vermesi; Türkçe yerel ses yüklü ve yüklü değilken sesli yanıt; pil tüketimi |

## Son yerel koşu (14 Ara, `hafize/claude-admin-readiness`)

Tam Vitest: 280 dosya geçti, 8 atlandı; 2011 test geçti, 10 atlandı. typecheck, check:modern, hesap kesintisi testleri, üye erişimi, build, boot smoke ve backend doğrulama testleri geçti. Yerel Node 22.23 (CI Node 24.21 ve 26.10).

### Kontrol noktası regresyonları (16 Aralık 2026)

`lib/agent-turn-checkpoints.test.ts`: 21 belirsiz mutasyonla giriş reddi, işlem ön kaydında taşma ve mevcut kayıt bütünlüğü, eski aşırı büyük kayıt için eksik kurtarma kapsülü vermeme, 30 günü aşan yerel görev kanıtlarının korunması. Bellek içi SQLite; canlı Redis/Render kurtarması değildir. CI sonucu bekleniyor.


### 16 Aralık 2026 — Bağımlılığa göre hazır uzman yürütme

#1550 ve #1551 birleştirildi. Mevcut salt-okunur uzman grafiğinde topolojik dalgalar yalnız doğrulama için kullanılır; her düğüm sadece kendi ön koşullarının sonucunu bekler. İlgisiz yavaş uzman hazır sentezi engellemez. Her düğüm tek çağrı yolu, mevcut ortak bütçe, yetki, kayıt ve iptal sınırlarıyla çalışır. İki çevrimdışı kabul testi: yavaş bağımsız dal ve iptal sırasında bekleyen dal. Kalıcı grafik, otomatik alternatif uzman seçimi ve gerçek model kalitesi bu paketin kapsamı değil. CI ve canlı yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Açık onaylı embedding geçişi

Mevcut özel hafıza için kullanıcı başlatmalı geçiş akışı eklendi. Yalnız yapılandırılmış hedef model, en çok iki kayıt/işlem, tek eşzamanlı işlem ve 30 sn bekleme. Model kimliği ve boyut/sonluluk kontrolü, eski vektörü ancak yeni vektör geçerli ve kayıt değişmemişse atomik değiştirme. Ortak/kamu kayıtları ve bağlayıcı oturumu kapsam dışı. Sağlayıcıya gönderilebilecek not metni için UI açık onay ister; otomatik eski kayıt aktarımı yok. Yeni servis, ücret, anahtar veya izin yok. Gerçek sağlayıcı ile geçiş kullanıcı onayı ve erişim gerektirir; sentetik testler kalite ölçümü değildir. CI ve yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Güvenli uyarlanabilir uzman sentezi

Mevcut agent_delegate görev grafiğinde yalnız araçsız rapor sentezi için isteğe bağlı yedek uzman ve farklı gerçek model kimliği koşulu. Yedek görev grafiğinde başka yerde kullanılamaz, ek araç yetkisi taşıyamaz; yalnız eksik/geçersiz model yanıtında veya aynı model kimliği tespitinde bir defa denenir. Kota, iptal, yetki ve belirsiz araç hatasında tekrar yok. Her deneme mevcut ortak bütçe ve kayıt yolundan geçer, sonraki rapor gerçek uzman kökenini taşır. Farklı model kimliği olgusal doğruluk veya bağımsız kaynak kanıtı değildir. Çevrimdışı regresyonlar eklendi, gerçek sağlayıcı ölçümü ve korumalı yayın ayrı doğrulanmalı. Kalıcı uzman grafiği henüz açık.

### NVIDIA Decider sentetik kabul (16 Aralık)

`model-lab-http.test.ts`: sabit API isteği, iki zıt soru, tek ortak bütçe, yeniden başlatmada ölçüm kaydı, geçersiz model/cevap/skor, 403/429, açık NVIDIA test niyeti ve özel metin/endpoint reddi. Sağlayıcı simülasyonu; gerçek Decider erişimi veya modelin genel muhakeme kalitesi değildir. CI bekleniyor.


### 16 Aralık 2026 — GLiNER2 sentetik erişim ve sözleşme denetimi

#1556 Decider korunarak mevcut NVIDIA laboratuvarına gliner2_probe eklendi. Resmi ücretsiz uç nokta ve Fastino span sözleşmesi incelendi; yalnız sabit yapay İngilizce e-posta ve telefon örneği gönderilir, özel metin kabul edilmez. Doğru model, etiket, metin, konum ve güven skoru denetlenir; iki tam eşleşme ve sıfır ek tespit gerekir. Sadece sonuç sayıları ve zaman kaydedilir. Mevcut ortak bütçe, devre kesici ve açık kullanıcı test yetkisi geçerli. Genel sohbet adaylarından çıkarıldı. Gerçek sağlayıcı çağrısı, Türkçe doğruluk ve gerçek özel veri anonimleştirmesi doğrulanmadı; mevcut yerel credential politikası değiştirilmedi. 1B rerank ücretsiz endpoint belgede mevcut değil, yeni ücretli çağrı yapılmadı. CI ve canlı yayın ayrıca doğrulanmalı.


### 16 Aralık 2026 — Araştırmada kopya kanıtı ağırlıklandırma

Mevcut araştırma motorunda aynı alan adı ve yeterince uzun birebir kaynak metni parmak izi geçişli kaynak grupları oluşturur. Grup başına bir ağırlık, güven puanında kopya şişmesini engeller. Çelişkili iki iddianın aynı metne dayanması halinde hüküm verilmez. Atıflar ve bibliyografya korunur, kullanıcıya kopya uyarısı verilir. Kopya grubunda tarih en erken bilinen tarihle sınırlandırılır. Bu yalnız birebir/boşluk normalize edilmiş metin eşleşmesidir; benzer haberlerin köken bağımsızlığını veya olgusal doğruluğu kanıtlamaz. Yeni API çağrısı yok. Çevrimdışı grup, çelişki ve uçtan uca araştırma testleri eklendi. CI ve yayın ayrıca doğrulanmalıdır.

### 17 Aralık 2026 — Canlı sekmede model döngüsü (#1621)

| Katman | Kanıt | Sonuç |
| --- | --- | --- |
| Birim (sahte) | `lib/browser-agent-step.test.ts`, `public/typed/browser-agent-driver.test.ts`, `browser-panel-command.test.ts`; tam paket 2565 test | Geçti |
| Simülasyon + gerçek Chromium | “Model döngüsü aynı sekmede”: betikli politika + gerçek doğrulayıcı + gerçek yardımcı; karar sırasında devir, elle Eskişehir/Müze, 2 değişiklik algılandı, üzerine yazma reddedildi, tek gönderim, aynı sekme | Linux 3,9 sn, Windows 3,6 sn geçti |
| Simülasyon + gerçek Chromium | “Panel model kipinde devir ve onaylı gönderim”: sohbet görevi paneli açtı, devir, elle düzenleme, onay kartıyla tek gönderim | Linux 11,1 sn, Windows 10,4 sn geçti |
| Üretim | Render `e43914a` yayında; ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi doğrulandı | Geçti |
| Üretim, gerçek model | Sahip oturumuyla `/api/browser-agent/step` üzerinden gerçek Groq/NVIDIA kararı | Denenmedi |
| Fiziksel cihaz | Windows bilgisayar, PWA, Android | Denenmedi |

## 25 Aralık 2026 — güncel CI kanıtı

| Alan | Kanıt | Sonuç |
|---|---|---|
| Main quality | Actions run `51780965390`, SHA `fc36a58...` | Başarılı |
| Node 24.21 | Aynı main run | Başarılı |
| Node 26.10 | Aynı main run | Başarılı |
| Full Vitest regression | Aynı main run | Başarılı |
| Windows local Chromium startup | Aynı main run | Başarılı |
| Model metadata PR | #1732 / run `51780611856` | Dört zorunlu kapı başarılı |
| Worker fingerprint verifier | #1731 / run `51779909419` ve public release verification `51779909447` | CI başarılı; gerçek worker HTTP eşleşmesi ayrıca doğrulanmalı |
| Render deploy | `dep-dcn5jvuk1f9s73fsbing`, SHA `fc36a58...` | Render kaydında live |
| Backend liveness | Korumalı release `51781215380` | Güncel live SHA `fc36a58...` için `/api/health/live` geçti |
| Browser worker live fingerprint | Gerçek `/health` ↔ `/api/browser/versions` | Bu denetimde doğrulanmadı |
| Gerçek sahip oturumu | Chat, tasks, memory, connectors, admin | Denenmedi |
| Backup read-back / boş-disk restore | Gerçek hedef ve aynı anahtarla | Kanıt yok |
| Android / iPhone fiziksel kabul | Wake-word, mic/speaker, signed APK | Denenmedi |
| Gece bakım üretim kaydı | Gerçek Render task/log | Kanıt yok |

PR #1729'un ilk CI koşusu, snapshot tarih ve model sayısına sabitlenmiş iki test sebebiyle başarısız oldu. Testler snapshot kaynağına bağlandı ve tekrar koşusunda tüm dört zorunlu kapı geçti. Test kaldırılmadı veya gevşetilmedi.

Bu matriste "CI başarılı" gerçek hesaba giriş, gerçek provider inference, gerçek cihaz veya backup restore kanıtı olarak yorumlanmamalıdır.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — ses paketi #1743 test kanıtı
| Test | Kanıt | Sonuç |
|---|---|---|
| NIM batch endpoint VAD: preroll, onset, hysteresis | public/typed/nim-voice.test.ts | CI geçti |
| 1 sn duraksama ve cümleye devam | public/typed/nim-voice.test.ts | CI geçti |
| Kısa transient'in utterance olarak gönderilmemesi | public/typed/nim-voice.test.ts | CI geçti |
| Requested / supported / applied mic processing ayrımı | public/typed/nim-voice.test.ts | CI geçti |
| Node 24.21.0 ve Node 26.10.0 | Run 52289029030, 52289035570 | Başarılı |
| Full Vitest regression | Aynı run'lar | Başarılı |
| Windows Chromium startup | Aynı run'lar | Başarılı |
| Typecheck, production build, backend smoke, dependency audit | Aynı run'lar | Başarılı |
| Android / iPhone fiziksel cihaz | Cihaz kabul matrisi | NOT RUN |
| Gerçek hoparlör-mikrofon AEC loopback | Fiziksel cihaz ve insan gözlemi gerekir | NOT RUN |
| NVIDIA Realtime ASR üretim erişimi | Sürekli ücretsiz/üretim yetkisi doğrulanmadı | BLOCKED / NOT INTEGRATED |

CI testleri fiziksel cihaz veya akustik kalite kanıtı olarak yorumlanmamalıdır.

| Gated Render release + live SHA | Run 52289722008, deployment dep-dcp4sr6c6qcc73a6magg | Başarılı; /release.json ve /api/health/live doğrulandı |
 
## PR #1747 — Turkish ASR transcript regression (28.12.2026)
| Scenario | Test | Result |
|---|---|---|
| resultIndex updates preserve the unchanged finalized prefix | voice-transcript-state.test.ts | PASS |
| Interim becomes final once; no duplicate segment | voice-transcript-state.test.ts | PASS |
| Stable interim is separate from changing interim | voice-transcript-state.test.ts | PASS |
| Echo filtering does not shift segment indexes | voice-transcript-state.test.ts | PASS |
| Missing/invalid resultIndex and shorter result list | voice-transcript-state.test.ts | PASS |
| Final + interim carries across recognizer re-arm and joins later final as one turn | voice-listening-runtime.test.ts | PASS |
| No continuation: bounded timeout sends final text only | voice-listening-runtime.test.ts | PASS |
| Turkish correction cue pause (Hayır/Yok/Pardon/Aslında) | voice-listening-runtime.test.ts | PASS |
| Node 24.21.0 / Node 26.10.0 + full regression + build + backend smoke + audit | Runs #52296976333, #52296985757, #52297339237 | PASS |
| Windows Chromium startup | Same runs | PASS |
| Android Chrome / iPhone Safari real device, acoustic AEC loopback | Physical device acceptance | NOT RUN |
| Real-speech WER/CER and ASR latency percentiles | Requires consented audio and target-device test | NOT MEASURED |

Gated release #52297617186: Render deployment dep-dcp5jjrtqb8s739rh7bg LIVE, SHA 5a6f62a188f228a52ade6e10149cd9ef473cee48. Startup 7.5 s; memory 148/512 MB; homepage p50 151 ms; health p50 146 ms; anonymous checks 3/3. These are service-health measurements, not voice-ASR latency.
