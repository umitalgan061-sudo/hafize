# Hafize ilerleme kaydı

## 2026-12-16

- Ümit'in 17 bölümlük "otonom zekâ ve üretim olgunluğu" programına (16 Aralık 14:39) başlandı. Diğer geliştiricinin aynı gün çalıştığı alanlara (uzman görev grafiği, NVIDIA tanı modelleri, araştırma puanlama, ses görünümü) dokunulmadı.
- #1560 (a81745e, canlıda): "tarayıcımda aç", "yan yana aç" ve "tarayıcıda sekmelerde göster" ifadeleri, okunup kaynak gösterilen araştırma sonuçlarını sekmelerde açıyor. Ümit'in "Eskişehir'deki en ucuz otelleri ... yan yana sekmelerde aç" cümlesi testte. "Yan yana göster" tek başına sohbette karşılaştırma olarak kalıyor.
- #1561 (ebf8e5d): GitHub sunucusundaki üçüncü taraf apt listesi (packages.microsoft.com 403) artık kalite işini ilk adımda düşürmüyor; pyflakes gerçekten eksikse adım yine başarısız.
- #1562 (5934adb, canlıda, açılış 6,6 sn, 132 MB): NVIDIA zincirindeki bütün modeller az önce başarısız olduysa her yeni mesaj 6 yerine en çok 2 model deniyor; toparlanan model ilk denemede yanıt veriyor. `scripts/test-provider-outage.mjs` gerçek `server.ts` ile NVIDIA 503 ve Groq 429'u aynı anda simüle ediyor: sohbet ve ajan yolu dürüst hata veriyor, uydurma yanıt yok, Groq'un bekleme süresine uyuluyor, sağlayıcılar dönünce aynı sunucu gerçek yanıt veriyor.
- #1563 (b23093b, yalnız test): `scripts/test-render-restart-restore.mjs` sunucuyu iki kez açıyor; ilk açılışta kaydedilen not şifreli olarak simüle özel GitHub yedek deposuna gidiyor (depoda düz metin yok), ikinci açılış boş diskle aynı ana anahtarla notu geri getiriyor.
- #1564 (9192cae, yalnız test): `scripts/test-concurrent-requests.mjs` aynı istemciden aynı anda 10 sohbet mesajı ve 30 paralel not kaydı gönderiyor: sınır kadarı gerçek yanıt, gerisi açık 429; her not tam bir kez saklanıyor.
- Hata senaryosu matrisinde kalan eksikler: bellek yetersizliği ve veri migrasyonu hatası. Fiziksel cihaz, sahip oturumu ve gerçek NVIDIA anahtarı gerektiren maddeler doğrulanmış sayılmadı (kabul listesi `docs/HAFIZE_DEVIR_2026-12-16.md`).

- #1549: dört zorunlu kontrol, 2343/2343 regresyon ve squash merge 3c15e07. Takip paketi: bağımlı uzman, açık useDependencyReports seçeneğiyle yalnız doğrudan ön koşul raporlarını kaynak kimliği ve kesilme bilgisiyle alır. Raporlar mevcut çıktı güvenlik denetiminden tam metin olarak geçirilir; sentez adımı araçsızdır, beklenmeyen araç çağrısı reddedilir. Bağımsız başarılı raporlar korunur. Bu aktarım oturum içidir; kalıcı grafik ve otomatik kurtarma değildir. CI ve yayın doğrulanmayı bekliyor.

- #1548, dört zorunlu kontrol ve 2338/2338 regresyon testi sonrası 08df9f8 ile merge edildi. Takip paketi: mevcut salt-okunur uzman ekip aracında dependsOn ile ön koşul sıralaması, bütün grafiğin çalıştırmadan önce doğrulanması, başarısız ön koşulun ardıllarını çalıştırmama, bağımsız raporları koruma ve iptal. Yeni bir araç veya yetki eklenmedi. Grafikte içerik aktarımı, kalıcı checkpoint ve otomatik alternatif plan bu paketin kapsamı değil. Beş sentetik kabul testi eklendi; CI ve yayın bekleniyor.

- #1547 düzeltme CI dört zorunlu kontrolü geçti, 9aa533b ile merge edildi. Takip paketi: uzman raporlarının boş/başlangıç vaadi olması, tüm ekip başarısızlığı, kısmi sonuç, iptal ve yerel bütçe kesintisi ayrı sınıflandırılır. Sentetik sağlayıcıyla araç sınırı ve gerçek görev defterine karşı kalıcı kabul matrisi eklendi. Yeni CI ve yayın bekleniyor.

- #1547 ilk CI: Node 24/26 ve Windows başarılı; tam regresyonda 2330/2331 geçti, bir mevcut sunucu bağlantı sözleşmesi testi başarısız oldu. Sonuç nedenini çağrıdan önce güncelleyen eşdeğer kodla sözleşme korundu; bütçe duruşunun yeni model çağrısı başlatmadığını denetleyen ek regresyon eklendi. Yeni CI bekleniyor.

- #1546 (489cb1f): dört zorunlu PR kontrolü başarılı, ana dala alındı. Canlı Render sürümü son kontrolde 5d91638; yeni yayın doğrulanmadı.
- Model orkestrasyonu takip paketi: ortak NVIDIA çağrı bütçesi artık taşıma katmanından önce kesin sınırdır; paralel uzmanlar, fallback ve uyumluluk tekrarları sınırı aşamaz. Yerel kota reddi model arızası veya sağlayıcı devre kesici hatası sayılmaz; son yanıt için ek model çağrısı yapılmaz, yerel tamamlanmamış durum raporu döner. Yarı açık sağlayıcı kontrolü, yerel reddedilme veya iptal sonrası yalnız kendi kilidini serbest bırakır. Altı regresyon senaryosu eklendi; PR/CI ve yayın ayrı doğrulanmalı.

