# Hafize devir notu

## 18 Aralık 2026 · Sekme durumu, görev sözlüğü, Türkçe havuz

Sekme durumu `browser-worker/session.mjs` (`READ_TAB_STATE`, `tabState`, `restoreTabState`); hassas alan listesi aynı ifadede, genişletilirken gerçek tarayıcı senaryosuna örnek ekleyin. Görev durumları `lib/task-lifecycle.ts`; yeni bir `abortReason` eklenirse eşlemeye de ekleyin. Türkçe havuz `tests/eval/turkish-routing-pool.json`: ayarlama yalnız `split: dev` hataları üzerinden yapılmalı, ayrık cümlelere bakarak kural yazılmamalı; havuzu genişletirken `lib/turkish-routing-eval.test.ts` çakışma denetimi koşar.

## 18 Aralık 2026 · Motor sürümleri, gerçek tarayıcı testi, motor yöneticisi

İşçi veya yardımcı dosyası eklerken `browser-worker/fingerprint.mjs` içindeki `WORKER_FILES` / `COMPANION_FILES` listesini güncelleyin; test Dockerfile kapsamını denetler. Canlı sekme başlangıç mesajları `public/typed/engine-manager.ts` içinden gelir; yeni motor eklenirse oraya eklenmeli. Gerçek model + gerçek Chromium denetimi `lib/browser-e2e-check.ts`; sunucu yolu `/api/models/status/browser-e2e` (sahip, 30 dk). Sunucunun içe aktardığı iki işçi modülünün türleri `browser-worker/*.d.mts` dosyalarında.

## 17 Aralık 2026 · Kaynak bütçesi ve kısa ses komutları

#1637 `6a2eab5` ve #1638 `f297e1d` canlı. Yeni bir sınır eklerken veya değiştirirken `public/typed/resource-budget.ts` tablosunu da güncelleyin; `lib/resource-budgets.test.ts` farkı yakalar. Kısa komutlar `browser-agent-driver.ts` içindeki `quickMove`: yalnız `state.web`, `steps===0` ve devir değişikliği yokken; reddedilen adımda modele düşer. Yeni kalıp eklemek için önce `browser-quick-move.test.ts`'e belirsiz örnek ekleyin.

## 17 Aralık 2026 · Niyet ölçümü, sayfa tabloları, açılış ve işçi denetimi

#1631 `b54eb17`, #1632 `415721c`, #1633 `dbbba96`, #1635 `6464e78` canlı; #1634 `eb30ec6` yalnız test. Sayfa tabloları ve teklifler `browser-worker/shared-tab.mjs` içindeki `observePage` web dalında toplanıyor, `pageFacts` ile temizleniyor; istemcide `validPageFacts`, sunucuda `parseStepRequest` aynı sınırları yeniden denetliyor (yalnız web sayfasında). Açılış yeniden denemesi `lib/headless-browser.ts` içinde `retryableStart`: yalnız `localSandbox` ve açılış/bağlantı zaman aşımı. İşçi commit'i `RENDER_GIT_COMMIT`'ten okunuyor; denetim rotası `POST /api/models/status/browser-worker` sahip oturumu ve CSRF ister, 60 sn bekleme süresi var, işçiye jeton göndermez. İşçiyi otomatik yoklamayın: ücretsiz örneği uyandırır. Sıradakiler: gerçek model ile tarayıcı uçtan uca koşu (sahip), ses komutunun cihaz denemesi, işçinin yeniden dağıtılması (sahip), performans bütçeleri.

## 17 Aralık 2026 · Açılır pencere, kaynak ve tam ekran

#1627 `78e9961`, #1628 `d0286b1`, #1629 `099844c` canlı. Açılır pencere: `lib/headless-browser.ts` her tarayıcı açılışında `Target.setDiscoverTargets` açar; `openPage` kendi bağlamındaki diğer sayfa hedeflerini en geç 1,5 sn içinde kapatır ve adresi `onPopup` ile verir. `browser-worker/session.mjs` (`adoptPopups`) bunu yalnız genel web oturumunda `tabOps.open` ile korumalı sekmeye çevirir; kare `popup: opened|limit|refused` taşır. Kaynaklar: `public/typed/browser-agent-driver.ts` (`rememberPage`, `researchNote`, `formatOutcome`). Tam ekran: `browser-handoff.ts` (`full`, `fit`) ve `browser-panel.css` `.hz-handoff-full`.

