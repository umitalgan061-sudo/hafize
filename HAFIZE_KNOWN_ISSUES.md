# Hafize bilinen sorunlar

## 20 Aralık 2026 · Sesli anında yanıtın sınırları

- Hızlı sohbet yolu araç kullanmaz: kısa genel bilgi sorularında web'e bakılmaz, cevap modelin kendi bilgisinden gelir. Güncel bilgi gerektiren sözcükler (bugün, son, fiyat, haber, makam sahipleri, skor) bu yolu kapatır, ama listede olmayan güncel bir konu modelin eski bilgisiyle yanıtlanabilir.
- Cihazdaki saat ve tarih telefonun saatine dayanır.

## 20 Aralık 2026 · Türkçe yönlendirme %95 hedefinin altında

- Kilitli bağımsız kümede doğruluk %91,7 (20 Aralık ikinci tur). En zayıf niyet: genel soru (%84); bağlam gerektiren ve kural kelimesi taşımayan istekler kurallı sınıflandırıcının sınırında. Sonraki adım: kural yerine mevcut benzerlik katmanını (`intent-similarity.ts`) yeni geliştirme kümesiyle genişletmek, bağımsız kümeye bakmadan.

## 20 Aralık 2026 · Kesin hesap: üs, kök, kalan, faktöriyel ve gün sayısı

- Hafize'nin yerel hesabı (modelden önce kesin sonucu iletiyor) artık "2 üzeri 10", "2^10", "144'ün karekökü", "√2", "17 mod 5", "17'nin 5'e bölümünden kalan", "5 faktöriyel"/"5!" biçimlerini de hesaplıyor. Matematik kuralına uygun: üs sağdan sola, -2^2 = -4. Negatif kök, 18'den büyük faktöriyel, ondalıklı kalan ve 9 katrilyonu aşan sonuçlar modele bırakılıyor.
- Gün sayısı: "29 Aralık'a kaç gün var", "15 Mart 2026'dan beri kaç gün geçti", "1 Ocak 2026 ile 20 Aralık 2026 arası kaç gün", "25.12.2026 tarihine kaç gün var" kullanıcının kendi takvim gününe göre kesin hesaplanıyor; yıl verilmezse ileri soruda gelecek, geçmiş soruda geçmiş tarih alınıyor. Geçersiz tarihler (31 Şubat) modele bırakılıyor.
- Sınır: bu yerel hesap yalnız sohbet isteğine not olarak ekleniyor; modelin notu kullanması sunucu tarafında zorlanmıyor.

## 20 Aralık 2026 · iPhone sesli sohbet: ses yolu ve yedek ses

- 19 Aralık akşamı sahibin ekran görüntüsünde Hafize konuşurken mikrofon simgesi açıktı. iPhone yanıt hazırlanırken mikrofonu yeniden açıyordu; yanıt başlarken mikrofon henüz kapanmadığı için ses ahizeye gidiyor ya da çok kısık çıkıyordu. #1690 (117b42d, canlı): iPhone'da cümle gönderildiği andan konuşma bitene kadar mikrofon kapalı; yanıt, mikrofon kapanana kadar en fazla 0,9 sn bekliyor; ses her cümleden önce hoparlöre veriliyor; ortak ses öğesi her dokunuşta tam seviyede yeniden açılıyor; tek konuşmacılı seslerde boş "Türkçe konuşmacı" kutusu gizli.
- Yedek ses: indirilen ses ya da NVIDIA sesi başlatılamazsa yanıt artık sessiz kalmıyor; aynı yanıt cihazın kendi Türkçe sesiyle okunuyor ve ekranda nedeni yazıyor. Yanıt başına bir kez; sonraki yanıt yine seçilen sesi dener. Ses izni yoksa (dokunuş gerekiyorsa) eski uyarı gösteriliyor.
- Sınır: iPhone'un sesi gerçekten hoparlöre verdiği bu ortamdan doğrulanamıyor. Kullanıcı müdahalesi bekliyor: Hafize'yi kapatıp açtıktan sonra sesli sohbette sesin duyulduğunu telefonda görmek. Uzun bir yanıt hazırlanırken iPhone'da sesle araya girilemiyor; küreye dokunmak gerekiyor.

## 19 Aralık 2026 · Mantık ve görsel tarama

