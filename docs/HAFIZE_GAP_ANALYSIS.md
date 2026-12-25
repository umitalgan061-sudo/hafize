# Hafize altı paket: eksik analizi (son gözden geçirme 16 Aralık 2026)

Ümit'in 16:32 talimatının 8. maddesi. Her gereksinim yedi durumdan birine konur. Kaynak kodun var olması tamamlandı sayılmaz.

Durum kısaltmaları:

| Kısaltma | Anlamı |
|---|---|
| **YOK** | Henüz geliştirilmedi |
| **KISMİ** | Kısmen geliştirildi |
| **KOD** | Kodlandı ancak test edilmedi |
| **TEST** | Otomatik testlerden geçti (canlı sürümde olabilir, işlevi canlıda ayrıca denenmedi) |
| **GERÇEK** | Gerçek ortamda doğrulandı |
| **CANLI** | Canlıya alındı ve canlıda doğrulandı |
| **KULLANICI** | Kullanıcı müdahalesi gerekiyor |

"CANLI" yalnız Render sürüm işinin canlı SHA'yı, sağlığı ve işlev denetimlerini doğruladığı şeyler için kullanılır. Bir özelliğin kodunun canlı sürümde bulunması tek başına CANLI sayılmaz.

Kanıt sütunundaki dosya adları `main`'dendir. Bu ilk tam geçiştir; her satır sonraki çalışmalarda güncellenecek ve eksikler `HAFIZE_MASTER_PLAN.md` iş listesine taşınacak.

## Paket 1: Devir ve kritik altyapı