## 17 Aralık 2026 · Genel web ve canlı sekme

#1623 `806ab0e`, #1624 `b973223` ve #1625 `b86aadf` canlı. Genel web yalnız yerel yardımcıda (`browser-worker/local-companion.mjs`, varsayılan açık, `--no-general-web` ile kapanır) ve sunucu anahtarı `HAFIZE_BROWSER_GENERAL_WEB` (`off` kapatır). Katmanlar `browser-worker/policy.mjs` (`publicWebUrl`, `connectTarget`), `egress.mjs` (IP sabitleme), `shared-tab.mjs` (adım şekilleri, gezinme), `session.mjs` (sekmeler, sahip işlemleri). Model adımı `lib/browser-agent-step.ts`, panel `public/typed/browser-agent-driver.ts` ve `browser-handoff.ts`. Sahip için bekleyenler: depoyu çekip yerel yardımcıyı yeniden başlatmak, yönetim merkezinde “Canlı sekme ajanını sına” düğmesi, sohbette “Google'ı aç” denemesi. Sonraki: `target=_blank` pencereleri, kaynaklı araştırma raporu, panel tam ekran/duraklat, ses komutları için cihaz denemesi.

## 17 Aralık 2026 · Ortak Office üretimi

#1614 de498cf (2541 test), #1615 3ff3a7c (2544 test) birleşti. Bu takip paketi mevcut XLSX ZIP paketleyicisini paylaşan gerçek DOCX, sunucu tarafından seçilen format, şifreli geçici teslim ve sahip izolasyonu. Eski XLSX satırları migration varsayılanıyla korunur. PPTX/PDF, kalıcı dosya deposu, gerçek model ve fiziksel Office testleri açık. Render live 556df39.

## 17 Aralık 2026 · Üretkenlik ve ücretsiz kota

#1611 072f609 ile tip düzeltmesi sonrası, #1612 382b330 ile 2534/2534 ve dört kontrol sonrası birleşti. Gerçek XLSX oluşturucu `public/typed/xlsx-write.ts`; Dosya Analizi ekranında yerel indirme (görünen tablo, grup toplamları sayısal ve ortalama gerçek formül). Sohbetten genel belge üretimi, Word/PPT/PDF, Excel uygulamasında fiziksel kabul ayrı. #1613 aynı disk muhasebesi; yedekten disk kaybı sonrası sayaç geri getirme ve süreçler arası uzak uzlaştırma açık. 380000 yerel aylık arka plan sınırı sağlayıcı faturası değil; yeni Upstash çağrısı yok. Sonraki: yetkili sohbet artifact teslimi ve bağımsız Türkçe değerlendirme, ses fiziksel kabulü. Render live 556df39.


## 17 Aralık 2026 · Zekâ ve çalışma motoru

#1606, #1607 ve #1608 birleşti. Son #1608 CI 50003533318, 340 dosya/2524 test; ana dal 377a7f8. #1607 ölçümler ses ayarlarında oturum içi; ham ses/metin yok, fiziksel duyulma ölçülmedi. Bu takip paketi planlayıcı iptali ve korunan token/süre muhasebesi. Tam disk kaybı bulut kontrolü kodu merge, gerçek özel depo kabulü ve ayrı süreç koordinasyonu açık. Son Render 556df39. Sonraki: gerçek ses ve uzun görev kabulü, bütçe kesintileri, Türkçe genelleme ve artifact.


## 17 Aralık 2026 · Bulut durdurma devamı

#1604 (d89c7e2), #1605 (ce00105) yeşil CI sonrası birleşti. #1606'da yalnız mevcut özel GitHub yedek deposunun ayrı kontrol dalı kullanılır; eski snapshot'lar ve kaynak repo değişmez. İlk açılışta marker yoksa otomasyonlar bekler, sahibin Ayarlar → Gelişmiş → Acil durdurma → Devam et onayı gerekir. Başlangıç/işlem kalıcılığı testleri sentetik; gerçek bulut ve süreçler arası anlık durdurma ayrı kabul. Upstash-only kurulum yerel kalır. Sonraki: ayrı süreç koordinasyonu, ses ve çalışma motoru. Canlı Render 556df39.


## 17 Aralık 2026 · Son devralma