- #1545 (194a6ca): dört zorunlu PR kontrolü başarılı ve squash merge tamamlandı ([CI](https://github.com/umitalgan061-sudo/hafize/actions/runs/49739270921)); yeni Render yayını henüz doğrulanmadı.
- Görev sonuçları takip paketi: tüm araç denemeleri başarısız olduğunda bildirim bunu açıkça söyler. Çelişkili veya sayısal olmayan kanıt kayıtları yeni yazımda, yedek alımında ve UI'da reddedilir; görev metni korunur. Boş/geçersiz araç adları başarı kanıtı sayılmaz. Dört regresyon senaryosu eklendi; CI ve yayın ayrı doğrulanmalıdır.

- #1544 (bea887c): dört zorunlu PR kontrolü başarılı, ana dala squash merge edildi. Ana dal CI ve Render yayın kanıtı henüz ayrı doğrulanmalı.
- Takip paketi: bir yanıttaki tıklama ve form doldurma iddiaları artık ayrı ayrı denetlenir; önceki başarılı araç sonuçları sonraki başarısız veya kanıtsız tarayıcı denemesinden sonra kullanılmaz. Aynı türde birden fazla iddia tek uyarı olarak gruplanır. Bu, işlem türü kanıtıdır; hedef öğe veya sayfa içeriğinin bağımsız doğruluğunu garanti etmez. Yeni regresyon testleri eklendi; CI ve yayın durumu ayrıca doğrulanmalıdır.

- ChatGPT takip geliştirmesi: Türkçe niyet sınıflandırıcısı açık sayfa/sekme açma isteklerini ve yağış sorgularını tanır; GitHub geliştirme komutları ile tarayıcı komutlarını ayırır. Bu değişiklik yalnız niyet gözlemini etkiler; ajan araç yetkisi veya yönlendirme politikası değişmez. Mevcut 94 örnek ve tarihsel 32 örnek, bağımsız kural denetiminde sırasıyla 94/94 ve 32/32 (önce 29/32); ikinci küme artık bağımsız genelleme ölçümü değildir. Ek regresyon testleri eklendi. Zorunlu CI ve canlı yayın kanıtı ayrı doğrulanmalıdır.

- Claude'un 23 ana dal değişikliği ve 18 dağıtımı [tek tek karşılaştırıldı](docs/HAFIZE_DEVIR_2026-12-16.md). 04.00 bakım günlüğü, yedek okuma kanıtı ve canlı sürüm kimliği kontrol edildi.
- #1538 ve #1539 yönetim isteklerinin iptalini ve sesli uyandırmada mevcut taslağı koruyor. #1540 Android yerel asistan geçişi, bildirim, kilit ve turuncu kenarı güçlendirdi.
- #1541 ajan kanıtını, tarayıcı beklentisini, araştırma kaynaklarını ve NVIDIA bekleme sınırını düzeltti. #1542 gece denetimini, bellek kullanımını, görev onayını ve yönetim görünümünü güncelledi.
- Son uygulama sürümü `5d91638` için [ana dal kalitesi](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732861526) başarılı. 324 dosyada 2.316 test geçti.

Her önemli adımdan sonra güncellenir. En yeni kayıt en üstte.

## 2026-12-14

