# Hafize ana geliştirme planı

## 21 Aralık 2026 · Küçük çevrimdışı yapay zeka ve hızlı sesli sohbet programı

### Araştırma sonucu (GitHub ve Hugging Face, 21 Aralık 2026)

- Birkaç MB boyutunda Türkçe sohbet edebilen bir dil modeli bulunmuyor. En küçük açık lisanslı Türkçe modeller yüzlerce MB: `ufakzeka-1` (151M parametre, Apache-2.0, GGUF f16 yaklaşık 367 MB; model kartı "asistan değil, araştırma modeli" diyor ve uyduruyor), `Töz-1.5` (604M, Qwen3 mimarisi, Apache-2.0, ONNX sürümü var). `Kayra-1` (yaklaşık 100M) lisans belirtmediği için kullanılamaz.
- "Flash belleğe sığan, birkaç MB'lık, internetsiz ve sesli sohbette hızlı konuşan yapay zeka" tarifine uyan bileşen Zerre Türkçe ses modeli: `erkint/zerre-tts`, 8,5 MB ONNX model, Apache-2.0, tarayıcıda internetsiz çalışır. Hafize'de `public/typed/zerre-pack.ts` olarak zaten vardı, ama yalnızca elle indirilip seçilirse kullanılıyordu.
- Lisans kuralı: yalnızca açık lisanslı kod ve model eklenir. Lisansı belirtilmemiş kod "tüm hakları saklı" sayılır ve Hafize'ye alınmaz.

### Program metni