- Tarama yöntemi: `@ts-nocheck` taşıyan 124 dosya geçici bir kopyada tür denetiminden geçirildi ve tanımsız adlar ayıklandı; tek gerçek hata komut kütüphanesi raporundaki `invalid` değişkeniydi (#1687, kapandı). Diğer uyarılar türsüz JavaScript'in yanlış alarmları.
- `scripts/test-prompt-library-*.mjs` içindeki emekli betiklerin bir kısmı ana dalda da `api.saveItems is not a function` ile düşüyor; denetim paketinde değiller, dokunulmadı.
- Görsel tarama: giriş ekranının ötesi sahibin Google oturumu gerektirdiği için oturum açılmış arayüz gerçek tarayıcıda incelenmedi. Kullanıcı müdahalesi bekliyor: gördüğü görsel sorunların ekran görüntüleri.

## 19 Aralık 2026 · Sesli sohbet ve yeni okuma yollarının sınırları

- Telefonda Hafize konuşurken mikrofon kapalı; konuşurken araya girmek için küreye dokunmak gerekiyor (önceden sesle araya girilebiliyordu ama ses duyulmuyordu). NVIDIA ses tanıma seçiliyse mikrofon her yanıttan sonra yeniden açılıyor; iPhone bazı durumlarda izni yeniden sorabilir.
- Düzeltme gerçek iPhone'da denenmedi; ses hâlâ gelmezse iPhone'un sessiz modu kapatılmalı ya da Ayarlar > Ses'ten indirilen veya sunucu sesi seçilmeli.
- Kapandı (#1684): "Buradaki bilgileri Excel'e aktar" artık çalışıyor; yalnız Hafize'nin o sayfada okuduğu en çok 2 tablo × 8 satır ve 6 ürün aktarılıyor.
- Shapefile okuma yalnız .zip içindeki ilk 5 katmanı ve her katmanın ilk 20 kaydını okuyor; 64 MB'tan büyük dosyalar atlanıyor.

## 18 Aralık 2026 · Yeni yeteneklerin sınırları

- `geo_compute` alanı eşit alanlı küre üzerinden ve kenarları büyük daire kabul ederek hesaplıyor; parsel ölçeğinde pyproj ile 1e-7, Türkiye büyüklüğünde 4e-5 göreli fark var. TUREF ile WGS 84 eşit kabul ediliyor (fark genellikle 1 m altında) ve sonuç bunu söylüyor. ED50 dönüşümü yapılmıyor.
- PDF yalnız standart Helvetica yazı tipini kullanıyor; Türkçe harfler doğru, emoji ve Latin dışı yazılar `?` olarak çıkıyor.
- QR kodu en çok 1200 bayt taşıyor; kod görseli sohbette ve görsel deposunda kalıyor.
- Modelin yeni araçları kendiliğinden doğru seçtiği gerçek modelle ölçülmedi.

## 18 Aralık 2026 · Üretilen dosyalar ve gerçek Chromium testleri

- Kapandı: üretilen Word/Excel dosyaları hiç silinmiyordu; 20 dosyadan sonra yeni dosya `ARTIFACT_CAPACITY` (507) ile reddediliyordu. #1673 ile dosya 24 saat indirilebilir, sonra siliniyor; makbuz son indirme zamanını ve sunucu yeniden başlarsa daha önce kaybolabileceğini söylüyor.
- #1672'nin ilk koşusunda Chrome'u doğrudan çalıştıran iki hayvan testi paralel grupta `spawnSync ... ETIMEDOUT` verdi. Bu tür altı test dosyası da sıralı gerçek Chromium grubuna alındı; grup bir kez ısınma açılışıyla başlıyor (90 sn sınır, süre yazdırılıyor). Ürünün 15 sn açılış sınırı değişmedi. Bir koşuda ısınmadan önce `page-inspection` üç denemede `BROWSER_START_TIMEOUT` vermişti; ısınmadan sonraki koşular yeşil.

## 18 Aralık 2026 · BROWSER_CONNECT_TIMEOUT ölçümü

- Ölçülen aşama: Chromium DevTools adresini yazdıktan sonra WebSocket'in açılması (sunucu kipinde 5 sn sınırı). Tam regresyonda (run 50306515370, 1. deneme) `web-browse-session-dom` testi 19,7 sn sürüp bu aşamada düştü; aynı test tek başına ve yeniden koşuda geçti. Neden: 4 çekirdekli CI makinesinde yüzlerce test dosyası aynı anda koşarken soğuk Chromium'a işlemci kalmaması.
- Düzeltme: gerçek Chromium başlatan beş test dosyası ayrı bir gruba alındı; geri kalan paket bittikten sonra tek tek koşuyorlar. Üretimdeki 5 sn sınırı ve `headless-browser.ts` değişmedi (işçi ve yardımcı hash'leri aynı). Yeni bir gerçek Chromium testi gruba eklenmezse test başarısız olur.

## 18 Aralık 2026 · Yardımcı güncelleyicisi neden okuyamadığını söylüyor

- `node scripts/companion-update.mjs` artık `NO_LIVE_VERSION` yerine nedeni yazıyor: sertifika zinciri (TLS), zaman aşımı, ad çözümleme (DNS), proxy reddi, HTTP durumu, yönlendirme, bağlantı. TLS'de Windows için `node --use-system-ca scripts/companion-update.mjs` önerilir; TLS doğrulaması hiçbir yolda kapatılmaz. Port 18787'yi Hafize yardımcısı mı yoksa başka bir program mı tutuyor, eşleşme kodu gönderilmeden ayırt edilir; güncelleyici hiçbir programı kendisi kapatmaz.
- Bu değişiklik yardımcı hash'ini (`ff99f2a9`) değiştirmez; çalışan kurulum yeniden kurulmaz. Yeni mesajlar sahibin bilgisayarına bir sonraki yardımcı güncellemesinde ya da `git pull --ff-only` ile gelir.

## 18 Aralık 2026 · Paket 2 komut listesi

- “Buradaki bilgileri Excel'e aktar.” canlı sekme açıkken de sekmeye gitmiyor; sayfa tablosunu Office dışa aktarımına bağlayan yol yok. Henüz geliştirilmedi.
- Komut listesinin model gerektiren yarısı (sayfa özeti, karşılaştırma, üç kaynaklı araştırma) gerçek modelle canlıda denenmedi. Kullanıcı müdahalesi bekliyor: Model Laboratuvarı ve canlı sekme denemesi.
- Paket 6: hafıza TTL, sahip ayrımı, tekrar tespiti ve birleştirme kodda ve testli; Render yeniden başlatmasında kayıt sayısının korunduğu sahip oturumuyla ölçülmedi (yayın denetimi yalnız şifreli yedeğin geri okunmasını doğruluyor).

## 18 Aralık 2026 gece notu

- `lib/web-browse-session-dom.test.ts` ana dal koşusunda bir kez `BROWSER_CONNECT_TIMEOUT` ile düştü, yeniden koşuda geçti (değişmemiş test, kararsız). Tekrarlarsa test zaman aşımı incelenmeli; eşik düşürülmeyecek.
- Türkçe yönlendirme havuzunun ayrık kümesinde %93,8; %95 hedefinin altında. Kalan hatalar `node scripts/eval-turkish-routing.mjs` çıktısında.
- Windows yardımcısı eski: kurulu `f2a7007ac4d642da`, beklenen `sha256:ff99f2a939bb7c3e`. Kullanıcı müdahalesi bekliyor.
- Bulut işçisi #1654 ve #1660 sonrası yeniden dağıtılmadı; iki `owner-only` anahtarı kapalı. Kullanıcı müdahalesi bekliyor.

## 18 Aralık 2026 güvenlik notu

- Acil durdurma, öğrenme ve ölçüm panelleri #1656 ile canlıda erişilebilir oldu. Acil durdurmanın sahip oturumuyla çalıştığı canlıda denenmedi; deneme otomasyonları durdurup yeniden açmayı gerektiriyor. Kullanıcı müdahalesi bekliyor (isteğe bağlı).

## 18 Aralık 2026 bellek notu

- Bulut işçisi 512 MB'de üç sekmeyi aynı anda açık tutamıyor (ölçüldü: 488 MiB'te koruma). #1654 ile yalnız etkin sekme açık kalıyor; geri dönülen sekme yeniden yükleniyor, o sekmedeki form içeriği ve geri/ileri geçmişi korunmuyor. Yerel yardımcıda bu sınır yok.
- Ölçüm Docker'da 512 MB sınırıyla yapıldı, Render'da değil. İşçi yeniden dağıtılıp bulut canlı sekmesi açıldığında Render günlüklerindeki `memory_limit_near` kayıtları izlenmeli. Kullanıcı müdahalesi bekliyor: işçinin yeniden dağıtımı.

## 18 Aralık 2026 akşam notu

- Bulut canlı sekmesi kodu canlıda (#1652) ama kapalı. Açmak için iki Render anahtarı ve işçinin yeniden dağıtımı gerekiyor; 512 MB bellek ölçümü ve düzeltmesi #1654 notunda. Kullanıcı müdahalesi bekliyor.
- Bulut canlı sekmesindeki her etkileşim bir POST isteği olduğu için sahip hesabında Upstash denetim kaydı yazıyor (güvenlik kaydı, bilerek azaltılmadı). Uzun kullanımda kota izlenmeli.

## 18 Aralık 2026 öğleden sonra notu

- Çözüldü (#1648, canlı): yerel yardımcı bağlıyken panel adres çubuğu Google gibi gömülmeyi reddeden sitelerde boş “Gömülü görünüm” gösteriyordu.
- Çözüldü (#1650, canlı): “X'i tarayıcında aç” istekleri modele gidiyor, model yanıt vermeyince hiçbir şey açılmıyordu.
- Açık: bulutta genel web iki anahtarla açılabilir ama henüz açılmadı; 512 MB işçide bellek gözlemi gerekiyor. Kullanıcı müdahalesi bekliyor.

## 18 Aralık 2026 notu

- No 2: görev bildirimi yoklaması artık gizli sekmede seyreliyor ve 10 dakika sonra duruyor (#1640, canlı). Durum: Canlıya alındı; Render uyku gözlemi açık.
- Yeni: bulut işçisinin ve yerel yardımcının güncel olup olmadığı artık kod özetiyle görülebiliyor (#1641), ama ikisi de henüz güncellenmedi. Kullanıcı müdahalesi bekliyor.
- Yeni: bulut tarayıcıda genel web kapalı; ağ yalıtımı ve güvenlik testleri tamamlanmadan açılmayacak. Tamamlanmadı.

35 bulgu, 14 Aralık 2026 denetim raporundan (main `f454acb` üzerinde statik inceleme). Durumlar: Açık, Kısmen, PR'da, Çözüldü (merge), Canlıda doğrulandı.

| No | Öncelik | Alan | Sorun (kısa) | Durum | Kanıt |
|---|---|---|---|---|---|
| 1 | P0 | Upstash | Her korumalı API isteğinde denetim EVAL'i, devre kesiciyi atlıyor | Çözüldü (canlı doğrulama bekliyor) | #1410 `1042067` |
| 2 | P0 | Upstash | Avatar 45 sn, cihaz paneli 30 sn, görev bildirimi 60 sn yoklama, gizli sekmede de | Canlıya alındı (#1640 `0f95f32`; Render uyku gözlemi açık) | Doğrulama: avatar ve cihaz paneli gizli sekmede zaten duruyor; görev bildirimi gizli sekmede masaüstü bildirimi için bilerek sürüyor ve izleme deposu 30 sn önbellekli. Avatar ayarı her yoklamada Upstash GET yapıyordu: 5 dk sunucu önbelleği eklendi (sekme başına günde ~1.900 komut yerine ~290).  Cihaz paneli okumaları üye ve kurulum başına 60 sn önbellekte, her değişiklikte siliniyor (#1446 `dd686e7`). |
| 3 | P0 | Yönetim merkezi | Kesintide /admin.html sessizce ana sayfaya gidiyor | Çözüldü | #1409, `db41b19` |
| 4 | P0 | Oturum | Uyku sonrası sahip oturumu yalnız Upstash'ten kurtarılıyor; Upstash hatasında tüm /api 503 | Kısmen (karar) | Upstash'siz imzalı oturum yedeği çıkış (logout) iptalini zayıflatır; kural gereği yapılmadı. Kesintide Google ile yeniden giriş yerel sahip oturumu açıyor. Asıl çözüm: kota tüketimini düşürmek (#1410) ve kalıcı yerel anlık görüntü (bulgu 6). #1446: üye askıya alma/iptal okuması 30 sn önbellekte; askıya alma, iptal ve silme önbelleği hemen temizliyor, güvenlik zayıflamadı. Uyku sonrası kota kesintisinde üye girişi bilerek kapalı kalıyor. |
| 5 | P0 | Listeler | 5 sn oturum zaman aşımı, tek deneme | Çözüldü (#1416 `a334fa5`; oturum: 20 sn + geri çekilme #1409; model/ajan listesi 5/15/30/60 sn otomatik yeniden deneme ve sekme görünür olunca deneme) | #1409 |
| 6 | P0 | Kalıcı hafıza | Render dosya sistemi geçici | Kısmen doğrulandı | Şifreli GitHub birincil yedeği canlıda okunuyor. İkinci kopya ve geri yükleme hata senaryoları yalıtılmış testte geçti. Canlı kayıtlar üzerinde kurtarma deneyi yapılmadı |
| 7 | P0 | Görev kurtarma | Zamanlama deposu kotadayken açılışta çökme | Çözüldü (#1412 `e6147d0`, canlı doğrulama bekliyor) | Açılış "bozulmuş" modda tamamlanır, depo en çok dakikada bir yeniden bağlanır, kayıt yapılmadıysa hata döner |
| 8 | P0 | Proaktif | Kaçırılan cron dakikası telafi edilmiyor | Çözüldü (#1419 `705c24f`) | Geç kalan zamanlayıcı son 5 dakikada kaçan dakikayı bulur ve kuralı bir kez çalıştırır; uzun uykudan sonra eski çalıştırmalar tekrarlanmaz, kural oluşturulmadan önceki dakikalar sayılmaz. |
| 9 | P0 | NVIDIA | Ön plan için anahtar başına RPM sınırı yok | Çözüldü (#1421 `7807055`) | Anahtar başına kayan bir dakikalık pencere: varsayılan 36 istek/dk (HAFIZE_NVIDIA_RPM, 5–600). Ön plan en çok 8 sn bekler, daha uzunsa yerel 429 döner ve sağlayıcıya istek gitmez; arka plan işleri dakikalık bütçenin yarısıyla sınırlı. NVIDIA'nın gerçek sınırı ölçülmedi, varsayılan temkinli tutuldu. |
| 10 | P0 | NVIDIA | 429 "sonraki modele geç" sayılıyor, tüm zincir yanıyor | Çözüldü (#1420 `2b0e92f`) | 429 tek modelin kapasitesi olabilir diye bir model daha denenir; ikinci 429 anahtar sınırı sayılır, zincir durur ve diğer modeller soğumaya alınmaz. Hafize'nin kendi arka plan ertelemesi model hatası sayılmaz. |
| 11 | P0 | Performans | Ana sunucu 512 MB içinde Chromium başlatıyor | Çözüldü (#1422 `75eb0f7`, canlı `5ae3516`) | Chromium açılmadan önce konteynerin boş belleği okunur (cgroup); 160 MB'tan azsa (HAFIZE_BROWSER_MIN_FREE_MB) tarayıcı açılmaz, kullanıcı yerel motora yönlendirilir ve API ayakta kalır. Sunucu tarafı Chromium tek işleyici, 128 MB JS yığını, GPU ve arka plan işi kapalı. Canlı bellek ölçümü henüz yapılmadı. |
| 12 | P0 | Tarayıcı | Tarayıcı işçisi bellek koruması gevşek | Çözüldü (#1427 `d840284`) | Ayrı tarayıcı işçisi artık ana sunucudaki korumayı da kullanıyor: boş bellek 160 MB altındaysa yeni Chromium açılmaz (503 BROWSER_MEMORY_PRESSURE), açılan Chromium tek renderer ve 128 MB JS yığınıyla sınırlı; oturum içindeki %93 kesici aynen sürüyor. #1422 ile eklenen bellek modülü işçi imajına kopyalanmıyordu; Dockerfile düzeltildi ve imajdaki her içe aktarmayı denetleyen test (`lib/browser-worker-image.test.ts`) eklendi. |
| 13 | P0 | Otomatik geliştirme | Kural dosyası her turda 3000+ satır şartı koşuyor | Çözüldü (#1443 `60cfa73`) | Ümit'in onayıyla (14 Ara) `HAFIZE_RULES.md` tek kural kaynağı yapıldı: satır şartı kaldırıldı, güvenlik kuralları kelimesi kelimesine korundu, test zorunlulukları ve yayın onay kuralları ayrı bölümlerde. `lib/hafize-rules.test.ts` bu satırları korur. |
| 14 | P1 | Listeler | Model listesi her açılışta canlı NVIDIA çağrısı, önbellek yok | Çözüldü (#1415 `c5109d8`) | 6 saat önbellek, 5 sn zaman aşımı, hata olursa son iyi liste; embed/rerank/retriever/reward modelleri seçiciden çıkarıldı |
| 15 | P1 | Model | Seçilen model ilk denenmiyor | Çözüldü (#1428 `44debf6`) | Kişinin seçtiği model, uzman ajan seçilmemişse ve model NVIDIA canlı kataloğunda sohbet modeli olarak varsa (kullanılamaz listesinde değilse) varsayılan zincirden önce denenir; başarısız olursa zincir aynen sürer. Ağ geçidi ve kıyaslama yolu etkilenmez. |
| 16 | P1 | Dağıtım | Eski Firebase adresi API'yi Firebase'e yönlendiriyor | Karar uygulandı (14 Ara) | Ümit'in seçimi: eski site yayında kalıyor, Render ana canlı ortam. Eski depoda günlük kendini geliştirme dallarının push derlemeleri kapatıldı (başarısız önizleme koşuları durdu, yayın tetiklenmedi). Dalları eski sunucudaki zamanlanmış görev açıyor; kaynağı kapatmak Ümit'in adımı (görevi silmek veya dal oluşturmayı kural setiyle engellemek). İkinci sunucudaki ücretli sesli sohbet yolu yalnız sahibe açık; son yayın günlüğünde anahtar tanımlı değildi. |
| 17 | P1 | NVIDIA | Ajan çalıştırması 200 tur / 3 saat; çağrı bütçesi yok | Çözüldü (#1433 `cf37d14`) | Her ajan çalıştırmasının NVIDIA çağrı bütçesi var (varsayılan 600, HAFIZE_AGENT_NVIDIA_CALLS 20–5000); uzman alt ajanlar ve model yönlendirici yeniden denemeleri dahil sayılır. Bütçe dolunca döngü bir sonraki turun başında durur ve kişiye Türkçe açıklama verir; devam yeni bir çalıştırmayla yapılır. |
| 18 | P1 | NVIDIA/Upstash | Saatlik uyanmada canlı model yoklamaları | Çözüldü (#1429 `e63774c`) | Render uyandığında OpenRouter, Mistral, Groq ve özel model yoklamaları ile günlük gelişim tıkı artık hemen çalışmıyor; ilk oturum açmış /api isteğinden sonra (en az 60 sn ısınma ile) başlıyor ve 15 dakikalık tık son 30 dakikada etkinlik yoksa atlanıyor. HAFIZE_BACKGROUND_PROBES=always eski davranışı geri getirir. |
| 19 | P1 | Upstash | Beş ayrı yoklayıcı, tek değişiklik akışı yok | Çözüldü (#1426 `15ed1ff`) | Yoklayıcılar artık her istekte Upstash'e gitmiyor: sohbet eşitleme dizini bu sunucudaki yazmalarla güncel tutulan önbellekten (en çok 5 dk) gelir, izleme sonuçları 5 dk önbellekten okunur; kendi yazmaları önbelleği hemen yeniler. Cihaz paneli okuması zamana bağlı olduğu için önbelleğe alınmadı (bulgu 2 kalanı). |
| 20 | P1 | Upstash | Sunucu tıkları vadesi gelmemişken okuyor | Çözüldü (#1423 `5ae3516`, canlı) | Zamanlama deposu son gördüğü anlık görüntüden bir sonraki vade zamanını hatırlar; vade gelmemişse tık Upstash'i okumaz. Bu sunucudaki değişiklikler hemen işlenir, başka yerden yazılanlar en geç 15 dk içinde görülür (tek örnek çalıştığı için yeterli). |
| 21 | P1 | Upstash | Günlük bütçe yok, yalnız 1 saat duraklama | Çözüldü (#1414 `444c3a5`) | Günlük komut sayacı (kaynağa göre), varsayılan 12.000/gün; aşılınca yalnız arka plan tıkları durur; yönetim merkezinde görünür. Sayaç süreç içi: Render yeniden başlarsa sıfırlanır (eksik sayar, fazla saymaz). |
| 22 | P1 | Görev kurtarma | Duraklamada kurtarma uç noktası 503, kapsüle düşmüyor | Çözüldü (#1425 `37df4e4`) | Kalıcı kayıt (Upstash) erişilemezken tarayıcının şifreli kapsülü "doğrulanmamış" işaretiyle döner; sayfa son bilinen kayıtları "kesin sonuç değil" notuyla gösterir, görevi kapatmaz ve kayıt geri gelince otomatik günceller. Geçerli kapsül yoksa 503 sürer. |
| 23 | P1 | Hafıza | Birleştirme 20 dk boşta bekliyor, Render 15 dk'da uyuyor | Çözüldü (#1418 `3b762c8`) | Sohbet 6 dk sessiz kalınca birleştirilir, arka plan geçişi 3 dk'da bir çalışır; en geç 9. dakikada, uykudan önce biter. HAFIZE_CONSOLIDATE_IDLE_MS ile değiştirilebilir. |
| 24 | P1 | Paralel ajanlar | Tek işlikli arka plan işçisi | Karar: bilerek tek iş (14 Ara) | Bir ajan çalıştırmasının içinde araç çağrıları ve uzman alt ajanlar zaten paralel (`Promise.all`, `maxParallelAgents`). Arka plan işçisi tek iş kalıyor: işler GitHub depolarına yazıyor ve yayın kilidine bağlı, Render Free 512 MB bellek, NVIDIA dakikalık sınırı ortak ve Upstash günlüğü 1 Ocak'a kadar kotada. Paralel arka plan, kota ve bellek ölçüldükten sonra yeniden değerlendirilecek. |
| 25 | P1 | Test | Birleştirme kapısı zayıf; #1408 kırmızı CI ile merge edildi | Çözüldü (14 Ara, Ümit kurdu) | "Hafize Main Protection" kural seti etkin, istisnasız: `main` silinemez, zorla push edilemez, değişiklik PR ile gelir, dal güncel olmalı ve dört kalite denetimi zorunlu. GitHub kural API'siyle doğrulandı. Hafize'nin kendi merge akışı zaten `mergeable_state=clean` ve güncel taban istiyor, uyumlu. Bulut Run iş akışı `main`'e push edemezse dala düşüyor. |
| 26 | P1 | Dağıtım | Sürüm cron'u onaysız dağıtıyor | Çözüldü (#1441 `134435a`) | Ümit'in kararı: rutin, güvenli, CI'ı yeşil değişiklikler otomatik yayınlanır. Yayın zaten yalnız yeşil `main`, yalnız çalışma zamanı değişince ve etkin görev yokken yapılıyordu. #1441 yayından sonra gerçek işlev kontrolü ekledi: ana sayfa, kısa sağlık yanıtı, özel API'nin oturumsuz isteği reddetmesi. İlk kullanım: sürüm işi 49283092927. |
| 27 | P1 | Performans | Statik dosyalar tümüyle belleğe okunuyor | Çözüldü (#1435 `88480fc`) | 1 MB ve üzeri dosyalar diskten akışla gönderilir, gerekiyorsa anında sıkıştırılır; sıkıştırılmış gövde önbelleği toplam 24 MB, tek kayıt 2 MB ile sınırlı. Yerelde gerçek sunucuyla denendi: 15 MB işçi paketi br ile 4,0 MB geldi ve bayt bayt aynı çözüldü. |
| 28 | P2 | Model | Model kimlikleri ~12 dosyada sabit | Çözüldü (#1439 `58df36d`) | Paylaşılan kimlikler `lib/model-ids.ts` içinde; `lib/model-ids.test.ts` başka dosyada yeniden yazılmalarını engelliyor. |
| 29 | P2 | Yönetim | Yönetici hazırlığı sağlık ucunda görünmüyor | Çözüldü (#1437 `1fe4c2f`) | Upstash hesap deposu duraklamışken (kota, yetki, hız sınırı) sağlık ucundaki auth bileşeni "hazır" yerine "uyarı" gösterir; sahibe görünen ayrıntı sabit sözcüklerle nedenini söyler. Ek Upstash çağrısı yapılmaz. |
| 30 | P2 | Upstash | Görsel/belge sınırları ücretsiz 256 MB'ın çoğu | Çözüldü (#1436 `de88f21`) | Hesap başına kalıcı görsel sınırı 96 MB yerine 48 MB, belge sınırı 64 MB yerine 32 MB (şifreli ve base64 haliyle yaklaşık 107 MB). Ortam değişkeniyle eski sınırlara kadar ayarlanabilir. Saklanan hiçbir şey silinmez; sınırı aşan hesap yalnız yeni yükleme yapamaz. Hesaplar arası toplam sınır yok (Upstash betiği hesabın anahtar alanı dışına çıkmıyor). |
| 31 | P2 | Performans | index.html 49 modül, 43 stil | Ölçüldü, karar: değiştirilmedi (14 Ara) | `public/index.html` 50 betik ve 66 stil dosyası yüklüyor; toplam 1,5 MB, brotli ile 382 KB. Büyük dosyalar sıkıştırılmış ve önbellekli (#1435). Dosyaları tek pakette birleştirmek yükleme sırasını değiştirir ve burada görsel arayüz testi yapılamadığından çalışan arayüzü bozma riski taşır; kazanç yalnız istek sayısında. Gerçek tarayıcıda ölçümle ayrı bir iş olarak yapılmalı |
| 32 | P2 | Tarayıcı | Tek alan adı, DOM anlık görüntüsü yok | Kısmen (14 Ara) | DOM yapısı ve ağ özeti `web_page_render` içinde, salt okunur (#1451, canlı `5e37eba`); harita katmanları tek tek sınanabiliyor (#1455). Uzak etkileşimli tarayıcının tek alan adıyla (kentrehberi.ankara.bel.tr) sınırlı olması güvenlik kararı; genişletme kapsamı ve riski Ümit'e sorulacak |
| 33 | P2 | Kod sağlığı | Tek parça server.ts, kopya modüller | Kısmen (14 Ara) | `server.ts` 3.389 satır, `lib/` altında 280 modül. Bozuk ve CI dışında kalan araç izni testi onarılıp CI'a eklendi (#1459). `server.ts`'i bölmek tüm API yollarına dokunan büyük bir değişiklik; canlı özellikleri riske atmamak için bu programda yapılmadı |
| 34 | P2 | CI | Kalite işi her push'ta iki kez, Windows dahil | Karar: değiştirilmedi | İki koşu farklı iş görüyor: dal push koşusu Hafize'nin kendi geliştirme ajanının commit bazlı CI beklemesine, PR koşusu main ile birleşik halin testine hizmet ediyor. Depo herkese açık olduğundan dakikalar ücretsiz. Birini kaldırmak otomasyonu bozabilir. |
| 35 | P2 | Güvenlik | /api/health yapılandırma ayrıntısı gösteriyor | Çözüldü (#1434 `f51eeee`) | Oturum açmamış ziyaretçi /api/health yanıtında yalnız genel durumu, bileşen durumlarını ve dört evet/hayır bayrağını görür; model listeleri, devre kesici durumu, limitler, bütçeler ve yapılandırma yalnız sahibe gösterilir. Üyeler zaten 403 alıyordu. |
| 36 | P1 | Proaktif | GitHub zamanlanmış çalışmaları çok gecikiyor veya hiç başlamıyor | Açık, ölçülüyor (14 Ara) | Son beş gün: 04.00 (01.00 UTC) kalite ve bakım koşusu 11-15 saat geç başladı (12.30-16.13 UTC); günde iki kez planlanan Render yayını günde bir kez, 19.00-22.00 UTC arasında koştu; saatlik proaktif izleme uyandırması 06.59 UTC'de eklendiğinden beri hiç koşmadı. Render uyurken onaylı izleme kontrolleri bu yüzden saatlik yapılamıyor. Artık her zamanlanmış koşu gecikmesini özetine yazıyor ve 60 dakikadan fazlaysa uyarı veriyor (`scripts/schedule-delay.mjs`). Güvenilir saatlik uyandırma için ücretsiz bir dış zamanlayıcı seçeneği Ümit'e sunuldu |
| 37 | P1 | Firebase | Eski yönlendirme sitesinin Hosting depolama kotası dolu | Açık | [429 kaydı](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732861432). Mevcut kök adres Render'a 302 döndürüyor. Sürüm silme veya ücretli yükseltme yapılmadı |
| 38 | P1 | NVIDIA | Gerçek model ölçümü bu sürümde yeniden koşulmadı | Açık, sahibin işlemi gerekiyor | NVIDIA anahtarı yalnız Render'da. Erişim, Türkçe, akıl yürütme, kod, araç çağrısı ve süre ölçümü Ayarlar'daki NVIDIA Model Laboratuvarı'ndan Render'da çalışıyor; bu oturumdan anahtar olmadan çalıştırılamaz. Model sırası gerçek ölçüm olmadan değiştirilmedi. İlk yanıt süresi ve tur başına model çağrısı artık gerçek kullanımda ölçülüyor. |
| 39 | P1 | Ses | Hey Hafize için eğitilmiş model yok | Açık, veri ve cihaz gerekiyor | Eğitim hattı ve uygulama içi doğrulayıcı hazır (#1584). Lisanslı hazır Türkçe model yok; izinli en az 20 konuşmacı ve 5 saat olumsuz ses toplanmadı; fiziksel cihaz denemesi yapılmadı. |
| 40 | P2 | Ajanlar | `scripts/test-nested-delegation.mjs` simülasyonu başarısız (DELEGATED_AGENT_FAILED) | Çözüldü (merge), canlı doğrulama bekliyor | #1593 `5b3e37d`, zorunlu offline nested regresyon ve dört kalite kontrolü başarılı, ana dal 2499/2499; eski #1590 çakışmadan sonra aynı kodla taşındı. Gerçek model kalitesi ayrı açık. |

| 41 | P1 | CI | Windows Chromium CDP bağlantısı aralıklı zaman aşımı | Açık | 49840338214/153571921197 BROWSER_CONNECT_TIMEOUT; sonraki #1593 Windows kontrolü başarılı. Daha derin neden doğrulanmadı, sandbox kapatılmadı. |
| 42 | P1 | CI | Restart test mock JSON yazarken parent okuyor | Çözüldü (merge, test fixture) | #1594 atomik aynı dizin rename; gerçek yedek davranışı değiştirilmedi; dört zorunlu kontrol başarılı, 9aa4dc0. |

## Ortak canlı tarayıcı (17 Aralık, #1619 sonrası)

- #1621 (`e43914a`, canlı) ile sohbette “canlı sekmede …” diye başlayan görevlerde adımları Hafize’nin modeli seçiyor: panel sayfayı okuyor, sahibe özel `POST /api/browser-agent/step` ucu tek bir `browser_step` araç çağrısı döndürüyor, çağrı sunucuda ve panelde iki kez denetleniyor. Döngü sahibin cihazındaki panelde çalışıyor; sunucu tarayıcıya doğrudan bağlanmıyor. CI'da model yerine betikli politika kullanıldı; üretimde gerçek modelin (Groq, yedekte NVIDIA) bu ucu doğru kullandığı sahip oturumuyla henüz denenmedi. Komut kalıbı yalnız “canlı sekmede” ile başlayan istekleri yakalıyor; serbest dilde tarama niyeti algılama yok.
- Ortak sekme yalnız `--handoff-test` ile başlatılan yerel yardımcıda ve yalnız `hafize-test:sehir-arama` sayfasında açılıyor. Genel web, giriş ekranları ve sekmeler bu sürümde yok; korumalı alan doğrulanmadan genel web açılmayacak.
- Bulut işçisi (hafize-browser-worker, ayrı Render servisi) bu değişikliği almadı; canlı sürümü protokol 2'de. Ana uygulamanın sürüm iş akışı işçiyi güncellemiyor ve bu oturumun Render erişimi yok; işçi güncellemesi sahibin Render panelinden yapılmalı.
- Fiziksel Windows bilgisayarda, PWA'da ve Android'de deneme yapılmadı; kanıt GitHub Actions'taki gerçek Chromium (Linux ve Windows).

## Devirde bulunan ek sorunlar

- `main` 14 Aralık 08:02 UTC'den (#1408) PR #1409'a kadar kırmızıydı; bu yüzden #1392–#1408 canlıya çıkamadı.
- `15eba12` (canlı) için de kalite koşusu başarısızdı; sürüm işi "zaten canlı" diye atladı.
- Açık PR #1390 (Upstash yoklama azaltma, 10 Ara) büyük ölçüde #1396 ile aşılmış görünüyor; kapatılmadan önce farkı kontrol edilmeli.

## Canlı sekme model döngüsü (17 Aralık, #1621 sonrası)

- Modelin adresle sayfa açma (navigate) eylemi yok; ortak sekme hâlâ yalnız çevrimdışı test sayfasında. Genel web için korumalı alan ve SSRF/DNS yeniden bağlama denetimi gerekiyor.
- Model adım başına en çok 8 adım, dakikada 24 istek ve aynı anda 1 istekle sınırlı. Modelin cevap süresi panel günlüğünde ölçülüyor ama üretimde ölçüm toplanmadı.
- Dosya indirme/yükleme, oturum açma devri, sesle komut ve bilgisayar kullanımı (yerel yardımcıda işletim sistemi denetimi) bu sürümde yok; çoklu sekme #1625 ile geldi.

## 17 Aralık 2026 · Canlı sekme açık konuları

- Açılır pencereler #1627 ile korumalı sekmeye dönüşüyor veya kapatılıyor. Kalan: pencere adresini 1,5 sn içinde bildirmeyen bir açılır pencere adressiz kapatılıyor ve açılmıyor; `window.open` ile boş pencereye sonradan yazan sayfalar desteklenmiyor.
- Gerçek model ile gerçek tarayıcı uçtan uca deneme henüz yapılmadı; sahibin oturumu gerekiyor.
- Windows CI koşucusunda yerel Chromium bazen geç açılıyordu (`BROWSER_CONNECT_TIMEOUT`, `BROWSER_START_TIMEOUT`); #1625 bekleme süresini 20 sn yaptı, #1633 zaman aşımında tarayıcıyı kapatıp bir kez yeniden açıyor. Gözlem sürüyor.
- Fiyat ve müsaitlik: #1628 ile yanıt kaynak ve saat taşıyor, okunan sayfalarda olmayan tutar “doğrulanmadı” diye işaretleniyor. Sınır: karşılaştırma okunan metnin ilk 1500 karakteriyle ve #1632'den beri sayfanın tablo ve yapılandırılmış teklif alanlarıyla yapılıyor; sayfanın aşağısındaki bir fiyat, kaydırılıp okunmadıysa doğrulanmamış görünür (yanlış “doğrulandı” değil, fazla temkin). Stok ifadesi anlam olarak doğrulanmıyor, yalnız saatle veriliyor.
- Tam ekran Android web görünümünde henüz cihazda denenmedi.

## 17 Aralık 2026 · Üçüncü tur sonrası açık konular

- Bulut tarayıcı işçisi hâlâ eski sürümde olabilir: #1627 açılır pencere sertleştirmesi ve #1635 commit bildirimi işçi yeniden dağıtılınca gelir. Yönetimdeki “Bulut tarayıcı işçisini denetle” düğmesi eski işçide “Sürüm bildirmiyor (eski dağıtım)” gösterir.
- Gerçek model ile gerçek tarayıcı uçtan uca koşu yapılmadı; bütün tarayıcı testleri betikli politika ile.
- Ses komutları cihazda denenmedi. #1638 ile kısa kaydırma ve sekme komutları modelsiz çalışıyor; ses tanımanın Türkçe noktalama ve “Hafize,” ön ekiyle davranışı cihazda gözlenmeli.
- Görev bildirimleri arka plan sekmesinde dakikada bir sorulmaya devam ediyor (arka plan bildirimi için); açık bir sekme Render'ı yine uyanık tutabilir. Anlık bildirim açıkken bu sorgunun seyreltilmesi ayrı değerlendirilecek.
- Tablo okuyucu en çok 2 tablo, 8 satır, 6 hücre alıyor; daha büyük tablolar kısaltılıyor. Yapılandırılmış teklif yalnız sayfanın JSON-LD verisinden; sayfa yanlış veri yayımlarsa model görünür metinle karşılaştırmak zorunda.

## Güncel durum — 25 Aralık 2026 denetimi

Aşağıdaki açık maddeler 25 Aralık denetiminde yeniden doğrulanamamış veya gerçek kullanım kanıtına sahip değildir. Önceki tarihli kayıtlar geçerliliklerini bu listeye göre yeniden yorumlamalıdır.

1. **Upstash ve sahip oturumu:** devre kesici ve auth-readiness korumaları kodda var; gerçek Upstash 429, kota dolması, 5xx ve ağ kesintisinde sahibin oturum kurtarması bu denetimde canlı olarak denenmedi. Upstash secret veya değerleri okunmadı.
2. **Şifreli yedek/geri yükleme:** Render Free `/tmp` geçicidir. Güvenlik denetimindeki önceki kayıt GitHub backup hedefinin yapılandırılmadığını söylüyordu. 25 Aralık'ta hedef read-back ve gerçek boş-disk restore kanıtı elde edilmedi. "Etkin ve kurtarılabilir" durumunu varsayma.
3. **Browser worker uyumluluğu:** doğrulayıcı Git SHA yerine kaynak fingerprint eşleştirecek şekilde #1731 ile düzeltildi. Worker ayrı commit'te (son bilinen `165d83d...`). Üretimde `/api/browser/versions` ve worker `/health` yanıtlarını doğrudan karşılaştırma bu denetimde tamamlanmadı; release iş akışının kaydettiği health kontrolü yalnız backend `/api/health/live` idi.
4. **Genel amaçlı çok sekmeli web:** mevcut sandbox iframe/yerel yardımcı/kısıtlı bulut worker yaklaşımı genel amaçlı, her siteye güvenli interaktif browser anlamına gelmiyor. #1489 açık; genel web için ayrı sandbox, egress allowlist, session/credential izolasyonu gerekiyor.
5. **Gerçek kullanıcı akışları:** giriş, oturum yenileme, geçmiş sohbet, dosya, hafıza, görev, yönetim, Gmail/GitHub connector ve Model Lab gerçek sahip oturumunda bu denetimde uçtan uca kabul edilmedi.
6. **Ses ve cihaz:** iPhone hoparlör/mikrofon lifecycle, kesme davranışı, Android Hey Hafize, wake-word, pil ve imzalı üretim APK fiziksel cihazda doğrulanmadı.
7. **Gece bakımı:** 04:00 İstanbul zamanlayıcı kodu ve sentetik testleri var; Render üretiminde 25 Aralık gerçek çalıştırma kaydı elde edilmedi. Free servis uyurken çalışma ilk tetikleyen sonraki uyanmaya kalabilir.
8. **Türkçe yönlendirme kalitesi:** belgelerdeki %85 ve %91,7 ayrı test kümelerine aittir. Yeni sabit holdout ile %95 başarı kanıtı yok.
9. **Performans:** 24 saat Render örneklemi en çok yaklaşık 180 MiB bellek gösterdi; 512 MB limiti altında. Request count ve latency metriği boş olduğundan p95, cold-start ve eşzamanlı yük sonucu çıkarılamaz.
10. **Görsel üretim ilerlemesi:** #1114 açık. İlerleme yalnız gerçek image-generation event/trace/request ID ile gösterilmeli; sahte yüzde veya zamanlayıcı kullanılmamalı.

Filtrelenmiş son 24 saat Render ERROR/FATAL kayıtları boştu; bu durum uygulama hatası veya işlev başarısı bulunmadığını kanıtlamaz.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — sesli sohbet kalan sınırlar (#1743)
1. NIM streaming ASR: Hafize'nin NIM adapter'ı WAV yüklemeli batch transkripsiyondur. NVIDIA streaming model/protokolü belgelenmiş olsa da sürekli ücretsiz ve production-use yetkili hosted endpoint doğrulanmadı; canlıya streaming eklenmedi.
2. Gerçek akustik AEC: Mikrofon constraint'leri ve uygulanan track settings okunabiliyor; gerçek hoparlör-mikrofon loopback ölçülmedi. Bu nedenle acoustic AEC tamamlandı denemez.
3. Mobil full-duplex: Android Chrome ve iPhone Safari mevcut güvenli half-duplex fallback'te. Fiziksel cihazda mikrofon/TTS eşzamanlılığı kanıtlanmadan açılmamalı.
4. VAD sınırı: Yeni NIM endpoint enerji/RMS tabanlıdır, neural VAD değildir. Uzun sessizlikler sınırlı hangover sonrasında utterance'ı bitirebilir; gürültülü ortamda fiziksel ölçüm gerekir.
5. Fiziksel kabul: Android/iPhone, kulaklık, hoparlör, ekran kilidi, arka plan ve loopback testleri bu CI çalışmasında yapılmadı.

#1743 CI başarıları sentetik fixture ve yazılım regresyonunu doğrular; gerçek cihaz, gerçek akustik veya üretim streaming erişimini doğrulamaz.
 
## 28 Aralık 2026 — #1747 sonrası durum
- Önceki Web Speech oturumundaki final metnin, aynı oturum sonundaki trailing interim nedeniyle kaybolması giderildi. resultIndex accumulator ve bounded cross-session continuation tamponu main'de ve Render'da live.
- Gerçek akustik ASR doğruluğu değiştiği iddia edilmez; gerçek kayıtla WER/CER ve ASR p50/p95 henüz ölçülmedi.
- Android Chrome ve iPhone Safari fiziksel test edilmedi; mobile half-duplex güvenli fallback korunur. Full-duplex NOT RUN.
- Acoustic AEC: gerçek speaker-mic loopback / DSP AEC uygulanmadı; browser constraints + track settings diagnostics tek başına AEC kanıtı değildir.
- Neural VAD: Silero/ONNX araştırma adayı; production bundle'a alınmadı. Mevcut endpoint enerjisel/RMS tabanlıdır.
- Streaming ASR: NIM batch yolu korunur. Streaming model/container free-host + production rights şartlarını karşılamadığından entegrasyon yok.
- Upstash backup quota pressure tek komut tahminiyle sınırlı retry uyguladı; backup 49 belleği doğrulayıp geri yükledi. Ücretli tier kullanılmadı.
