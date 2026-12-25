# Hafize gece bakım protokolü

Sahip tarafından 8 Aralık 2026 tarihinde istenen günlük bakım. Türkiye saati 04.00 = 01.00 UTC. GitHub Actions zamanlaması Render'ın uyumasından bağımsızdır; GitHub yoğunluğu geciktirebilir. Ölçülen durum (9-13 Ara): 01.00 UTC planı 11-15 saat geç başladı; bu yüzden bakım raporu planlanan saati değil gerçek başlangıcı esas alır. Her zamanlanmış koşu `scripts/schedule-delay.mjs` ile gecikmesini özetine yazar, 60 dakikayı aşınca uyarı verir. Yönetim merkezi → Gece bakımı gerçek iş akışı verilerini gösterir.

## Denetim ve düzeltme
- Önce HAFIZE_RULES.md, README, güncel main SHA, açık PR'lar, önceki bakım raporları ve aktif görevleri kontrol et. Yalnız Hafize deposu ve mevcut hafize-free Render servisi. Aynı işi yeniden yapma.
- Kaynak envanterinde JavaScript/JSON/Python sözdizimi, ayrı TypeScript tip kontrolü, mevcut kapsamlı regresyonlar, iki Node sürümü, bağımlılık denetimi, üretim derlemesi ve temiz başlangıç testleri yürür. Atlanan dosya türlerini ve başarısız/ölçülmemiş alanları raporla. Envanter tüm davranışların ispatı değildir.
- Her kanıtlanmış hata için kök neden ve regresyon testi belirle. Yorum/format/boş refactor gerçek düzeltme değildir. Hata yoksa commit üretme. Bağımsız model veya test kanıtı yoksa iddia etme.
- Onarım ayrı özellik dalı ve PR üzerinden, tam head SHA için tüm gerekli CI başarılı olduğunda ve yalnız sahibin mevcut yetkisi kapsamında merge edilir. Ana dal CI sonucu ayrıca doğrulanır. Doğrudan main'e yazma; belirsiz write sonucunu salt okunur mutabakatla çöz.
- Kimlik doğrulama, erişim izinleri, anahtarlar, ödeme, workflow ve bakımın kendi izin/kalite kapıları otomatik onarım kapsamı dışındadır. Kullanıcı verilerini silme. Ücretli kaynak açma.
- Yayın yalnız mevcut Render mekanizmasıyla. Aktif görev ya da yayın rezervasyonu varsa ertele. Kesin main SHA için CI yeşil olmalı. Deploy isteğinin kabulü canlı yayın kanıtı değildir.
- Yayın sonrası release.json ve /api/health/live değerini aynı SHA için doğrula; temiz checkout ile yeniden kaynak taraması, tip kontrolü ve regresyon testi yap. Aktif görevleri kesme. Yeni SHA'ya geçilmişse önceki sürümü yeniden doğrulanmış diye raporlama.
- Gerçek durumu bildir: kaynak tarama, bulgu, dosya/PR, CI, merge, deploy ve yayın sonrası kontrol. Bilinmeyen veya engellenen aşamaları ayrı yaz. Bir gece tamamlanmazsa mevcut PR'ı koru.

## Çalıştırma katmanları
Yerleşik GitHub Actions denetimi ve yayın doğrulaması read-only taramalar kullanır. Hafize'nin mevcut sahibi tarafından başlatılan sohbet ajanı izinli geliştirme araçlarını kullanabilir. Genel kaynak kodu onarımı için günlük ChatGPT bakım görevi mevcut GitHub/Render bağlantılarıyla ayrı yürür; bu, Hafize'nin tek başına model çağırıp kodunu değiştirdiğinin kanıtı değildir. Tarayıcı kapalı olabilir. Bu görev kendi yetkisini değiştiremez; hatasız turda yeni yayın zorunlu değildir.

## Hafize sunucusundaki yerleşik bakım