1. Sesli sohbette ilk sesin gecikmesini düşür: seçili ses yavaşsa (60 MB'lık Piper sesleri veya sunucudaki NVIDIA sesi) yanıtı 8,5 MB'lık internetsiz Zerre sesiyle başlat. Cihaz sesi zaten anında konuştuğu için ona dokunma.
2. Zerre cihazda yoksa sesli sohbet açıldığında arka planda bir kez indir (yaklaşık 10 MB, Cache Storage). İndirme sürerken seçili ses konuşmaya devam eder; iki başarısız denemeden sonra o ziyarette yeniden deneme.
3. Kullanıcının seçimini koru: Ayarlar'daki ses önizlemeleri ve sohbet dışındaki "Seslendir" seçili sesle çalar. Sesli sohbet ayarlarında "Hızlı küçük ses" anahtarıyla özellik kapatılabilir.
4. Zerre başarısız olursa mevcut cihaz sesi yedeği devreye girer; Zerre Ayarlar'dan silinmişse Hafize bunu fark eder ve seçili sese döner.
5. iPhone düzeltmelerini (#1690 mikrofonun yanıt bitene kadar kapalı kalması, #1691 cihaz sesi yedeği) bozma; ses çıkışı mantığına yalnızca hangi sesin konuşacağı kararı eklenir.
6. Basit sorular için yerel anında yanıt motoru (#1696) ve hızlı model şeridi (#1695) korunur; ses tarafı bu PR ile tamamlanır.
7. Sonraki adım olarak değerlendir: Töz-1.5 ONNX'i isteğe bağlı, tamamen internetsiz bir sohbet modeli olarak ekle. Bu "birkaç MB" değil, yüzlerce MB olur; iPhone belleği ve yanıt kalitesi ölçülmeden varsayılan yapılmaz.

### Bu turda uygulananlar

- Yeni `public/typed/fast-voice.ts`: hangi sesin yavaş sayıldığı, sesli sohbet parçasının hangi sesle okunacağı ve Zerre'nin bir kez arka planda indirilmesi.
- `public/typed/voice-output.ts`: sesli sohbet (origin `voice-mode`) yanıtları Zerre hazırsa onunla okunur; Zerre eksikse seçili sese dönülür.
- `public/typed/voice-mode.ts` ve `public/voice-mode.css`: sesli sohbet ayarlarına "Hızlı küçük ses" anahtarı ve durum satırı (indiriliyor, hazır, indirilemedi).
- `public/typed/fast-voice.test.ts`: 8 test.

## 21 Aralık 2026 · Ücretsiz promosyon kredili OpenAI son sağlayıcı yedeği

İstek: OpenAI API, yalnız diğer modeller erişilemediğinde kullanılacak şekilde mevcut yönlendirmeye eklensin; Hafize'nin sürekli ücretsiz çalışma ilkesi korunsun.

- `lib/openai-free-credit-fallback.ts`: `gpt-6-luna` Chat Completions bağdaştırıcısı; mevcut sohbet sağlayıcı zincirinin en sonuna ve ajan araç turlarında NVIDIA sonrasına bağlandı. NVIDIA `HAFIZE_MODEL_CHAIN` listesine yanlış sağlayıcı ID'si eklenmedi.
- Varsayılan kapalı: `OPENAI_API_KEY` tek başına yeterli değil. Aktif promosyon kredisi, ödeme yöntemi bulunmaması, satın alınmış kredinin sıfır olması, faturalı/pay-as-you-go billing olmaması ve Auto Recharge kapalı olduğuna ilişkin ayrı açık teyitler ile tutar/son kullanma zamanı gerekir. Kod bu dış faturalama durumunu API üzerinden doğrulayamaz; teyitler operatör beyanıdır.
- Yerel emniyet sınırları: promosyon bütçesi en çok 1 USD (yayımlanan standart fiyatın 10 katı üzerinden rezervasyon), varsayılan günde 5 deneme, en çok 1.024 çıktı tokenı; kredi tükenme yanıtında devre kesme. Görsel/ses/video, Gmail/Canva/connector/hafıza ve credential içeren istemler engellenir.
- Önceki denetimde OpenAI API bakiyesi 0,00 USD idi. Bu nedenle Render'a yeni etkinleştirme değişkeni eklenmedi; canlı OpenAI çağrısı yapılmadı ve şu an sağlayıcı kapalıdır. Testler yalnız sahte fetch yanıtlarıyla çalıştırılır.
- Değişiklik dalı: `hafize/chatgpt-openai-free-credit-fallback-20261221`. PR ve zorunlu CI sonucu bekleniyor; merge ve yayın yapılmış sayılmaz.

## 18 Aralık 2026 · İkinci üretim programı (Paket 0–10): plan ve Paket 0 denetimi

Denetim zamanı: 18 Aralık 15.40 (TR), 21.00'de güncellendi. Denetim anında main `a3075a0`, canlı `96458f3`; bu belge yazılırken main ve canlı `0b08703` (#1662). Son main koşularının hepsi başarılı. Açık PR'lar yalnız sahibin eski PR'ları; dokunulmadı. Aşağıdaki sınıflar kod, test, CI ve canlı uçtan okunarak verildi; kodlanmış olan canlıda çalışıyor sayılmadı.

**İstenen commit'ler**
- `2699875` (#1650, modelsiz site açma): Kodlandı ve test edildi, canlıda yayında. Sahip cihazında elle denenmedi: Kullanıcı cihazında doğrulama bekliyor.
- `7b39ebb` (#1652, panelde bulut canlı sekmesi): Kodlandı ve gerçek Chromium'da test edildi. Canlıda iki anahtar kapalı: Entegrasyonu eksik (Render ayarı ve işçinin yeniden dağıtımı sahipte).
- `a84bbe0` (#1654, 512 MB işçide tek canlı sekme): Kodlandı, işçinin kendi görüntüsünde 512 MB sınırında ölçüldü (en çok 346 MiB). Render işçisi yeniden dağıtılmadı: Entegrasyonu eksik.
- `fec2193` (#1656, acil durdurma yolu): Canlıda yayında, oturumsuz ret canlıda doğrulandı. Sahip oturumuyla düğme denenmedi: Kullanıcı cihazında doğrulama bekliyor.
- `96458f3` (#1658, Türkçe niyet): Canlıda doğrulandı (yayın sonrası işlev denetimi), yeni sınama setinde %98.

**Paketlere göre durum**
- Paket 1 bulut tarayıcı: sahibe özel erişim, önce yerel sonra bulut seçimi, sekme sınırı, bellek koruması, oturum yalıtımı, devir ve acil durdurma kodda var ve testli. Sekme değişince kaydırma ve hassas olmayan düz metin taslağı koruma #1660 `e65ec39` ile canlıda (gerçek Chromium testli). Bulutta canlı sekme hâlâ kapalı (iki anahtar ve işçinin yeniden dağıtımı): Entegrasyonu eksik.
- Paket 2 tarayıcı zekâsı: DOM ve erişilebilirlik okuma, tablo, form, bekleme, açılır pencere, sonuç doğrulama, enjeksiyon koruması kodda ve gerçek Chromium'da testli. Türkçe komut listesinin tamamı tek tek gerçek tarayıcıyla sınanmadı: kısmen Henüz geliştirilmedi (komut bazlı kabul testi).
- Paket 3 görev çekirdeği: orchestrator `running / awaiting_approval / succeeded / failed / aborted` durumlarını, adım bağımlılığını ve yeniden planlamayı tutuyor. #1661 `ba70f21` ile her koşu tek görev sözlüğüne (`queued … cancelled`) çevriliyor ve ilerleme/liste yanıtında `lifecycle` olarak dönüyor: Kodlandı ve test edildi, canlıda. Arayüz henüz bu alanı göstermiyor; `queued` ve `planning` için ayrı kayıt yok (orchestrator koşuyu doğrudan başlatıyor): Entegrasyonu eksik.
- Paket 4 değerlendirme: denetimde tarayıcı niyeti kümeleri (209 cümle) ve `evals/intent` altında yedi niyet kümesi (yaklaşık 500 cümle) vardı; 15 kategorili tek havuz yoktu. #1662 `0b08703` ile 525 cümlelik, ayarlama kümeleriyle çakışmayan havuz eklendi (210 cümle ayrık sınama): toplam %96, ilk temiz ayrık ölçüm %92,9. Yalnız yönlendirme ölçülüyor; yanıt doğruluğu ve görev tamamlama gerçek model ister. Model Laboratuvarı kodlu ama gerçek NIM/Groq sonucu alınmadı (anahtar yalnız Render'da): Kullanıcı müdahalesi bekliyor.
- Paket 5 Hey Hafize: Android ön plan dinleme ve web ses yolu birleştirildi; fiziksel cihazda ölçülmedi: Kullanıcı cihazında doğrulama bekliyor. Eğitilmiş uyandırma modeli yok.
- Paket 6 hafıza: şifreli kalıcılık, GitHub yedeği, tekrar ipuçlu hafıza inceleme ekranı var; yedek canlıda okundu. Render yeniden başlamasında hangi kayıtların kaldığı uçtan uca sınanmadı.
- Paket 7 görev çalışma alanı: görev ilerleme ve bildirim parçaları var; istenen birleşik masaüstü/mobil çalışma alanı yok: Henüz geliştirilmedi.
- Paket 8 gece bakımı: Hafize içinde 04.00 bakımı ve yönetim ekranı var, canlı günlük doğrulandı. Ücretsiz sunucu uyursa telafi ilk uyanışta.
- Paket 9 kaynak: bellek başlığı, Upstash koruyucu ve geri çekilme, gizli sekme yoklama seyreltmesi var. Yönetimde birleşik kaynak tüketimi ekranı ve aylık tahmin eksik: Entegrasyonu eksik.
- Paket 10 uçtan uca: 20 kabul senaryosu test matrisinde; bir kısmı yalnız simülasyonla geçiyor, ayrımı TEST_MATRIX'te.

**Hatalı bulunan:** Bu denetimde yeni hata bulunmadı. Bilinen: sahibin Windows yardımcısı #1654'ten beri eski kodda (kurulu `f2a7007ac4d642da`; #1660 sonrası beklenen `sha256:ff99f2a939bb7c3e`).

**Sıra:** #1660 (Paket 1, canlı) → #1661 (Paket 3, canlı) → #1662 (Paket 4, canlı) → Paket 9 kaynak ekranı → Paket 7 → kalanlar. Her adım PR, zorunlu kontroller, merge, yayın ve canlı denetimle.

**Kullanıcı müdahalesi bekliyor:** Render'da `HAFIZE_BROWSER_WORKER_GENERAL_WEB=owner-only` (işçi) ve `HAFIZE_CLOUD_GENERAL_WEB=owner-only` (ana uygulama) ile işçinin yeniden dağıtımı; Windows yardımcısının güncellenmesi; Model Laboratuvarı ölçümü; acil durdurma denemesi; fiziksel cihaz ve ses testleri.

## 18 Aralık 2026 · Üretim özerkliği programı, ilk tur

Tamam: gizli sekme yoklaması (#1640, canlı), motor kod özeti ve güvenli yardımcı güncelleyici (#1641, canlı), gerçek model + gerçek Chromium yönetim testi (#1643, canlı), motor yöneticisi (#1644), yayın kalite kararı düzeltmesi (#1645). Sırada: gerçek model sonucunun alınması (sahip), bulut tarayıcıda ağ yalıtımı testleri ve bellek ölçümü, görev motoru 2.0, araştırma 3.0, Türkçe 3.0 değerlendirmesi, güvenlik denetimi. Kullanıcı müdahalesi bekliyor: bulut işçisinin yeniden dağıtımı, Windows yardımcısının güncellenmesi, fiziksel cihaz ve ses testleri.

## 17 Aralık 2026 · Genel web programı, üçüncü tur

Tamam: niyet doğruluğu bağımsız kümelerle ölçüldü ve %95'in üstünde (#1631), sayfa tabloları ve yapılandırılmış teklifler (#1632), yerel Chromium açılışında tek yeniden deneme (#1633), herkese açık sitede görev ortası devir testi (#1634), bulut işçisinin sürümünü ana uygulamadan ayrı denetleme (#1635). 20 kabul senaryosu sonuç türüne göre test matrisinde. Sırada: gerçek model ile tarayıcı uçtan uca (sahibin oturumu), ses komutunun cihazda denenmesi, işçinin yeniden dağıtılması (sahip), performans bütçeleri, Android tam ekran cihaz denemesi.

## 17 Aralık 2026 · Genel web programı, ikinci tur

Tamam ve canlı: açılır pencereleri korumalı sekmeye çevirme (#1627), kaynaklı ve saatli yanıt, görülmeyen fiyatın “doğrulanmadı” diye işaretlenmesi (#1628), panel tam ekranı (#1629). Sırada: bağımsız değerlendirme kümesiyle niyet doğruluğu ölçümü (%95 hedefi, test ezberi olmadan), Browser Intelligence 2.0 (sayfa özetinde tablo ve fiyat alanlarını yapılandırma), Handoff 2.0, bulut işçisinin ayrı incelemesi, ses komutunun cihaz denemesi. Gerçek model ile uçtan uca koşu sahibin oturumunu bekliyor.

## 17 Aralık 2026 · Genel web programı durumu

Tamam: genel web (#1623, canlı), doğal dil tarayıcı niyeti, aynı oturumda devam ve gerçek model sınama düğmesi (#1624, canlı), çoklu sekme (#1625, canlı). Sırada: `target=_blank` pencereleri, kaynaklı ve tarihli araştırma raporu (doğrulanmamış fiyat kesin gösterilmez), panel tam ekran ve duraklatma, ses komutlarının cihazda denenmesi, bağımsız Türkçe değerlendirme kümesiyle %95 hedefi, bulut işçisinin ayrı incelenmesi (genel web orada kapalı kalır, 512 MB sınırı).

## 17 Aralık 2026 · Birleşik program

Güncel 22 bölümlük kabul matrisi [HAFIZE_TEST_MATRIX.md](HAFIZE_TEST_MATRIX.md) üst bölümündedir. Öncelik: güvenli yayın ve CI, ardından ortak niyet/araç/bağlam yürütmesi, kalıcı görev grafiği, ses aşama ölçümü ve dosya çıktı kabulü. Önceki programlar korunur; fiziksel Android ve NVIDIA laboratuvarı engelleri bağımsız işleri durdurmaz.

## 16 Aralık 2026 · Güncel sıra

[Commit, PR ve test dökümü](docs/HAFIZE_DEVIR_2026-12-16.md) ile [yayın durumunu](HAFIZE_RELEASE_STATUS.md) birlikte oku. Aşağıdaki 14 Aralık satırları ilk planı ve o günün durumunu koruyor.

1. #1496, #1517 ve #1540 birleştirildi. Fiziksel Android doğrulaması bekliyor. İlk kabul deneyi sistem asistanı seçiliyken kilitsiz cihazda kişisel uyandırma, yerel komut, turuncu kenar ve kullanıcı onayı zinciridir. Canlı sohbet için mevcut web oturumu kullanılıyor.
2. Şifreli GitHub yedeği canlıda okundu. Aynı kurulumu tekrarlama. İkinci kopyayla geri yükleme ve oturum sınırları ayrı test hesabında denenecek.
3. 04.00 yerleşik denetim günlüğü doğrulandı. Ücretsiz sunucu uyuyabilir. Geciken telafiyi ve güncel kaydı yönetim ekranında izle.
4. #1541 ile gerçek tarayıcı adımları ve model bütçesi için ek denetimler geldi. Sırada canlı model karşılaştırması, gerçek Windows yardımcı oturumu ve ölçülmüş ses performansı var. Yeni izin, yeni ücret ve kullanıcı verisi silme kapsam dışı.

Kaynak: Ümit ALGAN'ın 14 Aralık 2026 tarihli altı paketlik geliştirme talebi ve aynı gün hazırlanan 35 bulguluk teknik denetim raporu ("Hafize teknik denetim ve öncelikli geliştirme raporu", Claude Docs). Bu dosya planın kendisidir; ilerleme `HAFIZE_PROGRESS.md`, canlı durum `HAFIZE_RELEASE_STATUS.md` içindedir.

## Değişmez kurallar (kullanıcının sözleri)

- Yeni ücretli servis yok, ücretsiz kotalar aşılmaz, ek kullanım kredisi açılmaz.
- API anahtarları değiştirilmez, açığa çıkarılmaz. Kullanıcı verisi silinmez.
- Yetkilendirme zayıflatılmaz, kullanıcı izinleri aşılmaz.
- Test edilmemiş değişiklik canlıya alınmaz. Gerçekleşmeyen iş tamamlandı gösterilmez.
- Başka geliştiricilerin (ChatGPT/Codex, Hafize'nin kendi otomasyonu) değişiklikleri ezilmez: her işten önce `main`, açık PR'lar ve son commit'ler kontrol edilir.
- Ciddi güvenlik riski, veri kaybı, ücret veya hassas izin gerektiren kararlar için insan onayı alınır.

## Yayın yöntemi

1. Güncel `main`'den küçük dal (`hafize/claude-*`).
2. Yerel test: `npm run typecheck`, `npm run check:modern`, hesap kesintisi testleri, tam Vitest, `npm run build`, boot smoke.
3. PR, CI (Hafize quality: Node 24, Node 26, tam regresyon, Windows Chromium) yeşil olunca squash merge.
4. Render dağıtımı `hafize-render-release.yml` ile (günde 2 cron; gerekirse tek `workflow_dispatch`). Canlı SHA `/release.json` ile iş akışının kendisi doğrular.
5. Android APK derleme/imza/cihaz testi backend yayınından ayrı izlenir.

## Aşamalar ve bağımlılıklar

| Aşama | Kapsam | Bağımlı olduğu | Durum |
|---|---|---|---|
| 1 | Devir teslim, kırmızı `main`'in onarımı, kritik altyapı (Upstash tek hata noktası, /tmp SQLite kaybı, yönetim merkezi, ajan/model listeleri, görev kurtarma) | — | Tamam (14 Ara). 13 ve 26 çözüldü; 25 Ümit'in GitHub ayarında; 16 denetlendi, karar Ümit'te; 2 ve 4 açık |
| 2 | Yapay zekâ çekirdeği: model yönlendirme, NVIDIA kota yöneticisi, çok ajanlı sistem, hafıza motoru, RAG, yanıt motoru | Aşama 1 (kalıcı veri ve kota bütçesi olmadan hafıza ve ajan kurtarma kalıcı olamaz) | Sürüyor: model kimlikleri (#1439), NVIDIA günlük pay (#1440), paralel çalışma kararı (bulgu 24), araştırma atıf doğrulaması (#1448), belge RAG bölüm seçimi (#1449) |
| 3 | Tarayıcı ve bilgisayar kullanımı (DOM, ağ denetçisi, local-companion, 254 katman denetimi) | Aşama 1 (bellek), Aşama 2 (ajan bütçesi) | Sürüyor: salt okunur DOM yapısı ve ağ özeti (#1451), harita servisi denetiminde iç ağ koruması ve sunucu başına hız sınırı (#1453), katman katman harita denetimi `geo_layer_check` (#1455), yerel tarayıcı yardımcısı güvenlik incelemesi (değişiklik gerekmedi) |
| 4 | Native Android (30 alt sistem), Hey Hafize, turuncu kenar animasyonu | PR #1393 (açık); gerçek cihaz | Derleme altyapısı hazır (#1431): #1393 güncel `main` ile GitHub Actions'ta derlendi, birim testleri ve lint geçti. İmza ve gerçek cihaz testi yapılmadı |
| 5 | Proaktif otomasyon, görev yaşam döngüsü, gece bakımı | Aşama 1 (bulgu 8: kaçırılan cron), Aşama 2 | Başlamadı |
| 6 | Nihai üretim denetimi, performans, güvenlik | Hepsi | Başlamadı |

Kullanıcının ilk paketindeki "Aşama 2–7" (35 bulgu, kalıcı veri, Upstash Free Forever, yönetim merkezi/PWA, hata senaryosu testleri, merge ve yayın) bu tablodaki Aşama 1'in alt işleridir.

## Aşama 1 iş listesi (öncelik sırasıyla)

1. Kırmızı `main`'i onar, bugünkü 15 PR'ın canlıya çıkabilmesini sağla (PR #1409). ✔
2. Bulgu 1: polling başına Upstash denetim yazımını kaldır, tek Upstash devre kesicisi (PR #1410). ✔
3. Bulgu 4: sahip oturumunun Render uykusundan sonra Upstash'e bağımlı olmadan doğrulanması; `/api/models` ve `/api/agents` için hesap deposu kesintisinde kontrollü davranış.
4. Bulgu 7: zamanlama deposu kotadayken sunucunun açılışta çökmemesi. ✔
5. Bulgu 2, 19, 20, 21: istemci yoklamalarını görünürlüğe bağla; merkezi Upstash günlük bütçesi; yönetim merkezinde kota göstergesi. (19, 20, 21 ✔; 2 kısmen: cihaz paneli)
6. Bulgu 6, 23: kalıcı verinin /tmp'ye bağımlılığını kaldır (şifreli anlık görüntü + açılışta otomatik geri yükleme). Ücretsiz kalıcı depolama seçenekleri `HAFIZE_ARCHITECTURE.md` içinde. ✔
7. Bulgu 5, 14: model/ajan listeleri için önbellek, zaman aşımı, yeniden deneme. ✔
8. Bulgu 9, 10, 17: NVIDIA anahtar başına RPM kovası, 429'u anahtar geneli sinyal sayma, çalıştırma başına çağrı bütçesi. ✔
9. Bulgu 11, 12: bellek sınırları (NODE_OPTIONS, Chromium bayrakları). ✔
10. Bulgu 13: self-development kuralındaki 3000+ satır şartının kaldırılması (#1443). ✔
11. Hata senaryosu regresyon testleri (kullanıcı listesi `HAFIZE_TEST_MATRIX.md`).

## Kapsam dışı ama plana eklenenler

- `main` için zorunlu kalite kontrolü: #1408 kırmızı CI ile merge edildi. Dal koruması GitHub ayarıdır; kullanıcıya önerilecek.
- Gece kalite işinin (`quality.yml` schedule) ve Render sürüm cron'unun aynı `main`'i doğrulaması zaten var; ikinci bir bakım sistemi kurulmayacak.

## ChatGPT geliştirme geçmişinden gelen kapsam (14 Aralık 2026)

Kaynak: Ümit ALGAN'ın paylaştığı `Hafize_ChatGPT_Gelistirme_Gecmisi.txt`. Dosyadaki iddialar GitHub ile karşılaştırıldı; tamamlanmış işler tekrarlanmayacak.

| Konu | Dosyadaki durum | GitHub'da doğrulanan durum (14 Ara) |
|---|---|---|
| PR #1391 aktif sekme bağlamı | Merge, canlı | Merge `15eba12`; şu anki canlı sürümün içinde |
| PR #1392 görsel bağlam güvenilirliği | Merge, canlı doğrulama bekliyor | Merge `ca42b01`; `5ae3516` ve sonraki sürümlerle canlıya çıktı |
| PR #1393 native Android temeli | Açık, Android derlemesi yok | Açık (`hafize/auto-native-android-foundation-20261211`, `83fb378`). Güncel `main` ile birleştirilmiş kopyası GitHub Actions'ta derlendi: birim testleri, debug APK ve lint geçti (koşu 49274855897). İmzalanmadı, cihazda denenmedi. PR'ın kendisi Hafize otomasyonuna ait; üzerine zorla yazılmadı |
| DOM analizi, otonom bilgisayar kullanımı, Network Inspector, 254 katmanın otomatik testi | Kısmen | DOM ve ağ özeti salt okunur (#1451); katmanların tek tek testi `geo_layer_check` (#1455). Otonom bilgisayar kullanımı bilerek kapsam dışı: yerel yardımcı yalnız harita alanlarında tarayıcı, işletim sistemi erişimi yok |
| Hey Hafize uyandırma motoru | Tasarım | Kodda yok (Aşama 4) |

### 30 alt sistem (Aşama 4 ve 5'in hedef mimarisi)

Hafize Core, Wake Intelligence, Voice, Orange Edge, System Assistant, Screen Intelligence, Computer Use, Application Intelligence, Context, Visual, Task Orchestrator, Reasoning, Model Router, Verification, Recovery, Learning, Memory, Predictive, Proactive, Notification, Network, Device, Cross-Device, Offline, Energy, Security, Permission, Privacy, Self-Diagnostics, Update.

Backend'de zaten karşılığı olanlar (yeniden yazılmayacak, mobil istemci bunlara bağlanacak): Model Router (`lib/model-router.ts`), Memory (hafıza motoru ve şifreli yedek), Proactive (izleyiciler, zamanlamalar), Recovery (görev kapsülü, ajan günlüğü), Notification (web push). Mobilde sıfırdan yazılacaklar: Wake, Voice (yerel), Orange Edge, System Assistant, Screen, Device, Cross-Device kimliği, Offline, Energy, Permission ve Privacy merkezi.

### Teknik kararlar (dosyadan, korunuyor)

- Uyandırma: üç katman (ses etkinliği algılama, anahtar kelime tespiti, uyandırma doğrulaması), cihaz üzerinde sherpa-onnx / ONNX Runtime. Sürekli `SpeechRecognizer` yok; buluta sürekli ses gönderilmez. OpenWakeWord kullanılacaksa önce lisansı kontrol edilir. Eğitilmemiş model "hazır" gösterilmez.
- Üç uyandırma yolu: `VoiceInteractionService` (sistem asistanı), yerel mikrofon servisi, kısayollar. Cihaz yetenek kaydı hangisinin kullanılacağını seçer.
- Ekran: AssistStructure / AssistContent, OCR ve görsel; MediaProjection her oturumda ayrı onayla. Sınırsız Erişilebilirlik denetimi yok (Play politikası).
- Uygulama bağdaştırıcı SDK'sı; görev yaşam döngüsü ALGILA → … → RAPORLA; doğrulama motoru Planlandı → Başlatıldı → Uygulandı → Doğrulandı.
- Cihazlar arası: cihaz başına kimlik; "hepsini durdur" komutu; gizlilik merkezi.
- APK yayın zinciri backend dağıtımından ayrı; imzalama anahtarı CI'a konmaz, uygulama kendi APK'sını değiştiremez.
- Ücretsiz yığın: Kotlin, Compose, ONNX, NVIDIA NIM, Groq, Render, FCM, GitHub Actions.

### Gerçek cihazda ilk kanıtlanacak dört şey

1. Hafize sistem asistanı olarak seçilebiliyor.
2. "Hey Hafize" algılanıyor.
3. Turuncu kenar animasyonu açılıyor.
4. Ses backend'e ulaşıp yanıt dönüyor.

### Üretim hedefleri (ölçülmeden "başarılı" denmeyecek)

Uyandırma doğruluğu ≥ %95; 10 saatte birden az yanlış uyanma; animasyon başlangıcı < 150 ms; ≥ 60 FPS; yerel komut < 500 ms; günlük ek pil tüketimi < %3.

### Android derleme altyapısı (karar)

Bu çalışma ortamında Android SDK yok. Depo herkese açık olduğundan GitHub Actions dakikaları ücretsiz: `.github/workflows/hafize-android.yml` (#1431) `mobile/android` değiştiğinde birim testlerini, lint'i ve imzasız debug APK'yı çalıştırır, APK'yı 7 gün saklar. Gizli anahtar kullanmaz. İmzalı sürüm ve gerçek cihaz testi ayrı ve insan onaylı adımlardır.

## Devam programı (Ümit, 14 Aralık 2026 16:32)

Program sonlandırılmadı. Dokuz madde ve durumları:

1. #1393 birleştirme ve Android'in devamı: birleşti (#1393, #1461). Kalan: Hey Hafize uyandırma motoru, Türkçe yerel uyandırma modeli, turuncu kenar motoru, gerçek zamanlı sesli sohbet, sistem asistanı tümleşmesi, ekran/kamera zekâsı, uygulama bağdaştırıcı SDK, cihazlar arası görev devri, çevrimdışı kip, pil, güvenli güncelleme; 30 alt sistemin yeniden incelenmesi. Gerçek cihaz testleri ayrı listede.
2. Şifreli kalıcı yedek: kodlandı ve canlıda (#1462); etkinleşmesi Ümit'in kurulumuna bağlı. 1 Ocak'tan sonra Upstash birleştirmesi doğrulanacak.
3. Hafize'nin kendi zamanlayıcısı: kural telafisi canlıda (#1463). Kalan: proaktif izlemeler ve gece bakımı için aynı telafi ve bütçe; Ümit'in uyandırma kurulumu.
4. Eski PR'lar: `docs/HAFIZE_OLD_PR_REVIEW.md`.
5. Zekâ motoru: yapılacak.
6. Tarayıcı ve bilgisayar kullanımı (gezinme, tıklama, form, sekmeler, dosya, yerel Windows bağlantısı, 254 Başkent CBS katmanı denetim altyapısı): yapılacak.
7. Proaktif Hafize (sohbette tıklanabilir görev önerileri, ilerleme paneli, geçmiş, onay): yapılacak.
8. Altı paketin tam eksik analizi: ilk tam geçiş `docs/HAFIZE_GAP_ANALYSIS.md` (yedi durum sınıfı, kanıtlı); sonraki uygulama sırası oradadır.
9. Sürekli geliştirme: rutin, güvenli, geri alınabilir kararlar sorulmadan; ücret, veri kaybı, güvenlik riski ve yeni hassas izin Ümit'e soruluyor.

## Canlı tarayıcı ve bilgisayar kullanımı programı (17 Aralık 2026)

Kaynak: Ümit ALGAN'ın 17 Aralık 2026 tarihli 20 bölümlük talebi.

- P0: sohbet modeli + gerçek oturum ✔ (#1621, canlı; gerçek model üretim denemesi açık); aynı sekmede devir sürekliliği ✔ (#1619, #1621); güvenlik ve işlem doğrulaması ✔ (iki aşamalı doğrulama, onaylı tek gönderim, hassas sayfa engeli).
- P1: çoklu sekme araştırması; yerel + bulut motor seçimi; form, dosya ve giriş devri; Browser Intelligence ve Network Inspector.
- P2: sesle tarayıcı komutları; PWA/Android; ölçülmüş performans ve üretim denetimi.
- Değişmez kurallar: ek ücret yok, ücretli kaynak yok, kota aşımı yok, kullanıcı verisi silinmez, güvenlik politikaları zayıflatılmaz, site korumaları aşılmaz, sahte araç sonucu yok.

## 25 Aralık 2026 — doğrulanmış üretim kontrol noktası

Bu bölüm 25 Aralık 2026 tarihli GitHub, Actions ve Render denetimine göre eklenmiştir. Eski tarihli durum notları kendi tarihleri için korunur; aşağıdaki kayıt onların yerine geçmez.

- **Main:** `fc36a58bccd6e8fa9ca6556b507d1654ae4fa6d4`.
- **CI:** `51780965390` — Node 24.21, Node 26.10, tam Vitest regresyonu ve Windows Chromium kontrolleri başarılı.
- **Render ana servis:** `hafize-free`, `dep-dcn5jvuk1f9s73fsbing`, `fc36a58...`, durum `live`. Free plan, 512 MB, tek instance, otomatik deploy kapalı.
- **Birleşen iyileştirmeler:** #1723 NVIDIA anahtarı 401 sonrası sağlayıcı çapında bekletme; #1728 Türkçe kodlama ajanı komut normalizasyonu ve sahip-komutlu salt-okunur katalog; #1729 FreeLLM dizin snapshot'ı; #1731 backend/worker kaynak parmak izi karşılaştırma sözleşmesi; #1732 Model Lab salt-okunur model kabiliyet metaverisi.
- **Ücretsiz çalışma:** katalog/metaveri yalnız bilgi amaçlıdır; model yönlendirmesini veya sağlayıcı etkinleştirmesini otomatik değiştirmez. Ücretli OpenCode Go/Zen ve resmi olmayan DeepSeek Web gateway HOLD'dadır.

### Sıradaki öncelikler

1. Upstash 429/5xx/kota ve bağlantı kesintisinde sahip oturumu kurtarma akışını, gerçek yapılandırma ve gizli anahtarları açığa çıkarmadan doğrula.
2. GitHub şifreli yedek hedefinin gerçekten yapılandırıldığını, snapshot read-back ve izole boş-disk restore tatbikatını kanıtla; hedef yoksa etkin deme.
3. Browser-worker `/health` ile backend `/api/browser/versions` kaynak fingerprint eşleşmesini gerçek ortamda doğrula. Git SHA eşitliği kabul kriteri değildir.
4. Gerçek sahip oturumuyla sohbet, görev, hafıza, yönetim ve connector akışlarını; gerçek telefonla ses ve Android davranışını kabul testine al.
5. Genel amaçlı çok sekmeli browser'ı yalnız ayrı sandbox/egress sınırı ve credential izolasyonu kanıtlandıktan sonra ele al.
6. Bağımsız Türkçe holdout, görev kurtarma/duplicate-mutation ve performans ölçümlerini yeni kanıtla tamamla.

**Tamamlandı iddiası yok:** Canlı Render deploy kaydı, her oturum/cihaz/backup/browser/agent akışının gerçek kullanıcı doğrulaması anlamına gelmez.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — gerçek zamanlı ses paketi: #1743
- #1743, 589c20778ade3b3e29c6b3f305dfd24fc307f126 merge commit'iyle main'e alındı.
- NIM batch capture endpoint'i sabit 850 ms RMS sonlandırması yerine bounded preroll, onset confirmation, start/continuation hysteresis ve 1.3–1.8 sn aralığında sınırlı sessizlik hangover'ı kullanıyor.
- NIM yakalama oturumu artık istenen, tarayıcıca desteklendiği bildirilen ve MediaStreamTrack.getSettings() ile uygulandığı bildirilen mikrofon işleme ayarlarını birbirinden ayırıyor. Ham ses, cihaz kimliği veya kullanıcı metni yayınlanmıyor.
- NIM ASR hâlâ WAV yüklemeli batch transkripsiyondur. Bu paket streaming ASR, gerçek akustik AEC veya Android/iPhone full-duplex sağlamaz.
- Mobil cihazlarda mevcut güvenli half-duplex geri dönüşü korunur. Görünüm, CSS/HTML/SVG ve ses arayüzü değiştirilmedi; ücretli servis veya bağımlılık eklenmedi.
- PR CI: Node 24.21.0, Node 26.10.0, tam Vitest, Windows Chromium, production build, backend smoke ve dependency audit başarılı.
- Kalan hedefler: fiziksel Android/iPhone loopback ve konuşma matrisi; gerçek akustik AEC ölçümü; ücretsiz ve üretim lisanslı streaming endpoint kanıtı bulunmadıkça streaming entegrasyonu yok.

- Gated Render release run 52289722008 başarılı; deployment dep-dcp4sr6c6qcc73a6magg live ve SHA 589c20778ade3b3e29c6b3f305dfd24fc307f126 ile eşleşiyor. /release.json ve /api/health/live release doğrulayıcısı tarafından kontrol edildi.
 
## 28 Aralık 2026 — Türkçe ASR sonuç bütünlüğü ve canlı yayın (#1747)

- PR #1747 squash-merge edildi: 5a6f62a188f228a52ade6e10149cd9ef473cee48.
- Web Speech sonuçları oturum bazında resultIndex tabanlı biriktiriliyor; final, interim ve stable interim ayrı tutuluyor.
- Final + interim aynı tanıma oturumu sonunda gelirse final metin bounded bir tamponda korunuyor. Kullanıcı devam ederse sonraki recognition oturumunun final parçalarıyla tek mesaj hâline geliyor; devam gelmezse yalnızca final metin gönderiliyor. Böylece interim otomatik gönderilmiyor.
- Sentetik regresyon: resultIndex slot güncellemesi, finalizasyon, echo slotlarının korunması, düzeltme, iki oturum arasında devam ve bounded final flush.
- PR kalite çalışmaları #52296985757 ve #52296976333, main kalite #52297339237 başarılı; Node 24.21.0 / 26.10.0, full Vitest, Windows Chromium, typecheck, production build, backend smoke ve dependency audit geçti.
- Render gated release #52297617186 başarılı; deployment dep-dcp5jjrtqb8s739rh7bg live ve main SHA ile aynı. Health, release revision, ana sayfa ve anonim API erişim kontrolleri doğrulandı.
- Son release ölçümü: açılış 7,5 sn, bellek 148 MB / 512 MB, ana sayfa p50 151 ms, health p50 146 ms, istek başarı %100, işlev kontrolleri 3/3. Bunlar ASR/TTS gecikmesi değildir.
- Sınırlar: gerçek ses WER/CER ve ASR p50/p95 ölçülmedi; Android/iPhone fiziksel full-duplex ve AEC loopback NOT RUN; NIM ASR batch kalır.
- Silero VAD + ONNX Runtime Web araştırma adayıdır; Hafize'ye henüz eklenmedi. Kesin model artifact/lisansı, gerçek mobil maliyet ve kabul testi olmadan etkinleştirme yok.
- NVIDIA Parakeet streaming yeteneği gösterse de NIM hosting RAM/GPU ihtiyacı Render Free 512 MB ile uyuşmuyor; sürekli ücretsiz production hakkı kanıtlanmadığı için entegrasyon yapılmadı.
- Upstash backup kotası baskısı loglandı; bir saatlik retry ile çağrı ertelendi, 49 bellek reconcile/verify/restore edildi. Ücretli plana geçilmedi.
