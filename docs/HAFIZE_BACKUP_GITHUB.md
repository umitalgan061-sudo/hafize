# Şifreli hafıza yedeği: gizli GitHub deposu

Durum: kodlandı ve otomatik testlerden geçti. Ümit 15 Aralık 2026'da depoyu, anahtarı ve Render değişkenlerini kurdu. İlk yükleme, sunucuda yedeklenecek kayıt (not, kural, görev sonucu) oluştuğunda yapılır; boş disk hiçbir zaman yüklenmez.

## Neden bu yol

Render ücretsiz planda `/tmp` altındaki SQLite dosyası uyku sırasında silinir. Şimdiye kadar tek kopya Upstash'teydi ve Upstash ücretsiz kotası 1 Ocak 2027'ye kadar dolu olduğu için yedek yüklenemiyordu.

Değerlendirilen ücretsiz seçenekler:

| Seçenek | Sonuç |
|---|---|
| Upstash (mevcut) | Kota dolu; ikinci kopya olarak kalıyor. Kota dönünce eski kayıtları karşılaştırılır ve bekletilir, etkin hafızaya kendiliğinden eklenmez. |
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
- Klasik anahtar (`ghp_`) ya da hesap genelinde `repo`/`admin` kapsamı taşıyan anahtar reddedilir. Kabul edilen biçim: yalnızca bu depoda "Contents: Read and write" izni olan ince ayarlı (fine-grained) anahtar. Not: GitHub'ın depo yanıtındaki yetki alanı anahtarın değil hesabın rolünü gösterir (depo sahibi için her zaman "yönetici"); bu yüzden anahtarın genişliği o alandan değil, anahtar türünden ve kapsam başlığından anlaşılır. İlk kurulumda (15 Aralık) eski kontrol sahibin ince ayarlı anahtarını yanlışlıkla reddediyordu; #1503 ile düzeltildi.
- API anahtarları, parolalar ve oturum bilgileri yedeğe girmez: sunucunun kendi gizli ortam değerleri ve bilinen anahtar biçimleri (GitHub, NVIDIA, OpenAI, AWS, Slack, Google, JWT, özel anahtar) şifrelemeden önce `[gizli değer yedeğe alınmadı]` ile değiştirilir. Hafıza zaten anahtar biçimindeki metni kaydetmeyi reddediyor; bu ikinci bir koruma.
- Her yükleme yedek dalını **tek, üst kaydı olmayan bir commit** ile değiştirir. Silinen kopyalar dal geçmişinde kalmaz. Her kopyayı tamamen silmek için depoyu silmek yeterlidir (GitHub erişilemeyen nesneleri kendi temizliğine kadar bir süre tutabilir).
- Görseller bu yedeğe girmez; onların kendi kalıcı deposu var.

## Upstash ile birleştirme

GitHub birincil kopyadır. Upstash erişilebilir olduğunda ikinci kopya olarak yazılır. Upstash'teki en yeni kopya henüz karşılaştırılmadıysa Upstash'e **hiç yazılmaz**, böylece orada kalan eski kayıtlar okunmadan silinmez.

1 Ocak'ta kota dönünce sunucu Upstash kopyasını kendiliğinden okur ve **üç yönlü karşılaştırır** (etkin veritabanı, GitHub kopyası ve onun silme işaretleri, Upstash kopyası). Eski kayıtlar etkin hafızaya kendiliğinden **eklenmez**. Notlar, kurallar (zamanlanmış görevler dahil) ve görev sonuçları için her kayıt kimliğine, oluşturulma ve güncellenme zamanına ve silme işaretlerine bakılır:

