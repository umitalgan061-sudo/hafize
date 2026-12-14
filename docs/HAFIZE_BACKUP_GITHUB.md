# Şifreli hafıza yedeği: gizli GitHub deposu

Durum: kodlandı ve otomatik testlerden geçti. Canlıda çalışması için aşağıdaki kurulumu Ümit'in yapması gerekiyor.

## Neden bu yol

Render ücretsiz planda `/tmp` altındaki SQLite dosyası uyku sırasında silinir. Şimdiye kadar tek kopya Upstash'teydi ve Upstash ücretsiz kotası 1 Ocak 2027'ye kadar dolu olduğu için yedek yüklenemiyordu.

Değerlendirilen ücretsiz seçenekler:

| Seçenek | Sonuç |
|---|---|
| Upstash (mevcut) | Kota dolu; ikinci kopya olarak kalıyor, kota dönünce kendiliğinden birleşiyor. |
| Render kalıcı disk | Ücretsiz planda yok (ücretli). Kullanılmadı. |
| Firebase Storage | Yeni projelerde Blaze (ücretli) plan gerektiriyor. Kullanılmadı. |
| Firestore (Spark) | Ücretsiz ama 1 MiB belge sınırı, parçalama ve yeni bir hizmet hesabı anahtarı gerekiyor; faturalı plana geçilmişse ücret riski var. Yedek seçenek olarak not edildi. |
| WebDAV / klasör | Kod zaten destekliyor; Render'da kalıcı klasör yok, ücretsiz WebDAV hesabı gerekiyor. |
| **Gizli GitHub deposu** | Ücretsiz, ek hesap gerekmiyor, sürüm geçmişi yönetilebiliyor. **Seçildi.** |

GitHub kullanım şartları açısından: depo yalnızca uygulamanın kendi küçük, şifreli yedeklerini tutar (en fazla 7 dosya, her biri en fazla 20 MB). Dosya barındırma servisi ya da aktif veritabanı olarak kullanılmaz; normal isteklerde hiç okunmaz, yalnızca açılışta bir kez birleştirme ve yükleme sonrası doğrulama için okunur.

## Güvenlik kuralları (kodda zorunlu)

- Yükleme öncesi her kopya AES-256-GCM ile şifrelenir (anahtar scrypt ile türetilir, bütünlük etiketi doğrulanır).
- Depo **gizli olmalı**. Depo herkese açık yapılırsa en geç 6 saat içinde yükleme durur ve yönetim merkezinde "Yedek deposu gizli değil" görünür.
- Depo kaynak kod deposu (`umitalgan061-sudo/hafize`) olamaz.
- Anahtar Hafize'nin kod ajanının `GITHUB_TOKEN` anahtarıyla aynı olamaz.
- Anahtar depoda **yönetici** yetkisine sahipse yükleme reddedilir. Kabul edilen biçim: yalnızca bu depoda "Contents: Read and write" izni olan ince ayarlı (fine-grained) anahtar.
- API anahtarları, parolalar ve oturum bilgileri yedeğe girmez: sunucunun kendi gizli ortam değerleri ve bilinen anahtar biçimleri (GitHub, NVIDIA, OpenAI, AWS, Slack, Google, JWT, özel anahtar) şifrelemeden önce `[gizli değer yedeğe alınmadı]` ile değiştirilir. Hafıza zaten anahtar biçimindeki metni kaydetmeyi reddediyor; bu ikinci bir koruma.
- Her yükleme yedek dalını **tek, üst kaydı olmayan bir commit** ile değiştirir. Silinen kopyalar dal geçmişinde kalmaz. Her kopyayı tamamen silmek için depoyu silmek yeterlidir (GitHub erişilemeyen nesneleri kendi temizliğine kadar bir süre tutabilir).
- Görseller bu yedeğe girmez; onların kendi kalıcı deposu var.

## Upstash ile birleştirme

GitHub birincil kopyadır. Upstash erişilebilir olduğunda ikinci kopya olarak yazılır. Upstash'teki en yeni kopya henüz yerel veritabanıyla birleştirilmediyse Upstash'e **hiç yazılmaz**, böylece orada kalan eski kayıtlar okunmadan silinmez. 1 Ocak'ta kota dönünce sunucu Upstash kopyasını kendiliğinden okur, kayıt kayıt birleştirir (daha yeni olan kalır) ve ardından iki kopyayı birlikte günceller.

## Yönetim merkezinde görünenler

- Şifreli hafıza yedeği: son okuma ve şifre çözme kanıtı.
- Son yedek yüklemesi: Başarılı ya da sorunun adı.
- GitHub yedeği / Upstash yedeği: Çalışıyor, Sorun ya da Bekliyor (nedeniyle birlikte).
- Yedekten çıkarılan gizli değer: varsa sayısı.

## Ümit'in yapacağı kurulum

1. **Depoyu oluştur.** GitHub'da "New repository": ad örneğin `hafize-yedek`, **Private** seçili, "Add a README file" işaretli (boş depoya yedek yazılamaz). Başka ayar gerekmez.
2. **Anahtarı oluştur.** GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
   - Repository access: **Only select repositories** → yalnızca `hafize-yedek`.
   - Repository permissions: **Contents: Read and write**. Diğer izinleri değiştirme (Metadata: Read-only kendiliğinden gelir).
   - Süre: en fazla 1 yıl; bitmeden yenilemek için takvime not al.
3. **Render ortam değişkenlerini ekle** (hafize-free → Environment):
   - `HAFIZE_BACKUP_GITHUB_REPO` = `umitalgan061-sudo/hafize-yedek`
   - `HAFIZE_BACKUP_GITHUB_TOKEN` = 2. adımdaki anahtar
   - `HAFIZE_BACKUP_PASSPHRASE` için: **şu an ayarlı değilse ekleme.** Kopyalar o zaman `HAFIZE_MASTER_KEY` değerinden türetilen anahtarla şifrelenir ve eski Upstash kopyaları okunabilir kalır. Yeni bir parola eklersen eski Upstash kopyaları açılamaz.
   - `HAFIZE_MASTER_KEY` değerinin bir kopyasını güvenli bir yerde (parola yöneticisi) tut; kaybolursa hem hafıza hem yedekler okunamaz.
4. Kaydet; Render yeniden başlatır. 10 dakika içinde yönetim merkezinde "GitHub yedeği: Çalışıyor" görünmeli, depoda `hafize-backups` dalında bir `.hzb` dosyası oluşmalı.

Bu adımlar ücret oluşturmaz.

## Geri alma

`HAFIZE_BACKUP_GITHUB_REPO` değişkenini silmek eski davranışa (yalnız Upstash) döner. Depo ve anahtar GitHub'dan silinebilir.
