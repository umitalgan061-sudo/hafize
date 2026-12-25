# Hafize bütünsel güvenlik denetimi (15 Aralık 2026)

Paket 6'nın güvenlik maddesi. Denetim `main` üzerinde yapıldı. Canlı ortamda saldırı denemesi ve kota tüketen test yapılmadı. Her satırda bulgunun nasıl kontrol edildiği yazılıdır.

## Sonuç

Ciddi açık bulunmadı. Bir sertleştirme bu denetimle eklendi (HSTS). Açık kalan iki konu, önceden bilinen Upstash bağımlılığı ve yedek hedefinin kurulmamış olmasıdır.

## Kontroller

| Alan | Sonuç | Nasıl kontrol edildi |
|---|---|---|
| Bağımlılık açıkları | Temiz | `npm audit`: üretim ve geliştirme bağımlılıklarında 0 açık |
| Depoda gizli anahtar | Temiz | `nvapi-`, `ghp_`, `github_pat_`, AWS, Google, Slack anahtar kalıpları ve özel anahtar başlıkları tarandı; yalnız testlerdeki sahte örnekler bulundu |
| GitHub Actions izinleri | Temiz | Bütün iş akışlarında üst düzey `permissions` var; `pull_request_target` yok. Render yayın kancası yalnız zamanlanmış gece işinde kullanılıyor, PR'larda kullanılmıyor. `main` koruması (dört zorunlu denetim) değiştirilmedi |
| Oturum çerezi | Temiz | `HttpOnly; SameSite=Strict`, üretimde `Secure` (`lib/session-auth.ts`) |
| CSRF | Temiz | Durum değiştiren yönetim istekleri `X-Hafize-CSRF` başlığı istiyor (`lib/production-guard.ts`); yeni model erişimi düğmesi de aynı yolu kullanıyor |
| Güvenlik başlıkları | Sertleştirildi | CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, COOP/CORP vardı (`lib/http-runtime.ts`). Eksik olan HSTS bu denetimde yalnız Render'da ve yalnız bu ana makine için eklendi |
| İstek sınırı | Var | Giriş ve API yolları `createRateLimiter` ile sınırlı |
| SSRF | Var | `parsePublicUrl` özel, yerel ve meta veri adreslerini reddediyor (`lib/web-tools.ts`, testler); sunucu tarayıcısı ağ korumasıyla açılıyor (`guardNetwork`) |
| Tarayıcı ajanı | Var | Yalnız kullanıcının verdiği ana makinede kalıyor; parola, kart, tek kullanımlık kod ve kimlik alanlarına yazmıyor; indirme ve yükleme kapalı; sonuç doğuran tek düğme yalnız kullanıcı onayıyla ve onaydan sonra aynı sayfa ve aynı öğe doğrulanarak basılıyor; başka siteye geçilirse içerik ve doğrulama boş dönüyor (#1477, #1492, #1500) |
| Ağ denetçisi | Var | Çerez, yetki başlığı, anahtar ve gizli sorgu parametreleri gizleniyor (`redactNetworkEntry`) |
| Sayfa talimatları (prompt injection) | Var | Araç açıklamaları sayfa metnini veri sayıyor; GitHub geliştirme gözden geçiricisi kaynağı güvenilmez veri olarak alıyor |
| NVIDIA anahtarı | Temiz | Anahtar yalnız Render'da. Yeni ölçüm düğmesi (#1499) anahtarı tarayıcıya göndermiyor; GitHub ölçüm işi (#1497) anahtarı ve model çıktısını yazdırmıyor |
| Android mikrofon | Var | Yalnız kullanıcı başlatınca, ön plan bildirimiyle; bildirimden durdurma, ekran kilitlenince ve 30 dakikada kapanma; ses telefonda kalıyor; eğitilmiş model yokken mikrofon açılmıyor (#1496) |
| Yedekleme | Var | Yedekler şifreli; anahtarlar, parolalar ve oturum bilgileri yedekten çıkarılıyor; yedek deposu gizli değilse, kaynak depoysa ya da anahtarın yetkisi fazlaysa yükleme duruyor (#1462) |

## Açık kalanlar

1. Sahip oturumunun geri yüklenmesi hâlâ Upstash'e bağlı (`HAFIZE_KNOWN_ISSUES.md`, bulgu 4). Upstash kotası dolarsa yönetim sayfası açılmayabilir.
2. Şifreli yedeğin etkin hedefi yok. GitHub yedeği için Render'da `HAFIZE_BACKUP_GITHUB_REPO` ve `HAFIZE_BACKUP_GITHUB_TOKEN` tanımlanmalı (**KULLANICI**, `docs/HAFIZE_BACKUP_GITHUB.md`).
3. Dışarıdan sızma testi ve canlıda XSS/CSRF denemesi yapılmadı; bu denetim kod ve yapılandırma incelemesidir.

## Güncelleme — 25 Aralık 2026

Bu kayıt 25 Aralık'ta merge edilen dar kapsamlı değişikliklerin güvenlik etkisini ve denetimin sınırlarını ekler; tam bir dış penetrasyon testi değildir.

### İncelenip merge edilen

- NVIDIA 401 cooldown (#1723): aynı NVIDIA credential ile farklı model denemelerinin tekrar tekrar başarısız olmasını durdurur; bağımsız sağlayıcı fallback'leri ve kota limitleri korunur. Cooldown process-local ve 6 saatliktir.
- Free provider catalog (#1728/#1729): metadata salt okunur ve advisory; model erişimi, ücretsiz hak, fiyat veya provider enablement oluşturmaz. Katalog sahip komutuyla çalışır; upstream snapshot sadece veri.
- Model capability metadata (#1732): sabit HTTPS GET, redirect:error, response/time bounds, 24h cache, son başarılı snapshot. Prompt, credential, fiyat ve kullanıcı içeriği gönderilmez.
- Browser worker verifier (#1731): Git commit SHA eşitliği yerine source fingerprint eşleşmesini fail-closed kontrol eder. Gerçek worker endpoint eşleşmesi ayrıca doğrulanmalı.

### Açık güvenlik riskleri / kanıt boşlukları

1. Sahip oturumunun kurtarılması Upstash'e bağlı; kota ve outage davranışları canlı ortamda test edilmedi. Secret değerleri okunmadı.
2. Önceki denetimde GitHub backup hedefinin yapılandırılmadığı raporlanmıştı. 25 Aralık'ta secret değerleri veya yedek verileri okunmadı; read-back/restore kanıtı yok.
3. Render Free disk geçici `/tmp`; gerçek disk kaybı/restore tatbikatı yapılmadı.
4. Worker `/health` ve backend `/api/browser/versions` fingerprint karşılaştırması doğrudan dış ortamda tamamlanmadı; yalnız backend `/api/health/live` release doğrulandı.
5. Canlı authenticated XSS/CSRF/SSRF, session fixation, OAuth abuse veya dış penetrasyon testi yapılmadı.
6. Gerçek kullanıcı hesabı, connector yazma ve cihaz testleri yapılmadı.

Hassas veriye erişim, auth/CSRF/rate limit/approval politikalarını gevşetme, kullanıcı verisini silme, ücretsiz kotaları aşma veya ücretli provider'ı otomatikleştirme yapılmadı.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.