| Durum | Ne olur |
|---|---|
| Silindiği biliniyor (silme işareti var) | Hiçbir zaman geri yüklenmez, bekletilmez de. |
| Etkin kayıt aynı ya da daha yeni | Etkin kayıt kalır; eski kopya yok sayılır. |
| Aynı sahibin aynı metinli notu ya da aynı adlı kuralı var | Tekrar sayılır, eklenmez. |
| Eksik, değişikliği silme işaretlerinin başladığı tarihten sonra | Bekletilir: "güvenle kurtarılabilir". |
| Eksik, daha eski (silinip silinmediği doğrulanamaz) | Bekletilir: "doğrulanamadı". Kendiliğinden geri yüklenmez. |
| Eski kopyadaki sürüm etkin olandan daha yeni | Bekletilir: "daha yeni". Etkin kayıt değişmez. |

Bekletilen kayıtlar sahibinin anahtarıyla şifreli ayrı bir alanda durur, Hafize onları okumaz ve kullanmaz. Her kayıt yalnız kendi sahibine görünür (paylaşılan notlar sahip oturumuna). Sahip yönetim merkezinin Yedekleme bölümünden her birini tek tek **Geri al** ya da **Bırak** diyebilir; geri alma öncesinde silme işaretleri yeniden kontrol edilir, bırakılan kayıt silinmiş sayılır. Eski kopyadaki silme işaretleri yalnız burada etkin bir kayıt yoksa alınır; etkin bir kayıt eski bir işaret yüzünden silinmez.

Bekletilen kayıtlar ve son karşılaştırma raporları şifreli GitHub kopyasının içinde de taşınır, böylece Render diski silinse bile kaybolmaz ve yeniden yine bekletilmiş olarak gelir. Karşılaştırma aynı kopyada tekrar çalışırsa hiçbir şey çoğalmaz ya da kaybolmaz. Bekletme alanı en fazla 5.000 kayıt tutar; dolarsa yeni kayıtlar için eskileri silinmez, Upstash "Bekliyor" kalır ve ona yazılmaz. Yönetim merkezi tür başına sayıları (karşılaştırılan, zaten var, tekrar, silinmiş, bekletilen) gösterir; metin göstermez.

## Yönetim merkezinde görünenler

- Şifreli hafıza yedeği: son okuma ve şifre çözme kanıtı.
- Son yedek yüklemesi: bu açılıştan beri yükleme; Başarılı ya da sorunun adı.
- Son başarılı yedek: depodaki en yeni kopyanın zamanı (yeniden başlatmadan sonra da doğru).
- Son yedek kontrolü: Yüklendi, Değişiklik yok, Yedeklenecek kayıt yok, Az önce yüklendi ya da Başarısız.
- Sonraki yedek kontrolü: GitHub için 10 dakikada bir; yalnızca değişiklik varsa yüklenir. Render uykudayken kontrol yapılmaz, sunucu uyanınca 5 saniye içinde yapılır.
- GitHub yedeği / Upstash yedeği: Çalışıyor, Sorun ya da Bekliyor (nedeniyle birlikte).
- Yedekten çıkarılan gizli değer: varsa sayısı.

Herkese açık `/api/health/live` yanıtında yalnızca tek kelimelik `backup` durumu bulunur (`off`, `pending`, `ok`, `empty`, `error`). Hata kodu, zaman, sayı veya depo adı yoktur. Render yayın iş akışı bu kelimeyi özetine yazar.

"Şimdi yedekle" düğmesi zamanlayıcıyla aynı yolu izler: önce depodaki en yeni kopya birleştirilir, sonra yalnızca değişen gerçek veri yüklenir. Böylece yeniden başlatmadan hemen sonra basılsa bile boş bir kopya en yeni kopya olamaz.

## Saklama ve silme politikası