#1596, #1598 ve #1600 main'e birleşti (768e148, 64e7746, 24e948f). #1597'nin tam içeriği #1598'de korundu. Kabul edilen yeni kullanıcı talimatı checkpoint'e hemen yazılır; eski yürütme kopyası bunu silemez. Otomatik mutasyon tekrarına izin verilmedi. #1602 ikincil yedek kurtarma ve 20 talimatlı görev geri yükleme paketidir; CI ve canlı yayın ayrı kanıtlanmalı. Sonraki: görev kesintisi uçtan uca kabulü, bağımsız doğrulama ve ses aşama ölçümü.

## 17 Aralık 2026 · Güncel devir

#1591–1593 main'e birleşti; 5b3e37d ana dal kalitesi 2499/2499. #1590'ın kodu #1593 içinde korunarak eski PR kapatıldı. #1594 test fixture düzeltmesi dört zorunlu kontrolden sonra 9aa4dc0 ile birleşti. Render live kaydı 52c8784; yeni yayını korumalı workflow ile doğrula. [Birleşik kabul matrisi](HAFIZE_TEST_MATRIX.md) güncel iş sırasını ve kanıt ayrımını içeriyor. Fiziksel cihaz ve NVIDIA laboratuvarı hâlâ kullanıcı müdahalesi bekliyor.

## 16 Aralık 2026 · Claude Duet için başlangıç

- #1549: 2343/2343 test, dört zorunlu kontrol ve merge 3c15e07. Takip paketi: agent_delegate/tasks içindeki useDependencyReports ile araçsız, sınırlı doğrudan ön koşul sentezi. Mevcut rapor güvenlik sınırı kırpma öncesi uygulanır. Kalıcı checkpoint, genel araç grafiği ve bağımsız gerçek model değerlendirmesi henüz açık. Son doğrulanan Render sürümü 5d91638.

- #1548, 2338/2338 test ve dört zorunlu kontrol ile 08df9f8'e merge edildi. Sonraki uzman görev grafiği paketi mevcut agent_delegate/tasks aracı içinde yalnız salt okunur uzmanların ön koşullarını çalıştırır. Geçersiz grafiği başlamadan reddeder, başarısız bağımlılıkları atlar, bağımsız sonuçları korur. Kalıcı görev grafiği/checkpoint, rapor içeriği aktarımı ve genel araç grafiği henüz yok. CI ve Render yayını ayrıca doğrulanmalı; son doğrulanan canlı sürüm 5d91638.

- #1547: düzeltilen dört zorunlu kontrol yeşil, `9aa533b` ile merge edildi. Son Render kaydı 5d91638; yeni yayın doğrulanmadı. Yeni uzman ekip kanıt paketi ve çevrimdışı kabul matrisi CI bekliyor. Bu kapsam, gerçek model kalitesi veya fiziksel Android kabulü değildir.

- ChatGPT takip: #1544–#1546 ana dala birleştirildi; son birleşme 489cb1f. Yeni Render yayını henüz doğrulanmadı. Model orkestrasyonunda kesin ortak çağrı bütçesi ve dürüst kota duruşu takip PR'ında; CI kanıtı olmadan tamamlandı sayma. Fiziksel Android ve canlı sağlayıcı karşılaştırması hâlâ açık.

Önce [devir dökümünü](docs/HAFIZE_DEVIR_2026-12-16.md) ve [canlı kaydı](HAFIZE_RELEASE_STATUS.md) kontrol et. #1538–#1542 birleştirildi. 14 Aralık notlarında bekliyor denen Android temeli, kişisel uyandırma, TTS, yedek bağlantısı ve yerleşik bakım artık ana dalda. Ücretli kaynak, üretim imzası veya koruma istisnası eklenmedi.

- Kullanıcının onayladığı kapsam, kendi başlattığı oturumun uygulama değişince sürmesi, bildirimdeki Durdur ile bitmesi ve kilitte kapanmasıdır. Dinleme kendiliğinden başlamaz. Kişisel eşleştirme cihazda kalır. Emülatör doğrulaması dil ve pil ölçümünü kapsamaz.
- Gece denetimi Hafize sunucusunda çalışır. GitHub kalite ve yayın iş akışları ayrı izlenir. Hafize Main Protection yürürlükte kalır.
- Firebase'in eski yönlendirme sitesi 429 depolama kotası verdi. Adres Render'a 302 yönlendiriyor. Eski sürümleri veya yedekleri otomatik silme.
- Yalnız belge içeren sonraki birleşme ana dalın SHA'sını ilerletebilir. Canlı sürümle farklıysa önce çalışan dosyaların farkını kontrol et.