Web süreci İstanbul 04.00 için bir zamanlayıcı kurar. Render uyuduysa açılıştan sonra yalnız son vadesi gelen denetimi yapar. Yerel uzman kayıtlarını, model profillerini, araç yetkilerini ve girdi/çıktı sözleşmelerini denetler. Aynı SQLite işlemi içinde sorgu planlayıcı bakımını (`PRAGMA optimize`) yapar ve sonucu kaydeder. Başarısız uzman sayısı ayrıca gösterilir. Yerel hata işlemi geri alır ve yeniden deneme en geç beş dakika sonra yapılır.

Yönetim merkezinin çalışma ölçümlerinde planlanan zaman, gerçek zaman ve uzman sayıları görünür. Bu kayıt şifreli hafıza yedeğinin günlük kayıt bölümüne de girer. Disk ve yedek birlikte kullanılamıyorsa ucuz yerel denetim yeniden yapılabilir. Bu iş model çağrısı, GitHub yazımı veya Redis yoklaması yapmaz. Model laboratuvarının kotası, kaynak denetimi, PR ve yayın kontrolleri kendi mevcut süreçlerinde sürer.

## Gece sağlık denetimi (15 Aralık 2026)

Yerleşik bakım, uzman sözleşmesi denetimi ve SQLite sorgu planı bakımına ek olarak her gece yalnız okuyan ve sayan bir sağlık denetimi yapar. Hiçbir notu, kuralı, görev sonucunu veya yedeği silmez ya da değiştirmez; bir denetim başarısız olursa bakımın geri kalanı yine çalışır.

| Denetim | Ne sayılır |
|---|---|
| Veritabanı bütünlüğü | SQLite `quick_check` sonucu |
| Hafıza | Etkin not sayısı; aynı sahip ve alanda büyük/küçük harf ve noktalama dışında aynı metne sahip notlar; çözülemeyen (anahtar sorunu olabilecek) notlar; 180 gündür değişmeyen notlar |
| Yedek | Son başarılı şifreli kopyanın kaç saat önce yapıldığı (24 saati geçerse vurgulanır) ve sahibinin kararını bekleyen eski kayıt sayısı |
| Zamanlanmış görev deposu | Bulut deposuna erişilip erişilemediği (Upstash kotası 1 Ocak'a kadar dolu) |
| Görev sonuçları | 30 günden eski okunmamış sonuç sayısı |

Kayıt yalnız sayılar ve durum işaretleri içerir; not metni, kimlik, sahip veya istem içermez. Şifreli yedekte taşınır, geri yüklemede biçimi doğrulanır; beklenmeyen alan içeren kayıt kabul edilmez. Sonuç Yönetim Merkezi'nde "Gece denetimi" satırlarında görünür. Tekrarlanan veya eski notlar hakkında karar sahibindir; bakım bunları otomatik birleştirmez.

## 25 Aralık 2026 — üretim kanıt durumu

- Zamanlama tasarımı 04:00 Europe/Istanbul (01:00 UTC) uygulama içi native scheduler üzerindedir.
- Render Free servisi uykuya girebilir. Bu nedenle kodda 04:00 timer bulunması, uygulama uykudayken tam 04:00'te çalıştığını kanıtlamaz; tasarımdaki telafi davranışı servis tekrar uyandığında due işi değerlendirmektir.
- 25 Aralık denetiminde Render ana servis loglarında `maintenance`, `nightly`, `Gece bakımı` aramaları ile üretim task kaydı doğrulanamadı.
- GitHub Actions testlerinde görülen `hafize.native_nightly` satırları fake-clock/test fixture çıktısıdır; üretim çalıştırması değildir.
- Son 24 saat seçilmiş ERROR/FATAL Render log sorgusu boş döndü; bu, bakımın çalıştığını kanıtlamaz.

**Durum:** KODLANDI / TEST EDİLDİ; gerçek üretim çalışması KANITLANMADI. Sonraki doğrulama gerçek Render logu + aynı schedule/task ID + başarı/sonuç kaydı ile yapılmalıdır. Proaktif öneri kullanıcı onayı olmadan mutation veya yeni görev başlatmamalıdır.
