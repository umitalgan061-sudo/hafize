# Hafize mimari özeti (devir için)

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

Uygulanan: Upstash'te şifreli anlık görüntü (#1417), açılışta önce birleştirme, sonra 5 dakikada bir yalnız değişiklik varsa yükleme; ilk yükleme ve sonra günde bir kez geri okunup doğrulanır (#1430, `lib/backup.ts`). Upstash kotası 1 Ocak'a kadar dolu.

Değerlendirilen diğer seçenekler:

- Upstash'te tek şifreli anlık görüntü anahtarı (debounce ile, ör. 10 dakikada en fazla bir yazım) ve açılışta otomatik geri yükleme. Ek servis gerektirmez, kota etkisi küçük.
- Özel bir GitHub deposuna şifreli anlık görüntü (GitHub App zaten var). Komut kotası yok; gecikme ve API limiti var.
- Render Free kalıcı disk sunmaz; ücretli disk kullanılmayacak.

## Modeller

NVIDIA NIM (`lib/model-router.ts` varsayılan zinciri), Groq (gerçek bütçe: `lib/free-groq-budget.ts`), OpenRouter, isteğe bağlı Ollama ve AMD yolu. NVIDIA için anahtar başına dakikalık bütçe var (#1421). Kişinin seçtiği model, katalogda varsa zincirden önce denenir (#1428). Arka plan model yoklamaları ilk oturum açmış istekten sonra başlar ve 30 dk etkinlik yoksa durur (`lib/background-probe-gate.ts`, #1429). Paylaşılan model kimlikleri `lib/model-ids.ts` içindedir (#1439). NVIDIA yöneticisi dakikalık sınıra ek olarak arka plan işleri için UTC günü başına pay tutar (`HAFIZE_NVIDIA_BACKGROUND_DAILY`, varsayılan 2.000, #1440); `status().daily` ön plan, arka plan ve 429 sayılarını verir. Bu pay NVIDIA'nın gerçek kotası değildir, Hafize'nin kendi frenidir.

## Diğer bileşenler

- `browser-worker/`: ayrı Render servisi; politika gereği yalnızca `kentrehberi.ankara.bel.tr`.
- `mobile/android/`: PR #1393'te (açık, Hafize otomasyonunun dalı). `.github/workflows/hafize-android.yml` (#1431, #1442) her değişiklikte ücretsiz GitHub Actions'ta birim testi, lint ve Android debug anahtarıyla imzalı APK üretir, apksigner ile doğrular; #1393 güncel `main` ile bu yoldan derlendi. İmzalanmadı, cihazda test edilmedi. Hedef mimari (30 alt sistem) `HAFIZE_MASTER_PLAN.md` içinde.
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
