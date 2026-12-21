# Hafize — ikinci Upstash Redis veritabanı

Bu yapılandırma, Hafize'nin mevcut Upstash bağlantısını değiştirmeden ikinci bir Redis veritabanını kullanmasını sağlar.

## Render ortam değişkenleri

Yalnızca ana backend servisi `hafize-free` üzerinde aşağıdaki iki yeni değişkeni tanımla:

- `UPSTASH_REDIS_REST_URL_2`: ikinci Upstash veritabanının HTTPS REST endpoint'i
- `UPSTASH_REDIS_REST_TOKEN_2`: aynı veritabanının standart REST token'ı

Değerleri Upstash Console'daki ikinci veritabanının Connect / REST bölümünden al. Bunları GitHub'a, istemci tarafı değişkenlere veya sohbet mesajlarına koyma. Mevcut `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN` değerlerini değiştirme.

## Veri dağılımı

- Birincil Redis (#1): oturumlar, ajan günlükleri, konuşma eşitleme, zamanlanmış işler ve diğer mevcut çekirdek kayıtlar.
- İkincil Redis (#2): yeni görsel ve belge yüklemeleri.
- Görsel/belge okumaları kimlik üzerinden önce ikinci veritabanında, sonra birincil veritabanında aranır. Listeleme iki yapılandırılmış veritabanını da okuyabilmelidir; biri erişilemiyorsa eksik liste döndürmek yerine hata verir. Silme her iki tarafta da denenir.
- Önceden kaydedilmiş görsel ve belgeler taşınmaz veya silinmez. Yeni kayıtlar ikincil veritabanına gider.
- Otomatik yedeklemede GitHub özel depo ana yedek hedefiyse, önce GitHub snapshot'ı birleştirilir; eski Redis'in kotası dolu olsa bile ikinci Redis'in listesi kullanılabilir ve yeni şifreli snapshot'lar ikinci veritabanına yazılır. Eski Redis'teki snapshot'lar silinmez; belirli bir ada doğrudan erişim gerektiğinde eski Redis ayrıca denenir. GitHub ana yedek deposu yapılandırılmamışsa iki Redis geçmişi de okunmadan yedekleme yazımı yapılmaz.
- İkinci veritabanı ayarlanmış fakat endpoint/token geçersiz ya da ikincil Redis yazma isteğini reddediyorsa yeni medya/belge yazımı birincil veritabanına sessizce düşmez.

## Kota koruması

Her Redis veritabanının kendi devre kesicisi (circuit breaker), günlük/aylık komut sayacı ve yerel kullanım defteri vardır. Bir hesabın kota, kimlik doğrulama veya hız sınırı hatası diğer hesabın devresini açmaz. İkincil defter `upstash-usage-secondary.sqlite` dosya adını kullanır.

## Güvenli devreye alma

1. GitHub değişikliklerini birleştir ve Render backend'i dağıt.
2. Render → `hafize-free` → Environment bölümüne iki yeni değişkeni ekle.
3. Kaydet ve servisi yeniden dağıt.
4. Uygulama içinden küçük bir belge/görsel yüklemesi yap; ikinci Upstash dashboard'unda komut hareketi görüldüğünü doğrula.

İkinci hesabın bilgileri bulunmadan canlı Redis isteği gönderilmez. Otomatik testler sahte Redis yanıtları kullanır; gerçek kullanıcı verisini taşımak veya silmek için bir migrasyon çalıştırılmaz.

Bu entegrasyon Redis içindir. QStash, Workflow, Vector, Box ve Blob ürünleri ayrı hizmetlerdir; bu değişiklik onları etkinleştirmez.
