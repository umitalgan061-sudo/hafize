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
