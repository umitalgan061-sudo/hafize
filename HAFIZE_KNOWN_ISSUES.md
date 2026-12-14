# Hafize bilinen sorunlar

35 bulgu, 14 Aralık 2026 denetim raporundan (main `f454acb` üzerinde statik inceleme). Durumlar: Açık, Kısmen, PR'da, Çözüldü (merge), Canlıda doğrulandı.

| No | Öncelik | Alan | Sorun (kısa) | Durum | Kanıt |
|---|---|---|---|---|---|
| 1 | P0 | Upstash | Her korumalı API isteğinde denetim EVAL'i, devre kesiciyi atlıyor | Çözüldü (canlı doğrulama bekliyor) | #1410 `1042067` |
| 2 | P0 | Upstash | Avatar 45 sn, cihaz paneli 30 sn, görev bildirimi 60 sn yoklama, gizli sekmede de | Kısmen | Doğrulama: avatar ve cihaz paneli gizli sekmede zaten duruyor; görev bildirimi gizli sekmede masaüstü bildirimi için bilerek sürüyor ve izleme deposu 30 sn önbellekli. Avatar ayarı her yoklamada Upstash GET yapıyordu: 5 dk sunucu önbelleği eklendi (sekme başına günde ~1.900 komut yerine ~290). Cihaz paneli uç noktası incelenecek. |
| 3 | P0 | Yönetim merkezi | Kesintide /admin.html sessizce ana sayfaya gidiyor | Çözüldü | #1409, `db41b19` |
| 4 | P0 | Oturum | Uyku sonrası sahip oturumu yalnız Upstash'ten kurtarılıyor; Upstash hatasında tüm /api 503 | Kısmen (karar) | Upstash'siz imzalı oturum yedeği çıkış (logout) iptalini zayıflatır; kural gereği yapılmadı. Kesintide Google ile yeniden giriş yerel sahip oturumu açıyor. Asıl çözüm: kota tüketimini düşürmek (#1410) ve kalıcı yerel anlık görüntü (bulgu 6). |
| 5 | P0 | Listeler | 5 sn oturum zaman aşımı, tek deneme | Çözüldü (#1416 `a334fa5`; oturum: 20 sn + geri çekilme #1409; model/ajan listesi 5/15/30/60 sn otomatik yeniden deneme ve sekme görünür olunca deneme) | #1409 |
| 6 | P0 | Kalıcı hafıza | Hafıza, kural, görev sonuçları /tmp SQLite'ta | Çözüldü (#1417 `ebdfb29`, Upstash kotası 1 Ocak'ta açılınca etkin) | Mevcut yedek servisine şifreli Upstash hedefi eklendi: açılışta önce en yeni kopya birleştirilir (veri ezilmez), sonra 5 dakikada bir yalnız değişiklik olursa yüklenir. Hafıza, kurallar ve görev sonuçları dahil; görseller kendi kalıcı deposunda olduğu için hariç. Sınır 700 KB, en fazla 2 kopya, boş anlık görüntü yüklenmez. Upstash kotası 1 Ocak'a kadar dolu olduğundan fiilen o tarihte devreye girer; kota yokken veri kaydedilmiş gösterilmez. 1 Ocak sonrası kanıt: ilk yükleme (sonra günde bir) Upstash'ten geri okunur, şifresi çözülür ve gönderilenle karşılaştırılır; sonuç yönetim merkezinde "Şifreli hafıza yedeği" satırında ve hafize.backup.verify günlüğünde (yalnız sayılar). Sahip POST /api/backup/verify ile elle de denetleyebilir; hiçbir şey değiştirmez (#1430 `511816a`). |
| 7 | P0 | Görev kurtarma | Zamanlama deposu kotadayken açılışta çökme | Çözüldü (#1412 `e6147d0`, canlı doğrulama bekliyor) | Açılış "bozulmuş" modda tamamlanır, depo en çok dakikada bir yeniden bağlanır, kayıt yapılmadıysa hata döner |
| 8 | P0 | Proaktif | Kaçırılan cron dakikası telafi edilmiyor | Çözüldü (#1419 `705c24f`) | Geç kalan zamanlayıcı son 5 dakikada kaçan dakikayı bulur ve kuralı bir kez çalıştırır; uzun uykudan sonra eski çalıştırmalar tekrarlanmaz, kural oluşturulmadan önceki dakikalar sayılmaz. |
| 9 | P0 | NVIDIA | Ön plan için anahtar başına RPM sınırı yok | Çözüldü (#1421 `7807055`) | Anahtar başına kayan bir dakikalık pencere: varsayılan 36 istek/dk (HAFIZE_NVIDIA_RPM, 5–600). Ön plan en çok 8 sn bekler, daha uzunsa yerel 429 döner ve sağlayıcıya istek gitmez; arka plan işleri dakikalık bütçenin yarısıyla sınırlı. NVIDIA'nın gerçek sınırı ölçülmedi, varsayılan temkinli tutuldu. |
| 10 | P0 | NVIDIA | 429 "sonraki modele geç" sayılıyor, tüm zincir yanıyor | Çözüldü (#1420 `2b0e92f`) | 429 tek modelin kapasitesi olabilir diye bir model daha denenir; ikinci 429 anahtar sınırı sayılır, zincir durur ve diğer modeller soğumaya alınmaz. Hafize'nin kendi arka plan ertelemesi model hatası sayılmaz. |
| 11 | P0 | Performans | Ana sunucu 512 MB içinde Chromium başlatıyor | Çözüldü (#1422 `75eb0f7`, canlı `5ae3516`) | Chromium açılmadan önce konteynerin boş belleği okunur (cgroup); 160 MB'tan azsa (HAFIZE_BROWSER_MIN_FREE_MB) tarayıcı açılmaz, kullanıcı yerel motora yönlendirilir ve API ayakta kalır. Sunucu tarafı Chromium tek işleyici, 128 MB JS yığını, GPU ve arka plan işi kapalı. Canlı bellek ölçümü henüz yapılmadı. |
| 12 | P0 | Tarayıcı | Tarayıcı işçisi bellek koruması gevşek | Çözüldü (#1427 `d840284`) | Ayrı tarayıcı işçisi artık ana sunucudaki korumayı da kullanıyor: boş bellek 160 MB altındaysa yeni Chromium açılmaz (503 BROWSER_MEMORY_PRESSURE), açılan Chromium tek renderer ve 128 MB JS yığınıyla sınırlı; oturum içindeki %93 kesici aynen sürüyor. #1422 ile eklenen bellek modülü işçi imajına kopyalanmıyordu; Dockerfile düzeltildi ve imajdaki her içe aktarmayı denetleyen test (`lib/browser-worker-image.test.ts`) eklendi. |
| 13 | P0 | Otomatik geliştirme | Kural dosyası her turda 3000+ satır şartı koşuyor | Açık (kural dosyası, insan onayı gerekir) | |
| 14 | P1 | Listeler | Model listesi her açılışta canlı NVIDIA çağrısı, önbellek yok | Çözüldü (#1415 `c5109d8`) | 6 saat önbellek, 5 sn zaman aşımı, hata olursa son iyi liste; embed/rerank/retriever/reward modelleri seçiciden çıkarıldı |
| 15 | P1 | Model | Seçilen model ilk denenmiyor | Çözüldü (#1428 `44debf6`) | Kişinin seçtiği model, uzman ajan seçilmemişse ve model NVIDIA canlı kataloğunda sohbet modeli olarak varsa (kullanılamaz listesinde değilse) varsayılan zincirden önce denenir; başarısız olursa zincir aynen sürer. Ağ geçidi ve kıyaslama yolu etkilenmez. |
| 16 | P1 | Dağıtım | Eski Firebase adresi API'yi Firebase'e yönlendiriyor | Açık | |
| 17 | P1 | NVIDIA | Ajan çalıştırması 200 tur / 3 saat; çağrı bütçesi yok | Açık | |
| 18 | P1 | NVIDIA/Upstash | Saatlik uyanmada canlı model yoklamaları | Çözüldü (#1429 `e63774c`) | Render uyandığında OpenRouter, Mistral, Groq ve özel model yoklamaları ile günlük gelişim tıkı artık hemen çalışmıyor; ilk oturum açmış /api isteğinden sonra (en az 60 sn ısınma ile) başlıyor ve 15 dakikalık tık son 30 dakikada etkinlik yoksa atlanıyor. HAFIZE_BACKGROUND_PROBES=always eski davranışı geri getirir. |
| 19 | P1 | Upstash | Beş ayrı yoklayıcı, tek değişiklik akışı yok | Çözüldü (#1426 `15ed1ff`) | Yoklayıcılar artık her istekte Upstash'e gitmiyor: sohbet eşitleme dizini bu sunucudaki yazmalarla güncel tutulan önbellekten (en çok 5 dk) gelir, izleme sonuçları 5 dk önbellekten okunur; kendi yazmaları önbelleği hemen yeniler. Cihaz paneli okuması zamana bağlı olduğu için önbelleğe alınmadı (bulgu 2 kalanı). |
| 20 | P1 | Upstash | Sunucu tıkları vadesi gelmemişken okuyor | Çözüldü (#1423 `5ae3516`, canlı) | Zamanlama deposu son gördüğü anlık görüntüden bir sonraki vade zamanını hatırlar; vade gelmemişse tık Upstash'i okumaz. Bu sunucudaki değişiklikler hemen işlenir, başka yerden yazılanlar en geç 15 dk içinde görülür (tek örnek çalıştığı için yeterli). |
| 21 | P1 | Upstash | Günlük bütçe yok, yalnız 1 saat duraklama | Çözüldü (#1414 `444c3a5`) | Günlük komut sayacı (kaynağa göre), varsayılan 12.000/gün; aşılınca yalnız arka plan tıkları durur; yönetim merkezinde görünür. Sayaç süreç içi: Render yeniden başlarsa sıfırlanır (eksik sayar, fazla saymaz). |
| 22 | P1 | Görev kurtarma | Duraklamada kurtarma uç noktası 503, kapsüle düşmüyor | Çözüldü (#1425 `37df4e4`) | Kalıcı kayıt (Upstash) erişilemezken tarayıcının şifreli kapsülü "doğrulanmamış" işaretiyle döner; sayfa son bilinen kayıtları "kesin sonuç değil" notuyla gösterir, görevi kapatmaz ve kayıt geri gelince otomatik günceller. Geçerli kapsül yoksa 503 sürer. |
| 23 | P1 | Hafıza | Birleştirme 20 dk boşta bekliyor, Render 15 dk'da uyuyor | Çözüldü (#1418 `3b762c8`) | Sohbet 6 dk sessiz kalınca birleştirilir, arka plan geçişi 3 dk'da bir çalışır; en geç 9. dakikada, uykudan önce biter. HAFIZE_CONSOLIDATE_IDLE_MS ile değiştirilebilir. |
| 24 | P1 | Paralel ajanlar | Tek işlikli arka plan işçisi | Açık | |
| 25 | P1 | Test | Birleştirme kapısı zayıf; #1408 kırmızı CI ile merge edildi | Açık (dal koruması GitHub ayarı) | |
| 26 | P1 | Dağıtım | Sürüm cron'u onaysız dağıtıyor | Açık (kullanıcı kararı: şimdilik otomatik yayın isteniyor) | |
| 27 | P1 | Performans | Statik dosyalar tümüyle belleğe okunuyor | Açık | |
| 28 | P2 | Model | Model kimlikleri ~12 dosyada sabit | Açık | |
| 29 | P2 | Yönetim | Yönetici hazırlığı sağlık ucunda görünmüyor | Açık | |
| 30 | P2 | Upstash | Görsel/belge sınırları ücretsiz 256 MB'ın çoğu | Açık | |
| 31 | P2 | Performans | index.html 49 modül, 43 stil | Açık | |
| 32 | P2 | Tarayıcı | Tek alan adı, DOM anlık görüntüsü yok | Açık | |
| 33 | P2 | Kod sağlığı | Tek parça server.ts, kopya modüller | Açık | |
| 34 | P2 | CI | Kalite işi her push'ta iki kez, Windows dahil | Açık | |
| 35 | P2 | Güvenlik | /api/health yapılandırma ayrıntısı gösteriyor | Açık | |

## Devirde bulunan ek sorunlar

- `main` 14 Aralık 08:02 UTC'den (#1408) PR #1409'a kadar kırmızıydı; bu yüzden #1392–#1408 canlıya çıkamadı.
- `15eba12` (canlı) için de kalite koşusu başarısızdı; sürüm işi "zaten canlı" diye atladı.
- Açık PR #1390 (Upstash yoklama azaltma, 10 Ara) büyük ölçüde #1396 ile aşılmış görünüyor; kapatılmadan önce farkı kontrol edilmeli.
