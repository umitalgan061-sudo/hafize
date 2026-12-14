# Hafize'nin kendi zamanlayıcısı

Durum: kaçan kural çalıştırmalarını yakalama kodlandı ve otomatik testlerden geçti. Sunucuyu zamanında uyandırmak için Ümit'in bir kurulum yapması gerekiyor (aşağıda).

## Sorun

- Render ücretsiz planda sunucu 15 dakika istek gelmezse uyur. Uyurken hiçbir zamanlayıcı çalışmaz.
- Hafize'nin kural motoru her dakika çalışır ama yalnızca son 5 dakikayı telafi ediyordu. Sunucu 09:00'da uyuyorsa "her sabah 09:00" kuralı o gün hiç çalışmıyordu ve bu hiçbir yerde görünmüyordu.
- GitHub Actions zamanlamaları burada güvenilir değil: 04:00 bakımı 11–15 saat geç başlıyor, saatlik uyandırma iş akışı ölçüm süresince hiç başlamadı (bilinen sorun 36).

## Hafize içinde yapılan (bu çalışma)

- **Uyanınca telafi:** sunucu her açıldığında ve 5 dakikadan uzun bir duraklamadan sonra her zamanlanmış kural için son 12 saat içindeki en yeni kaçan çalıştırma bir kez çalışır (`HAFIZE_RULE_CATCH_UP_HOURS`, en fazla 24).
- **Tekrar önleme:** kuralın son çalışma zamanı (`lastFiredAt`) kaçan zamandan yeniyse çalışmaz; aynı dakika iki kez çalışmaz; yeniden başlatmadan sonra da çalışmaz.
- **Kilit:** her kural aynı anda yalnızca bir kez çalışır (mevcut kural kilidi).
- **Yedek bekleme:** disk silinmişse yerel kayıt eskidir. Telafi, şifreli yedek yerel veritabanına birleştirilene kadar bekler; böylece yedekte görünen son çalıştırma tekrar edilmez.
- **Kaynak bütçesi:** bir taramada en fazla 3 telafi çalışır, kalanlar sonraki dakikalara yayılır.
- **Görünürlük:** 12 saatten eski kaçırmalar çalıştırılmaz, bir kez `missed_outside_window` olarak kaydedilir. Sunucu günlüğünde `hafize.rule` satırında `catchUp` ve `missedAt` alanları var. Yönetim merkezinde "Zamanlanmış kural telafisi" satırı son uyanmayı, telafi edilen ve kaçırılan sayısını gösterir.
- **Hata kurtarma:** başarısız çalıştırma mevcut kural davranışıyla raporlanır; zamanlanmış görevler (tek seferlik) zaten kendi yeniden deneme ve erteleme kuralına sahip.

## Uyandırma kaynağı: değerlendirme

| Seçenek | Ücret | Güvenilirlik | Not |
|---|---|---|---|
| GitHub Actions zamanlaması | Ücretsiz | Düşük (saatlerce gecikme, atlama) | Ölçüldü; tek başına yetmiyor. Yedek olarak kalıyor. |
| cron-job.org | Ücretsiz | Dakika hassasiyetinde | Ümit'in hesabı gerekiyor. Önerilen. |
| UptimeRobot (ücretsiz) | Ücretsiz | 5 dakikada bir | Sürekli uyanık tutar; Render'ın aylık 750 ücretsiz saatini tek servis neredeyse bitirir. Önerilmiyor. |
| Render Cron Job | Ücretli | — | Kullanılmadı. |

**Render kotası:** sunucuyu sürekli uyanık tutmak ayda ~744 saat eder ve ücretsiz 750 saate dayanır; aynı hesapta başka ücretsiz servis varsa kota aşılır ve servisler durdurulur. Bu yüzden sürekli ping yerine yalnızca gerekli saatlerde uyandırma öneriliyor. Her uyandırma sunucuyu yaklaşık 15 dakika açık tutar.

## Ümit'in yapacağı kurulum (cron-job.org)

1. https://cron-job.org adresinde ücretsiz hesap aç.
2. "Create cronjob":
   - URL: `https://hafize-free.onrender.com/api/health/live`
   - Zamanlama: "Custom" → saat dilimi **Europe/Istanbul**, dakika `55`, saatler `3,7,8,12,17,21` (04:00 bakımından ve kurallarının saatlerinden 5 dakika önce; kendi kurallarına göre değiştir).
   - Bildirim: hata olursa e-posta (isteğe bağlı).
3. Kaydet. Günde 6 uyandırma yaklaşık 45 saat/ay eder, ücretsiz sınırın çok altında.

Kurulumdan sonra telafi zaten çalıştığı için uyandırma birkaç dakika gecikse bile kural kaybolmaz.

## Kalan işler

- Proaktif izlemeler ve gece bakımı için aynı telafi kaydı (gece bakımı zaten "24 saati geçtiyse çalış" mantığında; disk silinince her uyanışta yeniden koşabiliyor, bütçe sınırı eklenmeli).