- 4. aşama, `claude-android-tts` dalı (#1393 + `main` üzerine, ana dala birleşmedi): Android pilotuna isteğe bağlı sesli yanıt eklendi. Yalnız cihazda yüklü ve ağ gerektirmeyen Türkçe ses kullanılıyor; dinleme sırasında konuşmuyor; uzun yanıt cümle sonlarından bölünüyor (`SpeechTextTest`). GitHub Actions koşusu 49296534936: birim testleri, lint ve debug APK geçti (APK SHA-256 `9e2257c0…27ca`, yalnız test anahtarıyla imzalı). Android kodu ana dala ancak #1393 birleşince girebilir; bu karar Ümit'te.
- PR #1455 (`8bbebdb`): yeni `geo_layer_check` aracı bir WMS/WFS servisindeki katmanları tek tek sınıyor (WMS için 16x16 GetMap, WFS için tek nesnelik GetFeature). Aynı sunucuya en fazla iki istek, 250 ms aralıkla; 90 saniyede bitmeyenler "denenmedi" yazılıyor; 254 gibi çok katmanlı servisler `offset`/`nextOffset` ile parça parça denetleniyor. Canlıya alındı (sürüm işi 49295316490), SHA ve üç işlev kontrolü doğrulandı.
- Yerel tarayıcı yardımcısı (`browser-worker/local-companion.mjs`) incelendi: yalnız 127.0.0.1 dinliyor, köken listesi ve oturumluk eşleşme kodu var, çıkış yalnız harita alan adlarına 443 portundan sabit IP ile; işletim sistemi veya dosya erişimi yok. Değişiklik gerekmedi.
- PR #1453 (`c7a8ec9`): harita servisi denetimi (`geo_capabilities`, `geo_capabilities_batch`) artık yalnız herkese açık adreslere bağlanıyor; her yönlendirmede ve bağlantı anında denetleniyor (önceden yönlendirme veya özel adrese çözülen ad ile iç ağa ulaşılabiliyordu). Toplu denetim bir harita sunucusuna aynı anda en fazla 3 istek gönderiyor; süre sınırında denenemeyen servisler "denenmedi" olarak raporlanıyor, "tamamlandı" denmiyor (3. aşama). Canlı: sürüm işi 49292899117, üç işlev kontrolü geçti.
- PR #1451 (`5e37eba`): `web_page_render` isteğe bağlı salt okunur sayfa yapısı (`dom`: başlık, bağlantı, düğme, form alanı; alan değerleri okunmaz) ve ağ özeti (`network`: ana makine, yol, tür, durum, boyut; engellenen istek sayısı) veriyor. Sorgu dizeleri, başlıklar ve çerezler dönmüyor (bulgu 32, 3. aşama). Gerçek Chromium testi CI'da koştu. Canlı: sürüm işi 49290974241, üç işlev kontrolü geçti.
- 6. aşama: `scripts/test-tool-runtime.mjs` onarıldı ve "Full regression suite" işine eklendi. İzin listesi gerçek 51 araçla güncellendi (eklenen 10 aracın izinleri tek tek incelendi). Ana ajanın `repo.read` izni bilinçli (#1386), bu yüzden "izinsiz ajan GitHub okuyamaz" kontrolü artık bu izni olmayan bir uzman ajanla yapılıyor. Aynı PR, #1458'deki gecikme adımının matris olmayan işte hiç çalışmamasına yol açan koşulu da düzeltti.
- PR #1448 (`a53d75d`): derin araştırmada sayısal bir iddia, yalnız o sayıyı metninde gerçekten içeren kaynağa atıf yapabiliyor; desteksiz iddia rapordan çıkıyor ve "boşluklar" kısmında sayısı yazılıyor (2. aşama).
- PR #1449 (`ec31c0e`): büyük ekli dosyadan bölüm seçerken sorunun nadir terimleri daha ağır sayılıyor (IDF); her sayfada geçen bir kelime asıl cevabın bulunduğu bölümü geride bırakamıyor (2. aşama).
- `ec31c0e` canlıya alındı (sürüm işi 49288619222): SHA doğrulandı, üç işlev kontrolü geçti. `a53d75d` için `main` kalitesindeki tek Windows tarayıcı başlatma zaman aşımı bir sonraki koşuda geçti (son 30 koşuda 28 başarılı).
- PR #1446 (`dd686e7`): üye cihaz paneli (60 sn) ve üye izin okuması (30 sn) süreç içi önbellekte; her değişiklik önbelleği temizliyor (bulgu 2, 4). Canlı: sürüm işi 49285715762, üç işlev kontrolü geçti.
- Bulgu 25: Ümit "Hafize Main Protection" kural setini kurdu; kurallar GitHub API ile doğrulandı.
- Bulgu 16: eski depoda günlük kendini geliştirme dallarının push derlemesi kapatıldı (eski depo PR #13); eski site ve sunucular değişmedi.
- PR #1439 (`58df36d`): model kimlikleri tek dosyada (bulgu 28).
- PR #1440 (`5df85e2`): NVIDIA arka plan işleri için günlük pay (varsayılan 2.000 çağrı, UTC günü); dolunca arka plan ertesi güne kalır, ön plan etkilenmez.
- PR #1441 (`134435a`): yayından sonra gerçek işlev kontrolü (bulgu 26).
- PR #1442 (`70239a4`): Android APK artık "imzasız" değil, doğru biçimde "debug anahtarıyla imzalı" olarak raporlanıyor; apksigner ve aapt2 doğrulaması, SHA256SUMS, 30 gün saklama.
- PR #1443 (`60cfa73`): kural dosyası tek kaynak, 3000+ satır şartı kaldırıldı (bulgu 13).
- PR #1444 (`286e120`): APK doğrulama özeti iş günlüğüne de yazılıyor.
- `60cfa73` canlıya alındı (sürüm işi 49283092927): SHA doğrulandı, üç işlev kontrolü geçti.
- Bulgu 24 karar: arka plan işçisi bilerek tek iş. Bulgu 25: kural seti yazımı GitHub tarafından bu ortama kapalı, kurulum Ümit'te. Bulgu 16: salt okunur denetim yapıldı, karar Ümit'te.
- PR #1433 (`cf37d14`): ajan çalıştırması başına NVIDIA çağrı bütçesi (bulgu 17).
- PR #1434 (`f51eeee`): anonim /api/health yalnız kısa genel görünüm (bulgu 35).
- PR #1435 (`88480fc`): büyük statik dosyalar akışla, sıkıştırma önbelleği bayt sınırlı (bulgu 27).
- PR #1436 (`de88f21`): kalıcı görsel ve belge hesap sınırları ücretsiz Upstash boyutuna göre düşürüldü, veri silinmedi (bulgu 30).
- PR #1437 (`1fe4c2f`): Upstash hesap deposu duraklamışken sağlık ucunda auth uyarısı (bulgu 29).
- Bulgu 34 için karar: değiştirilmedi (gerekçe `HAFIZE_KNOWN_ISSUES.md`). 24, 28 → 2. aşama; 32 → 3. aşama; 31, 33 → 6. aşama.
- PR #1425 (`37df4e4`): kalıcı kayıt erişilemezken görev kurtarma, tarayıcının şifreli kapsülüne "doğrulanmamış" işaretiyle düşüyor (bulgu 22).
- PR #1426 (`15ed1ff`): sohbet eşitleme dizini ve izleme sonuçları 5 dk önbellekten; yoklamalar her seferinde Upstash'e gitmiyor (bulgu 19).
- PR #1427 (`d840284`): tarayıcı işçisi imajı bellek modülünü kopyalıyor; imaj içe aktarma testi (bulgu 12).
- PR #1428 (`44debf6`): kişinin seçtiği model varsayılan zincirden önce deneniyor (bulgu 15).
- PR #1429 (`e63774c`): arka plan model yoklamaları uyanışta değil, ilk oturum açmış istekten sonra başlıyor (bulgu 18).
- PR #1430 (`511816a`): 1 Ocak sonrası şifreli yedeğin gerçekten çalıştığının kanıtı: yükleme geri okunup çözülüyor ve karşılaştırılıyor; yönetim merkezinde görünür, sahip elle de denetleyebilir.
- PR #1431 (`74fa8d5`): ücretsiz Android derleme ve test iş akışı (GitHub Actions, imzasız debug APK, gizli anahtar yok).
- ChatGPT geliştirme geçmişi dosyası okundu ve GitHub ile karşılaştırıldı; plan `HAFIZE_MASTER_PLAN.md` içinde güncellendi. #1391 ve #1392 canlı sürümün içinde; #1393 açık.
- #1393 güncel `main` ile birleştirilip (`hafize/claude-android-build-check`) GitHub Actions'ta derlendi: birim testleri, debug APK ve lint geçti (koşu 49274855897). İmza ve gerçek cihaz testi yapılmadı.
- Devir doğrulaması yapıldı (ayrıntı `HAFIZE_HANDOVER.md`).
- PR #1409 merge edildi (`db41b19`): #1408'in kırdığı hesap kesintisi testi onarıldı; yönetim merkezi kesintide açıklayıcı 503 sayfası gösteriyor; istemci oturum kontrolü 20 sn bekliyor ve 2/5/15/30 sn aralıklarla yeniden deniyor. Bulgu 3 tamamlandı, bulgu 5 kısmen.
- PR #1410 merge edildi (`1042067`): polling isteklerinde Upstash denetim yazımı 15 dakikada bire indi, tüm Upstash çağrıları tek devre kesicisinden geçiyor. Bulgu 1.
- PR #1411 merge edildi (`161650b`): bu belge seti.
- Bulgu 4 için karar: oturum güvenliğini zayıflatan Upstash'siz yedek yapılmadı (ayrıntı `HAFIZE_KNOWN_ISSUES.md`).
- PR #1412 (`e6147d0`): Upstash açılışta erişilemezse sunucu çökmüyor; zamanlamalar duraklayıp kendiliğinden yeniden bağlanıyor (bulgu 7).
- PR #1413 (`6d3e122`): avatar tercihleri 5 dk okuma önbelleği (bulgu 2, kısmen).
- PR #1414 (`444c3a5`): Upstash günlük komut bütçesi, kaynak bazında ölçüm, bütçe aşılınca arka plan durur; yönetim panelinde görünür (bulgu 21).
- PR #1415 (`c5109d8`): NVIDIA canlı model kataloğu, önbellek ve yedek zincir (bulgu 14).
- PR #1416 (`a334fa5`): model ve ajan listesi otomatik yeniden deneme (bulgu 5).
- PR #1417 (`ebdfb29`): hafıza, kural ve görev sonuçlarının şifreli Upstash anlık görüntüsü; önce birleştir, sonra yükle (bulgu 6; Upstash kotası 1 Ocak'ta açılınca etkin).
- PR #1418 (`3b762c8`): sohbetler 6 dk sessizlikten sonra hafızaya işleniyor, Render uykusundan önce (bulgu 23).
- PR #1419 (`705c24f`): geç kalan zamanlayıcının kaçırdığı cron dakikası telafi ediliyor (bulgu 8).
- PR #1420 (`2b0e92f`): NVIDIA 429'u anahtar sınırı sayılıyor, tüm model zinciri yakılmıyor (bulgu 10).
- PR #1421 (`7807055`): NVIDIA isteklerine anahtar başına dakikalık bütçe (varsayılan 36/dk), ön plan en çok 8 sn bekler (bulgu 9).
- PR #1422 (`75eb0f7`): sunucuda Chromium açılmadan önce konteyner belleği kontrol ediliyor, yalın Chromium bayrakları (bulgu 11).
- PR #1423 (`5ae3516`): vadesi gelmemiş zamanlamalar için Upstash okunmuyor (bulgu 20).
- Canlıya alındı: Render `5ae3516`, sürüm işi 49269470551 doğruladı (2026-12-14 10:54 UTC). Önceki canlı `f454acb`.
- Bulgu 16 (eski Firebase uygulaması): kod `hafize-siteler` deposunda; bu depo bu çalışmaya bağlı değil, ayrı karar gerekiyor.

## 2026-12-14 akşam (dokuz maddelik devam programı)

- #1393 (`0005a06`): Android temeli güncel `main` ile birleştirildi; dört zorunlu denetim ve Android testi yeşildi. Yalnız `mobile/android` ve belge; canlı sunucuyu değiştirmez.
- #1461 (`4564d21`): Android'de isteğe bağlı sesli yanıt (cihazdaki Türkçe ses, bulut yok). `main` üzerinde Android derlemesi 49338503267 başarılı, debug APK SHA-256 `b73b7454…1d05`. Gerçek telefonda denenmedi.
- #1462 (`02d22de`): şifreli yedek için gizli GitHub deposu (birincil) ve Upstash (ikinci kopya, kota dönünce birleştirilir). Gizli değerler şifrelemeden önce çıkarılıyor; yükleme ve kopya durumu yönetim merkezinde. Canlıda etkin değil: Ümit'in deposu ve anahtarı gerekiyor (`docs/HAFIZE_BACKUP_GITHUB.md`).
- #1463 (`23319e9`): sunucu uyanınca kaçan zamanlanmış kural (son 12 saat) bir kez çalışıyor, eskileri raporlanıyor; tekrar yok. Uyandırma için önerilen ücretsiz yol ve kurulum `docs/HAFIZE_SCHEDULER.md`.
- Canlıya alındı: Render `23319e9`, sürüm işi 49341448580 SHA'yı ve üç işlevi doğruladı.
- Eski açık PR'lar: #1390 zaten `main`'deydi, nedeni yazılarak kapatıldı. Kalan 23 PR'ın ilk sınıflandırması `docs/HAFIZE_OLD_PR_REVIEW.md`'de.

## Sıradaki adım

Eski PR'lardan taşınacak adaylar (öncelik: #1135, #1255, #914, #1271, #1286, #1283, #1015), Android 30 alt sistem incelemesi, Zekâ motoru, tarayıcı eylemleri, proaktif görev önerileri ve altı paketin tam eksik analizi. Ümit'ten beklenenler: yedek deposu ve anahtarı, cron-job.org uyandırması.

### 16 Aralık 2026 — Kontrol noktası güvenilirliği takip paketi

Mevcut SQLite ajan kontrol noktalarında 20'yi aşan belirsiz mutasyon listeleri yeni tur ve kurtarma kapsülünde sessizce kesiliyordu. Yeni kayıt kabulü ve mutasyon ön kaydı sınırda açıkça reddedilir; mevcut kayıt korunur. Eski yerel görev kayıtlarının otomatik 30 günlük silinmesi kaldırıldı; mevcut 2000 kayıt/sahip sınırı yeni yazımı durdurur. Aşırı eski/geçersiz kapsül sınırları korunur. Dört regresyon testi eklendi, CI bekleniyor. Bu değişiklik tüm uzman grafiğinin kalıcı saklanması veya Render disk kaybından kurtarma değildir. Redis saklama politikası değişmedi.


### 16 Aralık 2026 — Bağımlılığa göre hazır uzman yürütme

#1550 ve #1551 birleştirildi. Mevcut salt-okunur uzman grafiğinde topolojik dalgalar yalnız doğrulama için kullanılır; her düğüm sadece kendi ön koşullarının sonucunu bekler. İlgisiz yavaş uzman hazır sentezi engellemez. Her düğüm tek çağrı yolu, mevcut ortak bütçe, yetki, kayıt ve iptal sınırlarıyla çalışır. İki çevrimdışı kabul testi: yavaş bağımsız dal ve iptal sırasında bekleyen dal. Kalıcı grafik, otomatik alternatif uzman seçimi ve gerçek model kalitesi bu paketin kapsamı değil. CI ve canlı yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Açık onaylı embedding geçişi

Mevcut özel hafıza için kullanıcı başlatmalı geçiş akışı eklendi. Yalnız yapılandırılmış hedef model, en çok iki kayıt/işlem, tek eşzamanlı işlem ve 30 sn bekleme. Model kimliği ve boyut/sonluluk kontrolü, eski vektörü ancak yeni vektör geçerli ve kayıt değişmemişse atomik değiştirme. Ortak/kamu kayıtları ve bağlayıcı oturumu kapsam dışı. Sağlayıcıya gönderilebilecek not metni için UI açık onay ister; otomatik eski kayıt aktarımı yok. Yeni servis, ücret, anahtar veya izin yok. Gerçek sağlayıcı ile geçiş kullanıcı onayı ve erişim gerektirir; sentetik testler kalite ölçümü değildir. CI ve yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Güvenli uyarlanabilir uzman sentezi

Mevcut agent_delegate görev grafiğinde yalnız araçsız rapor sentezi için isteğe bağlı yedek uzman ve farklı gerçek model kimliği koşulu. Yedek görev grafiğinde başka yerde kullanılamaz, ek araç yetkisi taşıyamaz; yalnız eksik/geçersiz model yanıtında veya aynı model kimliği tespitinde bir defa denenir. Kota, iptal, yetki ve belirsiz araç hatasında tekrar yok. Her deneme mevcut ortak bütçe ve kayıt yolundan geçer, sonraki rapor gerçek uzman kökenini taşır. Farklı model kimliği olgusal doğruluk veya bağımsız kaynak kanıtı değildir. Çevrimdışı regresyonlar eklendi, gerçek sağlayıcı ölçümü ve korumalı yayın ayrı doğrulanmalı. Kalıcı uzman grafiği henüz açık.

### 16 Aralık 2026 — NVIDIA Decider erişim ve karar sözleşmesi

#1550–#1555 birleşmiş; Render son kaydı `2c77b5e`, 13.05.55 İstanbul. Ana dal kalite koşusu 49770325088: 2370/2370, 326 dosya, dört zorunlu denetim. Takip paketi: Perplexity Decider v1.3 için resmi `/v1/decisions` bağlantısı mevcut doğrudan NVIDIA laboratuvarına eklendi. Yalnız açıkça istenen, sabit sentetik iki zıt soru, tek ortak kota çağrısı. Cevap şeması, model kimliği, token sayıları ve olasılıklar doğrulanır; uygulama eşikleri 0.8/0.2, yetki veya gerçek doğruluk kanıtı değil. Sonuç önbelleği ve mevcut depo, 403 erişim reddi ve 429 bekleme. Kullanıcı metni gönderilmez; otomatik karar/yazma veya model terfisi yok. Canlı erişim, ücretsiz koşullar ve yeni CI doğrulanmadı.


### 16 Aralık 2026 — GLiNER2 sentetik erişim ve sözleşme denetimi

#1556 Decider korunarak mevcut NVIDIA laboratuvarına gliner2_probe eklendi. Resmi ücretsiz uç nokta ve Fastino span sözleşmesi incelendi; yalnız sabit yapay İngilizce e-posta ve telefon örneği gönderilir, özel metin kabul edilmez. Doğru model, etiket, metin, konum ve güven skoru denetlenir; iki tam eşleşme ve sıfır ek tespit gerekir. Sadece sonuç sayıları ve zaman kaydedilir. Mevcut ortak bütçe, devre kesici ve açık kullanıcı test yetkisi geçerli. Genel sohbet adaylarından çıkarıldı. Gerçek sağlayıcı çağrısı, Türkçe doğruluk ve gerçek özel veri anonimleştirmesi doğrulanmadı; mevcut yerel credential politikası değiştirilmedi. 1B rerank ücretsiz endpoint belgede mevcut değil, yeni ücretli çağrı yapılmadı. CI ve canlı yayın ayrıca doğrulanmalı.


### 16 Aralık 2026 — Araştırmada kopya kanıtı ağırlıklandırma

Mevcut araştırma motorunda aynı alan adı ve yeterince uzun birebir kaynak metni parmak izi geçişli kaynak grupları oluşturur. Grup başına bir ağırlık, güven puanında kopya şişmesini engeller. Çelişkili iki iddianın aynı metne dayanması halinde hüküm verilmez. Atıflar ve bibliyografya korunur, kullanıcıya kopya uyarısı verilir. Kopya grubunda tarih en erken bilinen tarihle sınırlandırılır. Bu yalnız birebir/boşluk normalize edilmiş metin eşleşmesidir; benzer haberlerin köken bağımsızlığını veya olgusal doğruluğu kanıtlamaz. Yeni API çağrısı yok. Çevrimdışı grup, çelişki ve uçtan uca araştırma testleri eklendi. CI ve yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Zekâ programı: ilk dört adım (#1568–#1572)

- **#1568 (canlı, 88b41b1):** Upstash'e ağ hiç ulaşamadığında da doğrulanmış sahip yerel oturumla girebiliyor; diğer hesaplar kapalı kalıyor. `scripts/test-owner-login-upstash-network-cut.mjs` CI'da.
- **#1569 (canlı, e6365b1):** Türkçe niyet anlama. Dolaylı anlatım, yazım hatası, kısaltma, önceki tura gönderme, çoklu istek, tercih ve önceki kararlarla çelişki okunuyor. 116 kabul + 44 ayrı senaryo. Eski sınıflandırıcı 46/101; ayrı kümede ilk ölçüm 37/44 (%84), dolaylı anlatım 0/4. Ayar sonrası 44/44 olduğu için bu küme artık eğitim sayılır; bir sonraki turda yeni ayrı küme gerekir.
- **#1570 (canlı, e6365b1):** Güvenle anlaşılan selamlaşma ve teşekkür modele araç listesi olmadan gider: istek 67 KB yerine 35 KB. Canlı kontrol: açılış 8,4 sn, 142 MB / 512 MB, şifreli yedek geri okundu.
- **#1571 (birleşti, yalnız test ve belge):** Hafize Intelligence Benchmark, 19 alan; deterministik, simülasyon, gerçek model ve kullanıcı kabulü ayrı katmanlar. İlk ölçüm: 540/540 deterministik, 7/8 simülasyon. `scripts/test-nested-delegation.mjs` başarısız (görev devri çalıştırıcısında, kök neden ayrılmadı). Gerçek model katmanı kota koruması için çalıştırılmadı.
- **#1572 (birleşti, canlıya bir sonraki paketle):** Merkezi araç yetenek kataloğu. 47 aracın her biri için eylemler, parametreler, izin, oturumdaki gerçek durum, maliyet sınıfı, doğrulama yöntemi, başarı ölçütü, hata kodları ve katalogda gerçekten bulunan alternatifler. Çalışma kaydı `ok` yerine `executed` veya `verified` yazar; `verified` sonucun içinde kanıt ister. İsteğin gerektirdiği araç oturumda yoksa model bunu söylemesi ve kullanmış gibi davranmaması için not alır.
- **Uzun görevlere sonradan talimat (Zekâ 6):** Çok adımlı bir görev çalışırken kullanıcının eklediği talimat görevi baştan başlatmadan bir sonraki turda kısıtlara katılır ve değerlendirici onu görür. Tekrarlanan talimat yok sayılır, bitmiş göreve talimat eklenmez (yeni görev olur), duraklatılmış görevde saklanıp sürdürmede kullanılır. `POST /api/orchestrator/runs/:id/instructions` ve `orchestrator_resume` aracının `instruction` alanı.
- **Proaktif takiplerin yönetimi (Zekâ 7):** Öneri kartı tıklanmadan hiçbir kayıt oluşturmaz (mevcut). Oluşturulan takip artık duraklatılıp sürdürülebiliyor ve koşulu ya da kaynakları düzenlenebiliyor; kaldırma zaten vardı. Durumlar ayrı: öneri, etkin, duraklatıldı, kaynak kanıtı bulundu, sona erdi. Düzenleme 7 günlük bitiş tarihini uzatmaz, böylece arka plan okumaları sınırlı kalır. `PATCH /api/task-results/watches/:id`.
- **Yönetim paneli (Zekâ 11, ilk adım):** Gözlem bölümündeki araç tablosu artık "çalıştı" ile "doğrulandı"yı ayrı gösteriyor; doğrulandı yalnızca sonucun kendi kanıtı olduğunda sayılıyor. Gereken aracı o oturumda bulunmayan istekler eksik yetenek türüne göre sayılıyor. Hepsi sunucunun kendi ölçüm kayıtlarından gelir; tahmin veya örnek veri yok.
- **Uyarlanabilir zekâ (Zekâ 3, ilk adım):** Araç turu sayısı artık işin türüne göre belirleniyor. Sohbet en çok 3, tek bir sorgu en çok 8 araç turu başlatabiliyor; derin araştırma, çok adımlı iş, geliştirme ve önceki göreve dayanan mesajlar sunucunun tam sınırını koruyor. Bütçe dolduğunda kullanıcı yine araçsız yazılmış bir son yanıt alıyor. Her turun bütçesi ve kullandığı tur ölçüm kaydına yazılıyor. Amaç basit sorularda gereksiz model çağrısı yapmamak.
- **Türkçe niyet anlama, ikinci ölçüm (Zekâ 1–2):** Kabul kümesindeki iki bilinen hata giderildi (116/116): araştırmadan sonra "bunu rüzgarla karşılaştır" artık araştırma olarak, "Render'da açılış süresi ... analiz et ve düzelt" geliştirme ve derin iş olarak okunuyor. Kurallara göre ayarlanmamış 44 senaryoluk ikinci ayrı küme yazıldı; ilk ölçüm **34/44 (%77)**. Zayıf alanlar ağır yazım hatası, dolaylı hava sorusu ve önceki işe gönderme. Bu kaçırılanlar bilerek düzeltilmedi; test yalnız gerilemeyi engelliyor.
- **Türkçe genelleme (Genelleme programı 1–2):** 160 yeni senaryo yazıldı (toplam 364) ve eğitim, geliştirme, regresyon ve bağımsız test kümelerine ayrıldı. Okuyucuya normalleştirme (İngilizce ve karışık kelimeler, okunuşa göre yazım, konuşma ekleri), yalnız gerektiğinde çalışan yazım düzeltme, kavram kuralları ve eğitim örneklerine benzerlik eklendi. İkinci ayrı küme 34/44'ten 44/44'e, üçüncü 69/102'den 101/102'ye çıktı (ikisi de artık geliştirme kümesi). Kurallardan sonra yazılan bağımsız test kümesinde tek ölçüm **42/58 (%72,4)**; %95 hedefine ulaşılmadı. Belirsiz okumalar ek model çağrısı yapmadan ana modele bütün araçlarla bırakılıyor.
- **Türkçe genelleme 2. tur (Genelleme programı 1):** Önce yeni bağımsız test kümesi (`tr-holdout-5`, 80 örnek, 7'si araç tetiklememesi gereken sohbet) yazılıp kapalı tutuldu. Kurallar dördüncü küme ve yeni geliştirme kümesi (`tr-dev-5`, 53 örnek) ile anlam çerçeveleri olarak yazıldı: sorulan hava durumu, zamanı verilmiş kaçırma kaygısı, saklanmak üzere verilen bilgi, yazılım belirtisi, satın alma seçimi, ekran ve uyanma rahatsızlığı, beklenen belge, önceki sonucu değiştiren kısa istek ve sıra sözcüğüyle seçim. Bağımsız test: **63/80 (%78,8) → 68/80 (%85,0)**; %95 hedefine ulaşılmadı. Sohbet örnekleri 7/7 araçsız kaldı. Toplam senaryo 497. Ek model çağrısı yok.
- **Dinamik araç bütçesi (Genelleme programı 4):** #1576'daki 3 ve 8 turluk sınırlar artık başlangıç bütçesi. Tur her yeni araca ulaştığında veya doğrulanması gereken bir yazma yaptığında bütçe 4 tur (selamlaşmada 2) uzar; en çok 3 kez ve sunucu sınırına kadar. Aynı araçları tekrarlayan, aynı çağrıyı yineleyen veya hiçbir çağrısı başarılı olmayan tur uzatılmaz. Uzatma, çalışmanın model çağrısı bütçesinde son yanıt için bir çağrı kalmıyorsa veya NVIDIA'nın dakikalık ücretsiz sınırında yer yoksa yapılmaz. Bütçe dolunca son yanıt işin bittiğini iddia etmez; neyin kaldığını ve "devam et" ile tam bütçeyle sürdürüleceğini söyler. Her karar `hafize.agent.round_budget` kaydına ve tur ölçümüne yazılır.
- **Benchmark 2.0 (Genelleme programı 3):** Zekâ ölçümünün 19 alanı artık her katman için süre, gerçek model çağrısı sayısı ve hata türlerini de kaydediyor. Deterministik, simülasyon, gerçek model ve kişi/cihaz onayı katmanları ayrı kalıyor. Yönetim merkezindeki Zekâ ölçümü bölümü en yeni sürüm ölçümünü alan alan, gerçek kullanımı da niyet başına ayrı bir tabloda gösteriyor. İlk 2.0 ölçümünde deterministik 59 dosyanın hepsi geçti; simülasyonda 9 betikten 8'i geçti; gerçek model katmanı kota korunduğu için çalıştırılmadı. Kalan simülasyon hatası iç içe uzman çağrısı betiğinde ve önceki ölçümde de vardı.
- **Kontrollü öğrenme (Genelleme programı 9):** Yönetim merkezindeki Kontrollü öğrenme bölümü son 7 günün turlarını yedi sorun türüne ayırır: beğenilmeyen yanıt, çözülemeyen yanıt, araç hatası, eksik araç, belirsiz niyet, niyet ile kullanılan aracın uyuşmaması ve araç turu bütçesinin dolması. Her tür için önerilen iyileştirme yolu (regresyon senaryosu, yönlendirme, model, araç, bütçe) gösterilir. Sayımda metin kullanılmaz; beğenilmeyen yanıt yalnız sizin kendi geri bildiriminizden sayılır. Bir isteği örnek olarak vermek için metni yazıp beklenen niyeti seçer ve izin kutusunu işaretlersiniz; izin yoksa kayıt yapılmaz. Örnek sahibinin anahtarıyla şifreli saklanır, istenince silinir. Sahip örneği onaylar veya yok sayar. Onay hiçbir şeyi kendiliğinden değiştirmez: onaylanan örnekler değerlendirme kümesi biçiminde dışa aktarılır ve kümeye ancak PR ile, CI geçince eklenir. Hafize bu yolla kendi kurallarını, izinlerini veya güvenlik ayarlarını değiştiremez. Örnekler şifreli yedeğe henüz dahil değil; Render uykusunda kaybolmaması için onaylananları dışa aktarmak gerekir.
- **Hey Hafize model hattı (Genelleme programı 7):** `mobile/wake-model/hey_hafize.py` izin ve lisans denetimi, konuşmacıya göre bölme, gürültü karıştırma, eğitim, int8 nicemleme, ölçüm ve model kartını tek komutta yapıyor. Özellik hesabı uygulamadaki MFCC ile aynı; bu, Android testlerinin okuduğu bir altın dosyayla her derlemede denetleniyor. Uygulamadaki `TrainedKeyword.kt` modeli ancak SHA-256, biçim, `synthetic=false` ve kendi kapıları (en az 20 konuşmacı, 100 test klibi, 5 saat olumsuz ses, en çok %10 kaçırma, saatte en çok 0,5 yanlış uyanma) tutarsa yüklüyor; tutmazsa kişisel modele dönüyor. Lisanslı Türkçe hazır model bulunamadığı ve izinli gerçek veri olmadığı için **uygulamada eğitilmiş model yok**; sentetik deneme her zaman "hazır değil" çıkıyor. Fiziksel cihaz deneme adımları `mobile/wake-model/README.md` içinde.
- **Görev takibi (Genelleme programı 8):** Yönetim merkezindeki Çok adımlı görevler bölümü her görev için kaç adımın bittiğini, onay bekleyen ve hata veren adım sayısını gösterir. Ayrıntı; şimdi çalışan, sıradaki, onay bekleyen, başarısız ve tamamlanan adımları, eklenen talimatları ve sonucu listeler. Çalışan görev Duraklat ile bir sonraki kayıt noktasında durur; Sürdür ile kaldığı yerden devam eder ve tamamlanan adımları yeniden çalıştırmaz. Talimat ekle çalışan, duraklatılmış veya kesintiye uğramış göreve talimat ekler. Sürdürme yalnız arka plandaki salt okunur araştırma görevlerinde açıktır; böylece hiçbir yazma işlemi tekrarlanamaz. Bütçesi biten, bitmiş, onay bekleyen veya yazma sonucu belirsiz görev sürdürülemez ve nedeni gösterilir. Acil durdurma açıkken sürdürme reddedilir. Görev kaydı veritabanındadır; sunucu yeniden başlasa da geçmiş kalır ve görev sürdürülebilir. Render'ın ücretsiz planında disk uyku sırasında silindiği için kayıt şifreli yedekten geri gelir; geri gelen görev yalnız tekrarlanması güvenli okuma adımlarından oluşuyorsa sürdürülebilir, değilse yalnız geçmiş olarak gösterilir. Sohbetteki tek turlu görevler bu bölümde değil, sohbetin kendisinde kalır.
- **Gerçek tarayıcı testleri (Genelleme programı 6):** Hafize'nin gezinme kodu artık GitHub Actions'ta Linux ve Windows üzerinde gerçek Chromium ile sınanıyor. 16 senaryonun hepsi iki sistemde de geçti: okuma, gölge DOM, erişilebilirlik ağacı, tıklama, kaydırma, sayfa değişimi, onaylı ve onaysız form, parola alanı, sekmeler, indirme, ağ hatası ve kurtarma, geç yüklenen sonuç ve yerel adresin engellenmesi. Sayfalar testin kendi sunduğu yerel test sayfaları; genel bir siteye gidilmiyor, erişim sınırları aşılmıyor. Sonuçlar "gerçek tarayıcı" olarak ayrı raporlanıyor, simülasyon testleriyle karışmıyor. Yerel yardımcı (local companion) üzerinden gerçek kullanıcı bilgisayarında test henüz yapılmadı.