| Gereksinim | Durum | Kanıt / eksik |
|---|---|---|
| Yönetim merkezinin açılması, ajan ve model listeleri | TEST | Önbellek, zaman aşımı, kesintide son liste (bulgu 5, 14). Canlıda sahip oturumuyla tıklama testi yapılmadı |
| Oturum geri yükleme Upstash'e bağımlı olmasın (bulgu 4) | KISMİ | `HAFIZE_KNOWN_ISSUES.md` bulgu 4 açık |
| Upstash kotası dolunca API çökmesin | TEST | Tek devre kesici, kota bütçesi (#1410 ve sonrası). Upstash 1 Ocak'a kadar kotada; gerçek kesintide sunucu açık kaldı (canlı sürüm çalışıyor) |
| /tmp SQLite kaybı | KISMİ | GitHub birincil şifreli kopyanın yüklenip geri okunduğu canlıda kontrol edildi. #1514 ve #1515 silme izlerini ve bekleyen eski kayıtları koruyor. #1542 içerikleri bellekte biriktirmeden denetliyor. Boş disk kurtarma testi yalıtılmış ortamda yapıldı |
| Redis denetim yazımı tüketimi | TEST | İstek başına yazım kaldırıldı (#1410) |
| Yarım görev kurtarma | TEST | Görev kapsülü, ajan günlüğü; #1465 yayın sırasında yeni görev kabulünü engeller |
| Merkezi kota bütçesi ve yönetim merkezinde gösterge | TEST | Bulgu 19-21 |
| Yönetim merkezi: telefon/bilgisayar oturum ayrımı, cihaz paneli (bulgu 2) | KISMİ | Satır güncellendi (16 Aralık): yönetim merkezinde hesap başına cihaz kartları var; cihaz türü Telefon/Tablet/Bilgisayar olarak ayrılıyor, izinli konum ve cihaza konum isteği gönderme bu kartlarda (`public/typed/admin-console.ts`, `owner-device-panel.ts`). Eksik: oturum iptali yalnız hesap genelinde ("Tüm oturumları iptal et"); tek bir cihazın oturumunu kapatma yok |
| PWA taşmaları, sonsuz yükleme | KISMİ | Sonsuz yükleme denetimi (16 Aralık): ana sohbet istekleri zaten `hafize-api.ts` içinde süre sınırlı. Yönetim merkezi ve üye sayfasındaki zaman sınırsız okuma istekleri (özet, analiz, oturum, cihaz, konum isteği) artık 20 saniyede kesiliyor ve sayfanın mevcut hata metnine düşüyor (`public/typed/read-timeout.ts`). Yazma isteklerine bilerek süre konmadı: sunucuda tamamlanan bir işlem istemcide başarısız görünmesin. Taşma (ekran sığdırma) denetimi yapılmadı |
| Hata senaryosu testleri (14 senaryo) | KISMİ | `HAFIZE_TEST_MATRIX.md`; NVIDIA ve Groq'un aynı anda kesilmesi ve Render'ın boş diskle yeniden açılıp şifreli GitHub yedeğinden geri yüklemesi gerçek sunucuyla uçtan uca sınanıyor (16 Aralık). Eşzamanlı sohbet ve not kaydı da gerçek sunucuyla sınanıyor. Migrasyon hatası birim düzeyinde gerçek SQLite dosyasıyla sınanıyor. Bellek yetersizliğinde bulut tarayıcısı başlatılmıyor ve API korunuyor (birim testleri); API sürecinin kendi bellek sınırı için yük testi yok |
| Main koruması | CANLI | Ruleset "Hafize Main Protection" dört zorunlu denetimle etkin |
| Yayın: canlı SHA, sağlık ve işlev doğrulaması | CANLI | `hafize-render-release.yml`, son doğrulanan canlı sürümler `HAFIZE_RELEASE_STATUS.md` |

## Paket 2: Yapay zekâ çekirdeği

| Gereksinim | Durum | Kanıt / eksik |
|---|---|---|
| Niyet anlama ve görev ayrıştırma | KISMİ (güçlendi) | Uzman seçimi ve geniş plan (`broadPlan`) var. Kurallı Türkçe niyet sınıflandırıcı (`lib/intent-classifier.ts`, 11 tür) eklendi: ayarlandığı 94 örneğin hepsi doğru (kurallar bu örneklerle ayarlandığı için iyimser), hiç ayar yapılmamış 32 örnekte %91 (29/32). Model çağrısı ve kota harcamaz; modelin araç seçimini değiştirmez. Her ajan turunda tahmin, o turda kullanılan araçlarla karşılaştırılıp Gelişmiş > Gözlem tablosunda uyum oranı olarak gösterilir. Eksik: canlı uyum verisi henüz birikmedi; tahmin araç listesini daraltmak için kullanılmıyor (bilerek). Uzman bulma (`expert_find`) Türkçe kökler ve kart başına seyreklik ağırlığıyla yeniden puanlanıyor; "incele", "öner" gibi genel fiiller artık yanlış uzmanı seçmiyor (`expert-routing-turkish.test.ts`: ayarlanan 37 istekte 24'ten 32'ye, ayar yapılmamış 20 istekte 11'den 18'e). |
| Çok adımlı plan, uygulama, bağımsız doğrulama | KISMİ | GitHub geliştirme işlerinde kanıta dayalı doğrulama var (`github-run-evidence.ts`). Genel sohbet ve zamanlanmış görevlerde yanıttaki eylem iddiaları araç sonuçlarıyla karşılaştırılıyor (`answer-claim-check.ts`, `result-check.ts`); içerik doğruluğunu denetleyen bağımsız doğrulayıcı yok |
| Kullanıcı düzeltmelerinden izinli öğrenme | KISMİ (yeni) | Kullanıcı "bundan sonra", "artık", "her zaman", "bir daha" veya "bana ... diye hitap et" gibi kalıcı bir tercih yazdığında ve yanıt bunu zaten kaydetmediyse, yanıtın altında düzenlenebilir bir not kartı çıkar. Not yalnız kullanıcı "Tercihi kaydet"e basınca hafızaya (semantic, etiket "tercih") yazılır; parola, sağlık, para ve e-posta/sayfa kaynaklı metin önerilmez. Sunucunun kaydı geri döndürmediği durumda "kaydedildi" denmez. Eksik: yanıtın içeriğinden çıkarılan düzeltmeler (ör. kullanıcının sessizce düzelttiği bir dosya) öğrenilmiyor. |
| Araç sonucu ile metni ayırma, yapılmamışı yapılmış gösterme | TEST | Kanıt raporları, `formatGitHubRunEvidence`; genel araçlarda kapsam incelenecek |
| NVIDIA kota yöneticisi, anahtar başına RPM, günlük pay | TEST | Bulgu 9, 10, 17; #1440 |
| Model yetenek kaydı, otomatik keşif, gecikme/kalite ölçümü | KISMİ | Günlük iyileştirme ve model laboratuvarı; keşif varsayılan kapalı (`HAFIZE_DAILY_CATALOG_DISCOVERY`) |
| Dinamik yönlendirme, alternatif model, devre kesici | TEST | `lib/model-router.ts`, sağlayıcı devre kesicileri |
| Çok modelli ortak çalışma | KISMİ | İki adaylı yarış (`agent-candidate-race.ts`); süre aşımı ile sağlayıcı hatası ayrı kaydediliyor, tek hata sağlıklı modeli dışlamıyor (#1498, #1283 kapatıldı). Genel görevlerde çok modelli doğrulama yok |
| Inkling, Perplexity Decider, GLiNER2, NemoClaw, RAG Blueprint | KISMİ | Bazıları için dağıtım sondaları var. NVIDIA anahtarı yalnız Render'da (GitHub'da yok, #1497 çalıştırması bunu gösterdi); yönetim sayfasındaki "Model erişimini ölç" düğmesi (#1499) canlı anahtarla kota içinde ölçer. Ölçüm Ümit'in oturumuyla yapılmalı (**KULLANICI**) |
| Çok ajanlı sistem: devir, bütçe, döngü önleme | TEST | Orkestratör bütçeleri ve adım sınırları |
| Hafıza: anlamsal, olaysal, prosedürel | TEST | `personal-memory-*`, geri çağırma türleri |
| Hafıza birleştirme, çelişki ve eskime | KISMİ | Aynı metin tekrar kaydedilmez. Yeni not aynı konudaki eski bir notla çelişebilecekse `memory_save` eski notu gösterir; silme yalnız kullanıcı bilginin değiştiğini söylerse yapılır. `memory-consolidation.ts` benzer kayıt planlayıcısı canlı akışa bağlı değil. Eskime için gece denetimi 180 gündür değişmeyen ve tekrarlanan notları sayıyor (#1519). Ayarlar > Hafıza listesinde not başına inceleme önerisi var: aynı notun eski kopyası, çok benzer not (ortak kelime oranı) ve 180 günden uzun süredir güncellenmeyen not işaretlenir; hiçbir not kendiliğinden silinmez veya birleştirilmez, karar notun kendi Sil düğmesiyle kullanıcıdadır. Eksik: anlam benzerliğiyle (gömme) birleştirme önerisi |
| Kullanıcının hafızayı düzenleme ve silme | TEST | Hafıza araçları |
| Kullanıcılar arası izolasyon | TEST | Sahip kimliğine göre ayrım; kapsamlı güvenlik denetimi Paket 6'da |
| PDF, OCR, parçalama, gömme, hibrit arama, yeniden sıralama | TEST | Belge RAG bölüm seçimi (#1449); OCR var. Hafıza aramasının gömmesiz (anahtar kelime) yolu Türkçe kök ekiyle güçlendi: "arabamın" ile "arabanın" artık eşleşiyor. Çevrimdışı ölçüm (`memory-search-turkish.test.ts`): ayarlandığı 20 soruda ilk 3 içinde bulma 13/20'den 20/20'ye, ayar yapılmamış 15 soruda 14/15'ten 15/15'e çıktı; başka kullanıcının notu hiç dönmüyor. Aynı kök eki belge RAG bölüm seçimine de uygulandı: uzun belgede soru başka bir çekimle sorulduğunda doğru bölüm seçiliyor (`document-context-turkish.test.ts`: düz çekimde 8/8, ünsüz yumuşaması olan sözcüklerde 4/6'dan 6/6'ya). Eksik: embedding ve rerank modellerinin canlı karşılaştırmalı ölçümü (NVIDIA anahtarı yalnız Render'da) |
| Derin araştırma, kaynak güvenilirliği, çelişki analizi | KISMİ (güçlendi) | `research_run`, atıf doğrulaması (#1448). Her çelişkide iki tarafın kaynakları güvenilirlik, bağımsız site sayısı ve yayın tarihiyle karşılaştırılıyor; bütün göstergeler aynı yönü göstermedikçe "kararsız" deniyor ve iki değer de yazılıyor. Aynı değeri söyleyen çelişen iddialar artık tek çelişki olarak birleşiyor ve kaynakları birlikte sayılıyor (sayısız iddialar yalnız metin aynıysa birleşir). Eksik: tarih bilgisi olmayan kaynaklarda güncellik değerlendirilemiyor. |
| Yanıt motoru: hızlı/derin ayrımı, belirsizliği söyleme | KISMİ | Türkçe çoktan seçmeli kontrol (#1466); araçla desteklenmeyen "yaptım" iddiasına düzeltme notu (#1516); bozuk kodlanmış Türkçe harf onarımı, art arda tekrarlanan paragrafın teke indirilmesi, Türkçe soruya İngilizce kayan yanıtta not ve doğal Türkçe/bağlam kuralı (bu tur). Canlı model doğruluğu ölçülmedi |
| Önce/sonra ölçümleri (gecikme, tüketim, başarı oranı) | KISMİ | Her Render yayını eski sürümü yayından hemen önce, yeni sürümü hemen sonra aynı anonim GET istekleriyle ölçüp önce/sonra tablosu yazıyor: yanıt süreleri, açılış süresi, bellek, istek başarı oranı, işlev denetimi; belirgin gerileme uyarı olarak çıkar, sayılar 90 gün saklanan küçük bir dosyada kalır. Model jetonu ve kullanıcı turu başarı oranı sürümler arasında karşılaştırılamıyor, çünkü Render ücretsiz planda gözlem verisi her yayında sıfırlanıyor (yalnız açık süreçte Gözlem panelinde) |

## Paket 3: Tarayıcı ve bilgisayar kullanımı

| Gereksinim | Durum | Kanıt / eksik |
|---|---|---|
| Aktif sekme farkındalığı (#1391) | TEST | Kod canlı sürümde. Canlı doğrulama ChatGPT kaydına dayanıyor; bu programda yeniden denenmedi |
| Uzak etkileşimli tarayıcı (yalnız kentrehberi.ankara.bel.tr) | TEST | `browser-worker/`: koordinatla tıklama, kaydırma, sürükleme, metin; parola ve iframe alanlarına yazmaz |
| Hafize'nin kendi başına gezinmesi, tıklaması, form doldurması (tarayıcı ajanı) | KISMİ | `web_page_browse`: kullanıcının verdiği https adresinde en çok 6 adım (görünür metinle tıklama, etiketle metin alanına yazma, kaydırma). Parola, kart, kod ve kimlik alanlarına yazmaz; indirme ve yükleme yok. Gönder/ara/sil gibi tek düğme yalnız kullanıcının onay kartında açık onayıyla ve sayfa ile öğe yeniden doğrulanarak basılır (#1477, #1492). İsteğe bağlı `expect` ile sonuç son sayfada doğrulanır (#1500). Birim testleri geçti; canlı oturumla uçtan uca deneme yapılmadı |
| DOM ve erişilebilirlik ağacı, element seçimi, tıklama sonucu doğrulama | KISMİ | Salt okunur DOM yapısı ve ağ özeti (#1451); görünüm ve sezgisel erişilebilirlik denetimi (#1484); görünür metinle öğe seçimi, her adımdan sonra sayfanın yeniden okunması ve beklenen metinle sonuç doğrulama (#1477, #1500). Tam erişilebilirlik ağacı ve WCAG testi yok |
| Çoklu sekme, iframe/Shadow DOM, açılır menü | KISMİ | Araştırmadan tarayıcıya çoklu sekme ve Türkçe sekme komutları (#1490, #1491); sunucu ajanında yeni sekmede açılan bağlantı aynı sekmede izleniyor (#1500). Açık Shadow DOM ve aynı kaynaklı iframe içinde bulma, yazma, tıklama ve sonuç metni okuma var (#1504, gerçek Chromium testiyle). Kapalı Shadow DOM ve başka kaynaklı iframe bilerek girilmez (tarayıcı yalıtımı aşılmaz). Yerel açılır listeden (`select`) etiket ve görünür seçenek metniyle seçme var; kart son kullanma, kimlik gibi listeler reddedilir, eşleşmeyen veya iki kez geçen seçenek tahmin edilmez (#1506, gerçek Chromium testiyle). Sayfanın kendi çizdiği menüler iki tıklamayla açılır |
| Dosya yükleme/indirme | YOK | İndirme bilerek kapalı (`Page.setDownloadBehavior deny`) |
| Ağ denetçisi (WMS/WMTS, ArcGIS REST, gizli bilgi sızdırmadan) | KISMİ (güçlendi) | Harita servisi denetimi ve iç ağ koruması (#1453). `web_page_render` ağ özeti artık harita isteklerini tanıyor (WMS, WFS, WMTS, WCS, ArcGIS REST, karo) ve türe göre istek ve hata sayısı veriyor; hata veren harita istekleri listede başa geliyor. Sorgudan yalnız katman, biçim, bbox, f gibi harita parametrelerinin kısa ve düz değerleri görünüyor; token, oturum, e-posta, arama metni ve diğer bütün değerler [gizlendi]. Başlık ve çerez hiç okunmuyor (tarayıcının zamanlama API'si). Kurum içi haritalar için gerçek ölçüm kurum ağı gerektirir (**KULLANICI**) |
| 254 katman denetim altyapısı | KISMİ | `geo_layer_check` katman katman (#1455), hız sınırlı ve salt okunur. Gerçek 254 katman koşusu yapılmadı: kurum ağı ve yerel bağlantı gerekiyor (**KULLANICI**) |
| Yerel Windows yardımcısı: eşleştirme, cihaz yetkisi | TEST | `browser-worker/local-companion.mjs`, eşleştirme testleri |
| Yerel yardımcı: izinli dosya işlemleri, uygulama açma, görev kuyruğu, iptal | YOK | Bilerek dar tutuldu; genişletme her işlem için izin listesiyle yapılacak |
| Acil durdurma | VAR | Ayarlar → Gelişmiş → "Acil durdurma" (#1507): çalışan ajan görevlerini iptal eder (kaldığı yerden sürmez), çok adımlı çalışmaları ve tarayıcıyı keser; zamanlanmış görevleri, kuralları, izlemeleri ve günlük iyileştirmeyi "Devam et"e kadar bekletir. Sohbet ve şifreli yedek sürer. Yalnız sahip oturumu; bağlayıcı anahtarı kullanamaz. Durum süreç içinde tutulur: sunucu yeniden başlarsa otomasyonlar yeniden açılır (panelde yazıyor). Canlıda düğmeye basılarak denenmedi |
| Web sayfası talimatlarını komut saymama | TEST | Sabit ifadeler, araç politikası |

## Paket 4: Native Android

| Gereksinim | Durum | Kanıt / eksik |
|---|---|---|
| Kotlin uygulama, sistem asistanı servisi | TEST | #1393: `HafizeVoiceService`, `BIND_VOICE_INTERACTION`; CI'da derleme, birim testi, lint |
| Varsayılan asistan olarak seçilebilme | KULLANICI | Gerçek telefonda denenmedi |
| Jetpack Compose | YOK | Arayüz klasik View ile |
| Hey Hafize ve dinleme oturumu | KISMİ | #1468, #1496, #1517, #1540. API 30 emülatöründe sentetik profille kullanıcı başlatması, ana ekranda devam, bildirimden durdurma ve ekran kapanışı denendi. Fiziksel ses eşleştirme, varsayılan asistan ve yerel tek komut sınaması açık |
| Türkçe uyandırma modeli eğitimi ve veri altyapısı | YOK | |
| Turuncu kenar animasyonu | KISMİ | #1539 web ve PWA uyandırma, dinleme ve konuşma durumları. #1540 Android panelinde iki hareketli çizgi ve ses şiddeti. Erişilebilirlikte hareket azaltma var. Başka uygulama üzerinde çizim izni yok. Fiziksel hız ölçülmedi |
| Ses: tanıma, sesli yanıt | TEST | `SpeechInput`, `ReplySpeaker` (#1461). Akış halinde yanıt ve araya girme (barge-in) yok |
| Ekran ve kamera (AssistStructure, MediaProjection, OCR) | YOK | Web tarafında kamera/ekran kare analizi var |
| Uygulama bağdaştırıcı SDK'sı | KISMİ | `DeviceActions` ve `CommandPolicy`: alarm, zamanlayıcı, uygulama açma gibi sınırlı yerel komutlar |
| Cihazlar arası devir, cihaz kimliği | YOK | |
| Çevrimdışı mod, enerji profilleri | KISMİ | Yerel komutlar ağsız çalışır; enerji profili yok |
| Keystore, güvenli güncelleme, APK imza doğrulaması | YOK | İmzalama anahtarı CI'da yok (bilerek) |
| İmzalı APK, gerçek cihaz dört temel test | KULLANICI | Debug APK var (`HAFIZE_RELEASE_STATUS.md`) |
| Üretim hedefleri (%95 uyanma, 150 ms, 60 FPS, %3 pil) | YOK | Ölçülmedi; gerçek cihaz gerekiyor |

## Paket 5: Proaktif otomasyon ve gece bakımı

| Gereksinim | Durum | Kanıt / eksik |
|---|---|---|
| Cron ve olay tetikli kurallar, duraklatma, silme | TEST | `rule-engine.ts`, `rule_create`, `rule_set_enabled`, `rule_remove` |
| Tek seferlik zamanlanmış görevler (durum, deneme, iptal, sonuç teslimi) | TEST | `/api/schedules`, `task-schedule-store.ts`, `schedule-worker.ts`, kiralama ve sonuç teslimi; depolama Upstash'e bağlı ve 1 Ocak'a kadar kotada |
| Aralıklı, koşullu, dosya ve GitHub olayı tetikleyicileri | KISMİ | `cron`, `interval` (en az 15 dakikada bir, uykudan sonra bir kez, yedek geri yüklenmeden çalışmaz) ve `file.changed` olayı var. GitHub olayı tetikleyicisi ve kullanıcının yazdığı koşullar yok |
| Kaçırılan zamanlamaları telafi, tekrar engelleme | TEST | #1463 (canlıda var, uyanma kaynağı için **KULLANICI** cron-job.org kurulumu önerildi) |
| İzleyiciler (watch) ve web push bildirimi | TEST | `proactive-watch*.ts`, `watch-web-push.ts`, `proactive-watch-wake.yml` |
| Sohbette tıklanabilir görev önerisi, öneri ile gerçek görevin ayrımı | TEST | İzleme kartı (`proactive-watch-ui.ts`) ve tek seferlik zamanlanmış görev kartı (`proactive-schedule-ui.ts`, #1471); ikisi de tıklanmadan kayıt oluşturmaz, başarı yalnız sunucu `scheduled` döndürünce gösterilir. Gerçek tarayıcıda uçtan uca deneme yapılmadı; görev deposu 1 Ocak'a kadar Upstash kotasına bağlı |
| Görev paneli, ilerleme ve geçmiş | TEST | Zamanlanmış görevler çalışma alanı (`scheduled-tasks.ts`): durum filtresi, gece bakımı kartı; ajan görev ilerlemesi (`agent-task-progress.ts`) |
| Görev durumları (Önerildi → Doğrulandı → İptal) | KISMİ (güçlendi) | GitHub geliştirme görevlerinde tam. Genel zamanlanmış görevlerde: öneri kartı (kayıt yok) → Planlandı → Çalışıyor → Tamamlandı/Başarısız/İptal; tamamlanan sonuçta artık dayanak da saklanıyor: "Araç sonucuyla desteklendi (N araç)", "Yalnız model yanıtı, doğrulanmadı" veya "Desteklenmeyen iddia var" (yapılmamış işlemi yapılmış gösteren yanıta düzeltme notu eklenir). Bu, yanıtın doğru olduğunun kanıtı değildir; bu yüzden "Doğrulandı" denmez. Eksik: sonucu bağımsız ikinci bir kontrolle doğrulayan aşama |
| 04.00 gece bakımı | GERÇEK | Render günlüğünde 16 Aralık 2026 İstanbul 04.00 çalışması ve 45 başarılı uzman kontrolü doğrulandı. #1542 gecikme, atlanan zaman ve eksik sağlık sonuçlarını ayrıştırıyor. Değişen zamanlama davranışı otomatik testte. Sonraki geceye ait çalışma henüz gözlenmedi |
| Gece bakımı telafisi ve günlük bütçe (Render silinmesinden sonra) | KISMİ | Günlük iyileştirmenin son başlangıcı şifreli yedekle taşınıyor ve geri yüklemede yalnız daha yenisi alınıyor (#1470, canlı 671fca8). Yedek hedefi yazılabilir olana kadar (GitHub kurulumu veya 1 Ocak) etkisi yok. İzleme takiplerinde telafi zaten var: `nextCheckAt` bulutta kalıcı, uyanınca gecikenler en eskiden başlayarak tek kez kontrol edilir, kaçırılan aralıklar tek kontrole iner, kira çift çalışmayı önler (`proactive-watch-store.ts`) |
| Öz tanılama | TEST | Sağlayıcı ve CI tanılama modülleri |
| Kontrollü kendi kendini geliştirme (ayrı dal, PR, CI, insan onayı) | TEST | `github_develop`, `github_release`, kural 8 |
| Uçtan uca gerçek zamanlanmış test görevi | KISMİ (izole test) | `lib/schedule-end-to-end.test.ts`: sunucudaki zincirin aynısı (komut sınırı → depo → işçi → kira → sonuç teslimi → ajan → şifreli görev sonucu → bildirim etiketi), Upstash, Redis ve NVIDIA yerine süreç içi yedeklerle. Vadesi gelmeden çalışmama, tek çalışma, sahip yalıtımı, şifreli saklama, yeniden çalıştırmada tekrar olmaması, hata sonrası yeniden deneme ve tek başarısızlık kaydı, iptal ve parola içeren görevin reddi deneniyor. Eksik: canlı Upstash deposuyla gerçek görev; depo 1 Ocak'a kadar kotada |

## Paket 6: Nihai denetim

| Gereksinim | Durum | Kanıt / eksik |
|---|---|---|
| Tam işlev envanteri | KISMİ | Bu belge ilk geçiş |
| Regresyon | TEST | #1542 ana dalında 324 dosyada 2.316 Vitest testi, dört zorunlu CI kontrolü ve ayrıca Android pilotunda 33 yerel test |
| Performans ölçümü (başlangıç, ilk yanıt, Redis, bellek) | KISMİ | Yanıt süresi her yayında ölçülüyor (GitHub sunucusundan, anonim GET). Açılış süresi (süreç başlangıcından dinlemeye) ve bellek (RSS, MB) canlı sağlık yanıtında ve yayın özetinde ("bellek X MB / 512 MB", 450 MB üstü "sınıra yakın") görünüyor. İlk model yanıtı ve Redis gecikmesi ölçümü yok |
| Güvenlik denetimi (SSRF, XSS, CSRF, prompt injection, izolasyon) | TEST | `docs/HAFIZE_SECURITY_AUDIT.md` (15 Aralık): ciddi açık yok, HSTS eklendi; açık kalan: Upstash'e bağlı sahip oturumu ve kurulmamış yedek hedefi. Dış sızma testi yapılmadı |
| Ücretsiz kaynak denetimi | TEST | `docs/HAFIZE_FREE_RESOURCE_AUDIT.md`: otomatik ücretli yol yok; Render ayında 30 yükleme (500 dakikanın yaklaşık 45'i); Render faturalama ve Firebase planı Ümit'in panelinden doğrulanmalı; NVIDIA ölçülemedi |
| 16 Aralık devir raporu | GERÇEK | [Kanıtlar ve açık kalanlar](HAFIZE_DEVIR_2026-12-16.md) |

## 16 Aralık doğrulama ekleri

- #1538 yazma yöntemini ve çağıranın iptal sinyalini korur. Yönetim ekranı HTML yanıtı canlıda görüldü. İçerik için sahip oturumu gerekiyor.
- #1541 ekleri eşzamanlı NVIDIA beklemesini toplam 8 saniyede sınırlar. Aday seçiminde boş ve yinelenen model kimlikleri ayıklanır. Araştırma karşılaştırmasında yakın miktar, farklı para birimi ve farklı yıl tek değerde birleştirilmez. Tarayıcı sonucu geç gelirse sayfa en çok dört defa daha okunur. Eylem yeniden çalıştırılmaz.
- #1542 zamanlama kartı ajan ve saat dilimini gösterir. Birden çok zaman, riskli düzenleme ve kayıt bilgisi uyuşmazlığı için denetimler var. Hafıza denetiminde tarama eksikse sayaç bilinmiyor olarak gösterilir.

## Sonraki uygulama sırası

1. Tamamlandı: kullanıcının başlattığı dinleme servisi (#1496) ve kişisel örnek modeli (#1517). Sırada: gerçek cihazda uyanma ve yanlış uyanma ölçümü, ardından eğitilmiş Türkçe model.
2. Tamamlandı: günlük iyileştirme kaydı yedekte (#1470), sohbetten zamanlanmış görev kartı (#1471).
3. Tarayıcı ajanı: yazma, onaylı tek gönderim, sonuç doğrulama ve aynı sekmede izleme var (#1477, #1492, #1500). Açık Shadow DOM ve aynı kaynaklı iframe desteği (#1504) ve yerel açılır liste seçimi (#1506) eklendi. Sırada: canlı uçtan uca deneme.
4. NVIDIA erişim tablosu: yönetim sayfasındaki düğmeyle canlıda ölçülecek (#1499).
5. Kalan eski PR'lar (#1286, #1328) ve performans ölçümleri. #1283, #1100 ve #1015 tamamlandı.

## 25 Aralık 2026 — yeniden değerlendirme

### Kodlandı / CI geçti / main'e merge edildi / canlı

- #1723: NVIDIA 401 provider-wide cooldown; main ve live.
- #1728: Türkçe coding-agent katalog komut normalizasyonu, test ve owner-only read-only free coding catalog; main ve live.
- #1729: FreeLLM metadata snapshot; yalnız katalog bilgisi, routing authority değil; main ve live.
- #1731: browser-worker Git SHA eşitliği yerine source fingerprint doğrulama mantığı; main ve live backend kodunda. Gerçek worker endpoint karşılaştırması hâlâ bekliyor.
- #1732: lazy read-only models.dev capability metadata Model Lab envanterine bağlandı; main ve live.

### Açık P0/P1 boşlukları

1. Upstash kota/429/5xx/network outage koşullarında gerçek sahip oturumu kurtarma kanıtı yok. Auth güvenliğini gevşetmeden ölçülmeli.
2. Şifreli yedek hedefi, GitHub read-back ve aynı anahtar ile boş-disk restore doğrulanmadı. Render `/tmp` kalıcı değildir.
3. Task/agent checkpoint ve duplicate mutation korumaları CI'da test edilse de gerçek sahip hesabında restart/iptal/kaldığı yerden sürdürme kabul testi yapılmadı.
4. Ayrı Render worker'ın gerçek `source fingerprint` değerinin backend'in beklediği değerle eşleştiği live endpoint üzerinden kanıtlanmadı.
5. Genel-purpose multi-tab interactive browser #1489 açık; mevcut iframe/worker modeli tüm internete açık güvenli browser değildir.
6. Türkçe %95 hedefi için sabit bağımsız holdout sonucu yok. %85 ve %91,7 belgeleri ayrı test kümelerini ifade eder.
7. 04:00 İstanbul gece bakımının gerçek Render üretim çalışması/log/task kaydı elde edilmedi; CI fake-clock çıktıları bu kanıtın yerine geçmez.
8. iPhone/Android ses lifecycle, Hey Hafize wake-word, pil, hoparlör ve signed APK fiziksel testleri bekliyor.

### P2/P3 boşlukları

- Yönetim ve connector yazma izinleri gerçek sahip oturumunda; Gmail/GitHub/Canva mutasyonları için onay akışının uçtan uca kabulü.
- Dosya/PDF/Office/CBS işlem sınırları ve büyük dosya bellek yükü.
- Render request count/latency metrikleri boş; cold start, p95, concurrency ve gerçek browser latency ölçümleri yok.
- Dış penetrasyon testi ve canlı XSS/CSRF/SSRF denemeleri yapılmadı.
- #1114 görsel üretim animasyonunda gerçek image-generation event/trace ID şartı korunmalı.

### Güvenli bekletmeler

- #1725 resmi olmayan DeepSeek Web gateway: HOLD.
- #1727 OpenCode Go/Zen (abonelik veya pay-per-use) ve Zen tekrar entegrasyonu: HOLD.
- #1315 Adobe PDF Services ücretli servis: HOLD.
- #1272 Windows pointer pilotu: endpoint güvenlik incelemesi tamamlanana kadar HOLD.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.
