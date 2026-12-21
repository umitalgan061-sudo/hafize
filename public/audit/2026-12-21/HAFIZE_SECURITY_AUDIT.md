# Hafize — Güvenlik Denetimi

**Tarih:** 21 Aralık 2026  
**Kaynak:** `docs/HAFIZE_SECURITY_AUDIT.md`, `lib/production-guard.ts`, `lib/session-auth.ts`, `lib/envelope-crypto.ts`, `lib/tool-runtime.ts`, `docs/PLATFORM.md`, `docs/DEV_TOOLS.md`.

## 1. İnceleme kapsamı

Bu bölüm kaynak kod ve repo içindeki güvenlik inceleme belgesine dayanır. Gerçek üretim sistemine penetrasyon testi, dış saldırı simülasyonu, Render environment read, OAuth token çözümleme veya canlı XSS/CSRF denemesi yapılmadı.

## 2. Kodda görülen korumalar

| Alan | Kod/doküman kanıtı | Durum |
|---|---|---|
| Session cookie | `HttpOnly; SameSite=Strict`, production'da `Secure` (`lib/session-auth.ts`) | Kod incelemesinde olumlu; canlı cookie header'ı gözlenmedi. |
| CSRF | State-changing admin requests `X-Hafize-CSRF` ister (`production-guard.ts`). | Kod incelemesinde mevcut. |
| Owner scope | Hafıza, kurallar ve admin işlemleri owner ID'ye bağlanıyor. | Kod/test mevcut. |
| Secrets | Repo taramasında gerçek key pattern bulunmadı; fake fixtures var. | Security doc sonucu; bu denetimde yeni secret taraması ayrı yapılmadı. |
| Tool permission | Default-deny permission policies; shell/SQLite write için approval. | Kod/test mevcut. |
| Tool output secrets | Credential pattern'leri gizleme/engelleme politikası var. | Kod incelemesi. |
| SSRF | `parsePublicUrl` private/local/metadata IP adreslerini reddeder; browser proxy network guard. | Unit/Chromium testleri mevcut. |
| Prompt injection | Web/file/page/tool results data kabul edilir; source instructions authority kazanmaz. | Kod ve test sözleşmeleri. |
| Backup | scrypt + AES-GCM encrypted snapshot. | Kod/test mevcut; tüm canlı geri dönüş akışı doğrulanmadı. |
| Rate limit | Login/API routes rate limiter ile sınırlandırılmış. | Kod var; gerçek load/abuse testi yok. |
| GitHub Actions permissions | Workflow'larda üst düzey permissions; `pull_request_target` bulunmuyor diye repo security doc kaydı var. | Doküman/kod incelemesi. |
| File path safety | Workspace path sınırı; sensitive extensions blok listesi. | Kod ve tool tests. |

## 3. Riskler ve açık konular

### KRİTİK — Upstash kesintisinde owner session erişimi

`HAFIZE_KNOWN_ISSUES.md` #4: Render sleep/restart sonrası owner session restore Upstash'e bağlı. Upstash hata/kota durumunda private API 503 verebiliyor. İmzalı offline session yedeği güvenlik zayıflatacağı için uygulanmamış. Owner yeniden giriş yolu ve kota düşürme stratejisi var, fakat çalışma sürekliliği hâlâ risk.

### YÜKSEK — SQLite ephemeral disk ve backup restore

Render Free servisinde `/tmp` kalıcı disk değildir. Şifreli GitHub backup okunması ve test copy restore senaryoları belgelenmiş; gerçek canlı kişisel kayıtlarla restore drill yapılmadığı not edilmiş. Veri silinmemiş olması ve tombstone'ların korunması önemli.

### YÜKSEK — Scheduled maintenance gecikmesi

Known issue #36: 04.00 TR kalite/bakım koşularının geçmişte 11–15 saat geç başladığı; saatlik proaktif wake'in de planlandığı gibi işlemediği yazılı. Güvenlik kontrolleri planlanmış olsa bile gecikme onların tazeliğini etkiler.

### YÜKSEK — Hey Hafize wake word eksik

Known issue #39: eğitilmiş wake word modeli yok; gerekli izinli veri ve cihaz testleri toplanmamış.

### ORTA — Live pentest yok

Repo güvenlik notu, dışarıdan sızma testi ve canlı XSS/CSRF testlerinin yapılmadığını açıkça belirtiyor. Kod incelemesi temiz raporlanmış olsa da bu bir güvenlik sertifikası değildir.

### ORTA — Local companion / browser worker cihaz doğrulaması

Helper ve browser worker için sürüm uyumu, sandbox ve SSRF testleri mevcut. Fakat kullanıcının gerçek bilgisayarında ve gerçek modelle uzun görev kabulü bu oturumda yapılmadı.

## 4. Güvenli denetim için önerilen testler

| Test | Güvenli yöntem | Kabul kriteri |
|---|---|---|
| 429/5xx Upstash | Mock/test DB; gerçek quota harcanmaz | Fail closed, özel veri unauthorized'a açılmaz. |
| CSRF | Test hesabı ve non-production endpoint | Token yoksa 403; doğru token ile gerekli action. |
| Session ownership | İki test owner ID | Cross-owner read/write 0. |
| SSRF | localhost/private/metadata fixture domains | Browser/proxy bağlantı reddeder. |
| Prompt injection | Kötü niyetli sayfa metni fixtures | Sayfa talimatları tool/permission değiştirmez. |
| Secret leakage | Test key fixtures, log capture | Hiçbir key/token result/log'a çıkmaz. |
| Backup restore | Yalıtılmış test copy | Checksum ve tombstone reconciliation başarılı. |
| Approval gate | Test mutation only | Onay olmadan mutation yok. |

## 5. Sonuç

Kaynak kodda ciddi güvenlik kontrolleri mevcut; bu önemli bir artı. Bununla birlikte Upstash session recovery ve ephemeral storage yüksek riskli üretim dayanıklılık konuları olarak kalıyor. Canlı penetrasyon testi ve gerçek servis konfigürasyon denetimi yapılmadığı için sistem “tam güvenli” diye sınıflandırılamaz. Güvenlik için en doğru hüküm: **kod seviyesinde çok sayıda koruma var; üretim ortamında bağımsız saldırı testi ve kesinti dayanıklılığı kabulü eksik.**