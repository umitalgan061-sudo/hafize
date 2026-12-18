# Hafize dağıtık kaynak bütçesi

## Doğrulanan altyapı — 18 Aralık 2026

Render API: aynı Frankfurt workspace içinde `hafize-free` ve `hafize-browser-worker` ayrı `free` web servisleridir; her biri 512 MiB (toplam eşzamanlı 1024 MiB, tek adres alanı değildir). Ana uygulama son doğrulanan live `37b505f`, işçi son live `5a441be`. Main'deki daha yeni işçi kodu henüz ayrı dağıtımda doğrulanmadı. Render belgeleri: https://render.com/docs/free ve https://render.com/docs/compute-plans. İki servis ayda 750 ortak ücretsiz instance-saati kullanır; sürekli ikisini çalıştırma veya kota aşımı için yeni hesap/workspace açma yok. 31 günlük ayda toplam bütçe örneği: ana 500 saat + işçi 200 saat = 700 saat, 50 saat pay. Bu örnek bir tahsis garantisi değildir; gerçek kullanım ve faturalama dashboard'dan doğrulanmalı.

## İş bölümü

- Ana uygulama: kimlik, kullanıcı verisi, model/API kota yönetimi, hafıza, sohbet, görev otoritesi. İkinci bir ana sunucu veya ortak SQLite yazarı açılmaz.
- Bulut işçisi: yalnız mevcut izinli tarayıcı hedefi ve doğrulanmış protokol; yeni oturum yalnız talep üzerine. Mevcut HMAC kapsamı, sabit HTTPS hedefi, egress, bellek ve oturum sınırları korunur. İşçi kullanılmıyorsa sürekli sağlık yoklaması yapılmaz. Genel web varsayılan kapalı; yeni owner-only bayrakları bu PR ile etkinleştirilmez.
- Windows local-companion: kullanıcı tarafından eşleştirilen cihaz ve açık yetki kapsamında. Ağ, dosya, kimlik ve izin sınırları aynen korunur.
- Oracle/başka sağlayıcı: ancak mevcut hesap, ücretsiz plan, aktif kaynak ve ARM uyumluluğu doğrulanırsa ayrı güvenlik incelemesi. Henüz ek düğüm yok; sırf kota çoğaltmak için hesap açılmaz.

## Bu PR'ın davranışı

Ana uygulamanın mevcut remote-browser-client ve yeni cloud-shared-browser bileşenleri aynı işlem-içi kabul kapısını kullanır; ikisi birlikte yalnız bir yeni açılışı aynı anda kabul eder. Bellek baskısı veya ulaşılmaz işçi yanıtı sonrası 60 saniye boyunca yeni açılışların gereksiz ağ isteği üretmesini önler; süre bitince ancak yeni kullanıcı isteği ile tekrar dener. Aktif oturum frame/input/close ve yönetici tarafından başlatılan health kontrolü engellenmez. İptal ve oturum doluluğu küresel bekleme başlatmaz. Sayaç işlem içidir, yeniden başlatmada sıfırlanır; gerçek aylık kota sayacı veya ek bellek iddiası değildir. Ağ hatasından sonra işlemler başka sunucuya otomatik tekrar gönderilmez. Yeni token, servis, cron, polling veya ücretli kaynak eklenmez.

## Kabul ve yayın

Birim testleri: iki farklı istemcinin ortak kaynak sınırı, eşzamanlı open, bellek baskısı, erişim kesintisi, iptal, süre sonunda kurtarma, mevcut oturumun kapanabilmesi, yetkisiz erişim. Dört zorunlu CI kontrolü geçmeden merge yok. Ana uygulama yalnız `hafize-render-release.yml` korumalı yayın yolu ile güncellenir; tarayıcı işçisinin ayrı sürümü, protokol ve kaynak parmak izi ayrıca kontrol edilmelidir. İşçi genel web erişimi bu paketin kapsamı dışındadır. Geri dönüş: PR revert ve mevcut korumalı yayın iş akışı. Kullanıcı verisine veya faturalama ayarlarına dokunulmaz.