Yeni bir oturum (insan ya da yapay zekâ) işe buradan başlar: önce bu dosyayı, sonra `HAFIZE_PROGRESS.md` ve `HAFIZE_RELEASE_STATUS.md` dosyalarını oku.

## 14 Aralık 2026 akşam durumu (Claude)

- Program bitmedi; Ümit 16:32'de dokuz maddelik devam programı verdi (`HAFIZE_MASTER_PLAN.md`, "Devam programı").
- Canlı: `23319e9` (#1463), Render sürüm işi 49341448580, SHA ve üç işlev kontrolü doğrulandı.
- Birleşenler: #1393 Android temeli, #1461 sesli yanıt, #1462 GitHub yedeği, #1463 kural telafisi.
- Ümit'ten beklenenler: yedek deposu, ince ayarlı anahtar ve iki Render değişkeni (`docs/HAFIZE_BACKUP_GITHUB.md`); cron-job.org uyandırması (`docs/HAFIZE_SCHEDULER.md`); #1359 (Retake), #1315 (Adobe), #906 (GitHub App) için karar.
- Eski PR incelemesi: `docs/HAFIZE_OLD_PR_REVIEW.md`.

## 14 Aralık 2026 program sonu durumu (Claude)

- Canlı: `8bbebdb` (#1455), Render sürüm işi 49295316490, SHA ve üç işlev kontrolü doğrulandı. Sonraki birleşmeler (#1456-#1459) yalnız belge, CI ve test; canlı sunucu kodunu değiştirmedi.
- 1-3. aşamalar canlıda. 4. aşama: Android sesli yanıt `claude-android-tts` dalında, derleme ve testler geçti; ana dala girmesi #1393'ün birleşmesine bağlı (Ümit'in kararı). Gerçek telefon testleri ve Hey Hafize yapılmadı, liste `HAFIZE_TEST_MATRIX.md`'de.
- 5. aşama: GitHub zamanlamaları saatlerce gecikiyor (bulgu 36); gecikme artık her koşuda kaydediliyor. Proaktif izlemeler Upstash kotası yüzünden 1 Ocak 2027'ye kadar kaydedilemiyor.
- 6. aşama: araç izni testi onarıldı ve CI'da (#1459); bulgu 31 ve 33 ölçüldü, büyük yeniden düzenleme yapılmadı.
- Ümit'ten beklenenler: #1393'ün birleşmesi; hafıza yedeği yöntemi (bekle / WebDAV / özel GitHub deposu); 1 Ocak sonrası şifreli yedeğin doğrulanması; isterse ücretsiz dış saatlik uyandırma.

## 14 Aralık 2026 devir doğrulaması (Claude)

ChatGPT'nin bildirdiği durum GitHub üzerinden yeniden kontrol edildi:

| İddia | Doğrulanan durum |
|---|---|
| PR #1391 merge edildi, canlıda doğrulandı | Doğru. Canlı commit `15eba12` = #1391 merge commit'i (Render sürüm işi 13 Ara 19:55 UTC kaydı: "canlı 15eba12, ALREADY_LIVE"). |
| PR #1392 merge edildi, canlı doğrulama bekliyor | Merge edildi (14 Ara 06:45 UTC). Canlıda değil: sonraki tüm sürümler kırmızı `main` yüzünden çıkamadı. |
| PR #1393 native Android kaynakları, derleme ve cihaz testi yok | Doğru. PR açık, 20 dosya, +682 satır. Kendi açıklaması: Android SDK yok, native derleme ve cihaz testi yayın engeli; hotword modeli, sürekli mikrofon, kimlikli sohbet ve TTS yok. |
| 1.901 otomatik test başarılı | Güncel yerel koşu: 1944 Vitest testi geçti (artı betik testleri). |
| Otonom tarayıcı, DOM Intelligence, Network Inspector, Hey Hafize tamamlanmadı | Kodda bunlara ait üretim bileşeni bulunmadı; tarayıcı işçisi tek alan adıyla sınırlı. |

Ek bulgular:

- 14 Aralık sabahı #1394–#1408 (15 PR) merge edildi; ChatGPT konuşmasında anılmıyor olabilir. Bunlar korunuyor.
- #1408 kırmızı CI ile merge edildi ve `main`'i kırdı; #1409 ile onarıldı.
- ChatGPT paylaşım bağlantısı bu ortamdan okunamadı; kullanıcı konuşmayı metin dosyası olarak verdi (14 Ara 11:16 UTC). Dosya okundu, GitHub ile karşılaştırıldı ve kapsam `HAFIZE_MASTER_PLAN.md` içine işlendi.
- Android SDK bu ortamda yok; Android derleme ve testleri GitHub Actions'ta (`hafize-android.yml`) koşar. #1393'ü güncel `main` ile denemek için `hafize/claude-android-build-check` dalı açıldı; #1393'ün kendisine yazılmadı.
- Render'a bu ortamdan doğrudan erişim yok (ağ politikası). Canlı SHA, Render sürüm iş akışının günlüğünden okunuyor.
- Upstash ücretsiz kotası 10 Aralık'ta doldu, 1 Ocak'ta sıfırlanıyor (kullanıcının e-postaları).

## Eş zamanlı geliştirme uyarısı

Depoda başka otomasyonlar da PR açıyor (`hafize/auto-*` dalları, gece bakımı). Her işten önce:

```
gh api 'repos/umitalgan061-sudo/hafize/pulls?state=open&per_page=100' --jq '.[] | "\(.number) \(.head.ref) \(.updated_at)"'
gh api repos/umitalgan061-sudo/hafize/commits/main --jq .sha
```

### Kontrol noktası takip notu (16 Aralık 2026)

Yerel ajan kontrol noktası belirsiz mutasyon sınırını kayıpsız uygular; eski yerel kayıtlar yeni görev açılırken silinmez. 2000 kayıt sınırında yeni görev reddedilir; kullanıcı verisini silme veya kota artırma yapılmaz. Kalıcı uzman grafiği ve otomatik yeniden planlama henüz açık. #1550 ayrı dalında CI sorunları gideriliyor, yeni canlı yayın doğrulanmadı.


### 16 Aralık 2026 — Bağımlılığa göre hazır uzman yürütme

#1550 ve #1551 birleştirildi. Mevcut salt-okunur uzman grafiğinde topolojik dalgalar yalnız doğrulama için kullanılır; her düğüm sadece kendi ön koşullarının sonucunu bekler. İlgisiz yavaş uzman hazır sentezi engellemez. Her düğüm tek çağrı yolu, mevcut ortak bütçe, yetki, kayıt ve iptal sınırlarıyla çalışır. İki çevrimdışı kabul testi: yavaş bağımsız dal ve iptal sırasında bekleyen dal. Kalıcı grafik, otomatik alternatif uzman seçimi ve gerçek model kalitesi bu paketin kapsamı değil. CI ve canlı yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Açık onaylı embedding geçişi

Mevcut özel hafıza için kullanıcı başlatmalı geçiş akışı eklendi. Yalnız yapılandırılmış hedef model, en çok iki kayıt/işlem, tek eşzamanlı işlem ve 30 sn bekleme. Model kimliği ve boyut/sonluluk kontrolü, eski vektörü ancak yeni vektör geçerli ve kayıt değişmemişse atomik değiştirme. Ortak/kamu kayıtları ve bağlayıcı oturumu kapsam dışı. Sağlayıcıya gönderilebilecek not metni için UI açık onay ister; otomatik eski kayıt aktarımı yok. Yeni servis, ücret, anahtar veya izin yok. Gerçek sağlayıcı ile geçiş kullanıcı onayı ve erişim gerektirir; sentetik testler kalite ölçümü değildir. CI ve yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Güvenli uyarlanabilir uzman sentezi

Mevcut agent_delegate görev grafiğinde yalnız araçsız rapor sentezi için isteğe bağlı yedek uzman ve farklı gerçek model kimliği koşulu. Yedek görev grafiğinde başka yerde kullanılamaz, ek araç yetkisi taşıyamaz; yalnız eksik/geçersiz model yanıtında veya aynı model kimliği tespitinde bir defa denenir. Kota, iptal, yetki ve belirsiz araç hatasında tekrar yok. Her deneme mevcut ortak bütçe ve kayıt yolundan geçer, sonraki rapor gerçek uzman kökenini taşır. Farklı model kimliği olgusal doğruluk veya bağımsız kaynak kanıtı değildir. Çevrimdışı regresyonlar eklendi, gerçek sağlayıcı ölçümü ve korumalı yayın ayrı doğrulanmalı. Kalıcı uzman grafiği henüz açık.

### 16 Aralık 13.22 sonrası devir

#1550–#1555 birleşmiş; son ana dal 2c77b5e, dört zorunlu kontrol ve 2370/2370 test. Render son dağıtımı aynı SHA (`dep-dch64hss728c73c1lo2g`); doğrudan canlı HTTP testi bu oturumda yapılamadı. Decider takip paketi yalnız açık sentetik model laboratuvarı denemesi, gerçek karar yetkisi değil. Yeni sağlayıcı erişimi/ücret doğrulanana dek canlı çağrı yapılmadı. Fiziksel Android, kalıcı genel uzman grafiği ve bağımsız model kalite ölçümü açık.


### 16 Aralık 2026 — GLiNER2 sentetik erişim ve sözleşme denetimi

#1556 Decider korunarak mevcut NVIDIA laboratuvarına gliner2_probe eklendi. Resmi ücretsiz uç nokta ve Fastino span sözleşmesi incelendi; yalnız sabit yapay İngilizce e-posta ve telefon örneği gönderilir, özel metin kabul edilmez. Doğru model, etiket, metin, konum ve güven skoru denetlenir; iki tam eşleşme ve sıfır ek tespit gerekir. Sadece sonuç sayıları ve zaman kaydedilir. Mevcut ortak bütçe, devre kesici ve açık kullanıcı test yetkisi geçerli. Genel sohbet adaylarından çıkarıldı. Gerçek sağlayıcı çağrısı, Türkçe doğruluk ve gerçek özel veri anonimleştirmesi doğrulanmadı; mevcut yerel credential politikası değiştirilmedi. 1B rerank ücretsiz endpoint belgede mevcut değil, yeni ücretli çağrı yapılmadı. CI ve canlı yayın ayrıca doğrulanmalı.


### 16 Aralık 2026 — Araştırmada kopya kanıtı ağırlıklandırma

Mevcut araştırma motorunda aynı alan adı ve yeterince uzun birebir kaynak metni parmak izi geçişli kaynak grupları oluşturur. Grup başına bir ağırlık, güven puanında kopya şişmesini engeller. Çelişkili iki iddianın aynı metne dayanması halinde hüküm verilmez. Atıflar ve bibliyografya korunur, kullanıcıya kopya uyarısı verilir. Kopya grubunda tarih en erken bilinen tarihle sınırlandırılır. Bu yalnız birebir/boşluk normalize edilmiş metin eşleşmesidir; benzer haberlerin köken bağımsızlığını veya olgusal doğruluğu kanıtlamaz. Yeni API çağrısı yok. Çevrimdışı grup, çelişki ve uçtan uca araştırma testleri eklendi. CI ve yayın ayrıca doğrulanmalıdır.

## 17 Aralık 2026 — Canlı sekme model döngüsü

- Birleşti ve canlı: #1619 (ortak sekme, `71d0701`), #1620 (belgeler), #1621 (model döngüsü, `e43914a`).
- Sıradaki adımlar: sahip oturumuyla gerçek model denemesi; genel web için korumalı alan ve SSRF/DNS denetimi; çoklu sekme araştırması; giriş ekranında kullanıcıya devir; Network Inspector ve Kent Rehberi katman denetimi; sesle tarayıcı komutu; ölçülmüş performans hedefleri.
- Bulut işçisi güncellemesi sahibin Render panelinden yapılır; bu oturumun Render erişimi yok.

## 25 Aralık 2026 — güncel devir kaydı

### Kaynak ve yayın
- GitHub main: `fc36a58bccd6e8fa9ca6556b507d1654ae4fa6d4`.
- CI: `51780965390` başarıyla tamamlandı (Node 24.21, Node 26.10, tam regresyon, Windows Chromium).
- Render `hafize-free`: `dep-dcn5jvuk1f9s73fsbing`, aynı SHA, `live`. Son korumalı release run `51781215380`, güncel SHA `fc36a58...` için `/api/health/live` yanıtını doğruladı.
- Browser worker: ayrı Free servis `hafize-browser-worker`; son bilinen live deploy `dep-dcltgf61egvs73d7r3o0`, commit `165d83da6c361ed6b7fbb03d63e3508103602b40` (23 Aralık). Worker'ı gereksiz yere yeniden deploy etme. Eşleşme Git SHA değil source fingerprint ile yapılmalı; gerçek endpoint eşleşmesi henüz ölçülmedi.

### Birleşen PR'lar
- #1723 NVIDIA 401 provider cooldown
- #1728 Türkçe coding-agent komut normalizasyonu ve sahip-komutlu read-only katalog
- #1729 FreeLLM dizin snapshot ve zamana bağlı regresyon
- #1731 browser-worker source fingerprint verifier
- #1732 Model Lab read-only model capabilities

Eski PR'lar #1724, #1726, #1713 ve #1730 aynı özelliklerin güncel tabandaki yenileriyle değiştirildiği için kapatıldı. #1725 resmi olmayan DeepSeek Web gateway, #1727 ücretli olabilen OpenCode Go/Zen sebebiyle HOLD.

### Güvenli sonraki adımlar
1. Önce Upstash erişim/kota bağımlılığını gerçek sahip oturumunda ve kullanıcı verisini değiştirmeyen kontrollü testle ölç.
2. GitHub backup hedefi ve token varlığını secret değerlerini okumadan doğrula; şifreli snapshot read-back ve ayrı boş-disk restore kanıtı olmadan "backup aktif" deme.
3. Render Free `/tmp` kalıcı değildir; veri kalıcılığı hakkında kullanıcıya açık uyarı tut.
4. Browser worker fingerprint endpoint'ini gerçek ortamda doğrula; DNS/erişim başarısızsa "bilinmiyor" yaz.
5. 04:00 gece bakımının gerçek üretim logunu ve task kaydını kontrol et; test fixture loglarını üretim kanıtı sayma.
6. Gerçek sahip oturumu ve fiziksel cihaz olmadan sohbet/voice/Hey Hafize/Android kabul testi tamamlandı deme.

Tüm kod değişikliklerini ayrı branch + PR + zorunlu CI + korumalı `hafize-render-release.yml` yolu ile yap. Secret veya kullanıcı verisi okumadan çalış; kullanıcı kotasını tüketen canlı model ölçümü başlatma.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — ses paketi devir notu (#1743)
- Main merge: 589c20778ade3b3e29c6b3f305dfd24fc307f126.
- PR: https://github.com/umitalgan061-sudo/hafize/pull/1743
- PR CI push ve pull_request akışları başarılı; Node 24.21, Node 26.10, full Vitest, Windows Chromium, build, backend smoke ve dependency audit geçti.
- Kodda NIM batch endpoint VAD güçlendirildi ve applied microphone processing diagnostics eklendi. Browser SpeechRecognition ve mevcut desktop interim barge-in davranışı değiştirilmedi.
- Render service srv-dc1valbl550s73flt7rg, Free plan, tek instance, autoDeploy=no, gated release workflow korunur. Deployment dep-dcp4sr6c6qcc73a6magg live ve SHA 589c20778ade3b3e29c6b3f305dfd24fc307f126 ile eşleşti; release run 52289722008 /release.json ve /api/health/live doğrulamasını geçti. Aynı commit için ikinci deploy başlatma.
- Sonraki yüksek öncelik: gated release sonucu; ardından fiziksel Android Chrome / iPhone Safari kabul matrisi ve gerçek acoustic loopback ölçümü. Bunlar olmadan mobile full-duplex veya acoustic AEC tamamlandı deme.
- NVIDIA realtime ASR ancak üretim kullanım hakkı ve sürdürülebilir ücretsiz host birlikte kanıtlanırsa yeniden değerlendirilmeli.
 
## Handover — 28 Aralık 2026 (#1747)
- Current main/live SHA: 5a6f62a188f228a52ade6e10149cd9ef473cee48.
- Merged PR: #1747 (voice transcript resultIndex/session carry). Branch feat/voice-asr-result-accumulator-20261228.
- Render release: run #52297617186 success; deployment dep-dcp5jjrtqb8s739rh7bg LIVE; /api/health/live and release revision verified. Service remains Free, one instance, autoDeploy=no.
- PR/main CI success: Node 24.21.0 / 26.10.0, full Vitest, Windows Chromium startup, typecheck, modern checks, production build, backend smoke, dependency audit.
- User-facing UI files were not changed. No paid service, paid API, new dependency or infrastructure was added.
- Do not report physical Android/iPhone full-duplex, acoustic AEC, real audio WER/CER, streaming ASR or voice-latency percentiles as complete.
- Next technical acceptance: Android Chrome + iPhone Safari on physical devices; controlled speaker/mic loopback; record pass/fail and latency without retaining private raw audio. Re-evaluate Silero VAD only after model artifact/license and mobile load are proven.