- **Ne yedeklenir:** sahibin notları (özel ve paylaşılan), kurallar, görev sonuçları, en fazla 200 görev geçmişi, kullanıcı becerileri ve günlük gelişim kaydı. Görseller, oturumlar, parolalar ve API anahtarları yedeklenmez. Üye hesapları sunucuda not tutmaz (üye sohbeti yalnız cihazdaki hafızayı kullanır), bu yüzden yedekte üye notu yoktur.
- **Kaç kopya:** GitHub'da en fazla 7, Upstash'te en fazla 2 kopya. Yeni kopya gelince en eskisi silinir.
- **Dal geçmişi:** her yükleme dalı tek ve üst kaydı olmayan bir commit ile değiştirir; silinen kopya dal geçmişinde kalmaz. GitHub erişilemeyen nesneleri kendi temizliğine kadar bir süre tutabilir.
- **Bir not silinince:** sunucu bir silme işareti tutar (yalnız not kimliği ve silme zamanı, metin yok). Sonraki yükleme (sunucu uyanıksa en geç yaklaşık 10 dakika; son not silinse bile) notu içermez ve işareti taşır. Daha eski kopyalarda not, 7 yeni yükleme onları itene kadar şifreli olarak kalır, ama geri yükleme bu işareti görüp notu **geri getirmez**: Render yeniden başlatması, eski bir kopyanın elle geri yüklenmesi ve 1 Ocak'ta Upstash kopyasının karşılaştırılması dahil. Not yeniden kaydedilirse (geri alma) işaret kalkar. Süresi dolan notlar ve sahibin tüm notlarını silmesi de işaret bırakır. İşaretler 400 gün sonra silinir.
- **Kurallar ve görev sonuçları:** silinince notlar gibi işaret bırakır; eski bir kopya onları geri getirmez.
- **Bilinen sınırlar:** (1) İşaretler, not silmelerini 15 Aralık 2026 gecesinden, kural ve görev sonucu silmelerini 16 Aralık 2026'dan beri tutar. Daha önceki kayıtlar bu yüzden "doğrulanamadı" olarak bekletilir ve yalnız sahibi geri alırsa etkin olur. (2) Disk, silmeden sonraki yükleme gerçekleşmeden kaybolursa (kapanıştaki son yedek de başarısız olursa) işaret de kaybolur.
- **Tamamen silmek için:** `hafize-backups` dalını ya da `hafize-yedek` deposunu silmek bütün kopyaları kaldırır. Upstash kopyaları için `HAFIZE_BACKUP_UPSTASH=off` ve Upstash'teki yedek anahtarının silinmesi gerekir. Bu işlemler geri alınamaz; Hafize bunları kendiliğinden yapmaz.
- **Anahtar:** kopyalar `HAFIZE_MASTER_KEY` değerinden türetilen anahtarla şifrelenir. Bu değer değişirse eski kopyalar açılamaz; bu yüzden değiştirilmemelidir.

## Kurtarma davranışı (test edildi)

| Durum | Ne olur |
|---|---|
| Render yeniden başlar, disk boş | Açılıştan 5 sn sonra GitHub'daki en yeni kopya kayıt kayıt birleştirilir; bu bitmeden hiçbir şey yüklenmez ve zamanlanmış kurallar birleştirmeyi bekler. |
| Render kapanıyor (dağıtım ya da boşta uyku) | Kapanmadan hemen önce son değişiklikler en çok 8 sn içinde yüklenir; açılış birleştirmesi bitmemişse ya da disk boşsa hiçbir şey yüklenmez. Böylece son 10 dakikada kaydedilen not kaybolmaz. |
| Upstash erişilemez | GitHub tek başına çalışır; Upstash "Bekliyor" görünür ve eski kayıtları karşılaştırılmadan ona yazılmaz. |
| GitHub erişilemez | Yükleme yapılmaz, yerel veri korunur, yönetim merkezinde "GitHub erişilemedi" görünür; GitHub dönünce kendiliğinden devam eder. |
| Anahtar süresi doldu (401) / yazma izni yok (403) | "GitHub anahtarı reddedildi veya yazma izni yok"; yükleme durur. Yeni anahtar Render'a girilince düzelir. |
| İstek sınırı (429 veya 403 ve kalan 0) | "GitHub istek sınırı"; sonraki kontrolde yeniden denenir. |
| Kopya bozuk ya da yanlış anahtar | Şifre çözme reddedilir ("Şifre çözülemedi" / "Kopya bozuk"); yerel veri değişmez ve otomatik döngü bozuk kopyanın üzerine yazmaz. |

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

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.
