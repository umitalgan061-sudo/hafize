> **21 Aralık 2026 Render canlı kontrolü — önceki “Render servisi sorgulanmadı / SHA belirsiz” notlarının yerine geçer:** Kullanıcı onayından sonra `My Workspace` seçildi. `hafize-free` için Render deploy kaydı `11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76` commit'ini `live` gösteriyor (21 Aralık 06:39:59 UTC). `hafize-browser-worker` ise `5a441be188f603d327317d03b1f5de0fc6ff2b5c` / 9 Aralık sürümünde; 18 Aralık'ta worker koduna giren `a84bbe0` bellek düzeltmesi dağıtılmamış. Güncel kanıt ve sınırlar için [HAFIZE_RENDER_LIVE_AUDIT_ADDENDUM.md](HAFIZE_RENDER_LIVE_AUDIT_ADDENDUM.md) dosyasına bakın.

# Hafize — Üretim ve Altyapı Denetimi

**Tarih:** 21 Aralık 2026  
**Kaynaklar:** [render.yaml](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/render.yaml), [HAFIZE_RELEASE_STATUS.md](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/HAFIZE_RELEASE_STATUS.md), [HAFIZE_KNOWN_ISSUES.md](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/HAFIZE_KNOWN_ISSUES.md).

## 1. Yapılandırmadan doğrulanan mimari

`render.yaml` şu üretim topolojisini tanımlar:

- Render Web Service: `hafize-free`
- Plan: Free
- Bölge: Frankfurt
- Runtime: Docker
- Health check path: `/api/health/live`
- `autoDeployTrigger: off`
- `NVIDIA_API_KEY` server-side secret variable olarak `sync:false`
- Render kalıcı disk tanımı yok; DB/yerel data `/tmp` olarak geçici.
- Bu dosyada ayrı Render Postgres, Key Value, background worker veya cron service tanımı yok.

`HAFIZE_ARCHITECTURE.md` Render Free için 512 MB RAM, tek örnek ve idle sleep davranışını kaydeder. Upstash Redis REST bazı oturum, task, watcher ve sync verilerini saklamak için ayrı persistent katman olarak kullanılır; ana SQLite data ise `/tmp` üzerinde.

## 2. Render ana uygulama — canlı deploy doğrulaması

Render `My Workspace` kullanıcı onayıyla seçilerek doğrudan sorgulandı.

- Service: `hafize-free` (`srv-dc1valbl550s73flt7rg`), Frankfurt, Free plan, Docker, `main`, yapılandırılmış tek örnek.
- URL: https://hafize-free.onrender.com
- Health path: `/api/health/live`; service `not_suspended`.
- Auto-deploy: `no/off`; son deploy tetikleyicisi `deploy_hook`.
- Son deploy `dep-dckcivt9el5s73c9bgm0`: `live`, 21 Aralık 2026 06:39:59 UTC'de tamamlandı.
- Canlı commit: `11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76` (PR #1700 merge commit). Bu nedenle önceki `117b42d` bilgisi artık ana servisin canlı sürümü değildir.
- Build ve deploy event'leri `succeeded`. Render `live` deploy durumu, tanımlı HTTP health-check rollout kapısının geçildiğini gösterir. Render belgeleri HTTP health check'in 2xx/3xx yanıtını beş saniyede beklediğini ve yeni instance'ların health check'i geçmeden trafiğe alınmadığını açıklar ([deploys](https://render.com/docs/deploys.md), [health checks](https://render.com/docs/health-checks.md)).
- App logs içinde `/api/health/live` çağrıları ve bir `/release.json` isteğinin alındığı kaydedildi. Doğrudan `/release.json` JSON gövdesi, `/api/health/live` HTTP status/body ve `/api/health/ready` yanıtı bu ortamdan alınamadı (web fetch erişim hatası; container DNS çözümleme hatası). Bu nedenle deploy SHA, Render deploy kaydıyla kanıtlı; endpoint JSON body ayrıca doğrulanmış değildir.
- 20 Aralık 06:00 UTC–21 Aralık 07:03 UTC aralığında `level=error` sorgusu ve 500/502/503/504 request log filtresi boş döndü. Bu, sorgu penceresinde eşleşen kayıt bulunmadığını gösterir.
- 21 Aralık 07:00 UTC RAM örneği `143,654,910` / `536,870,900` byte: yaklaşık 136.9 MiB / 512 MiB (%26.8). 06:00 UTC örneği 143,163,400 byte.
- CPU usage, HTTP request count, HTTP latency ve instance_count metrikleri bu zaman penceresinde veri döndürmedi. Bu metrikler hakkında olumlu/olumsuz performans hükmü verilemez.

## 3. Render erişimi ve environment-variable güvenli denetimi

Kullanıcının onayından sonra `My Workspace` Render `workspaceId` değeri her salt-okunur çağrıda açıkça verildi. `get_selected_workspace` compatibility state boş görünse de request-scoped `workspaceId` kullanılarak gerçek servis çağrıları başarılı oldu.

`list_environment_variables` yalnız değişken adlarını döndürdü; değerler hiç istenmedi. Ana serviste `OPENAI_API_KEY`, `OPENAI_API_KEY2`, `GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY` ve Upstash değişken adları listelendi. OpenAI ücretsiz-kredi kapıları (`HAFIZE_OPENAI_FREE_CREDIT_CONFIRMED`, no-payment-method, no-purchased-credits, no-invoice-billing, auto-recharge-off, grant amount/expiry) değişken adları listede yok.

Sonuç: `OPENAI_API_KEY` adının bulunması, anahtarın geçerli veya çağrının ücretsiz olduğunu kanıtlamaz. Free-credit kapı değişkenleri doğrudan servis değişken listesinde görünmedi; ancak Render bu çıktıda bağlı environment-group değişkenlerini listelemediği için bu kapıların tüm runtime ortamında bulunmadığını söyleyemem. Kodun fallback adaptörü varsayılan olarak kapalıdır; etkin runtime flag durumu **doğrulanamadı**. Gerçek OpenAI, Groq veya NVIDIA API isteği bu Render denetiminde yapılmadı. Secret değerleri okunmadı ve rapora yazılmadı.

## 4. Upstash ve veri kalıcılığı

Kod ve mimari belgeleri şunları gösteriyor:

- Upstash Redis REST bağlantısı quota/circuit breaker katmanından geçiyor.
- Free quota için günlük/aylık defter ve background gate tasarımı var.
- Upstash yoksa bazı owner API'leri fail-closed 503 olabilir.
- SQLite DB `/tmp` üzerinde olduğu için Render replacement/sleep/deploy sonrasında yerel data kaybı mümkün.
- Encrypted backup/reconcile akışı var; canlı kullanıcı verilerinde kapsamlı restore deneyi henüz kanıtlanmamış.

Bu oturumda Upstash paneline veya gerçek database kayıtlarına erişilmedi. Güncel komut sayısı ve kota headroom bilinmiyor.

## 5. Tarayıcı ve ayrı worker — canlı sürüm uyuşmazlığı

- Service: `hafize-browser-worker` (`srv-dcc1pk68bjmc73am3pc0`), https://hafize-browser-worker.onrender.com; Frankfurt, Free, Dockerfile `./browser-worker/Dockerfile`, branch `main`, auto-deploy `off`, `not_suspended`.
- `healthCheckPath` boş; Render varsayılan TCP health check kullanır. Bu, uygulamanın `/health` JSON yanıtının doğrulandığı anlamına gelmez.
- Son deploy `dep-dccidvvf3r2c73fm3bs0`, `live`, kaynak commit `5a441be188f603d327317d03b1f5de0fc6ff2b5c` (9 Aralık 2026). Daha yeni worker deploy'u bulunmadı.
- 17 Aralık app logs'ta `browser-worker ready protocol=2` kaydı var. Son 24 saat hata logu ve worker request logu boş; son 24 saat metrikleri (CPU/RAM/instance/request/latency) veri döndürmedi.
- 8 Aralık event geçmişinde 512 MiB limitinde OOM-killed instance olayları var.
- GitHub main'de `a84bbe0dfacec7bf86cf843cae768c23f9527e5d` commit'i 18 Aralık'ta `browser-worker/` kaynaklarında tek canlı sekme / 512 MB bellek koruması ekledi. Ana servisin 21 Aralık `11081fd` commit'i bu değişiklikten yenidir; Render worker servisi ise hâlâ 9 Aralık `5a441be`'dedir. **Bu nedenle worker'ın 18 Aralık bellek düzeltmesi üretime dağıtılmamıştır.**
- Worker'ı bu denetimde deploy etmedim. Bu bulgu **YÜKSEK** önceliklidir; worker image/fingerprint/protokol gözden geçirilip ayrı onaylı deploy ve `/health` doğrulaması gerektirir.

## 6. Zamanlanmış işler

`.github/workflows/quality.yml` günlük cron `0 1 * * *` UTC, yani 04.00 Europe/Istanbul şeklinde. Workflow typecheck, modern checks, full regression, Windows local Chromium startup ve offline audits içeriyor. `hafize-render-release.yml` günde iki kez 08.17 ve 20.17 TR zamanına planlı release; auto deploy off, yeşil main ve release hook şart.

`HAFIZE_KNOWN_ISSUES.md` #36 önceki beş gün için 04.00 quality/maintenance koşularının 11–15 saat geç başladığını ve saatlik wake işinin tetiklenmediğini kaydetmiş. Bu, zamanlama güvenilirliği için açık uyarıdır. 21 Aralık `11081fd` push koşusunda scheduled trigger değil push trigger çalıştı; deploy job skip edildi.

## 7. Sonraki üretim kabul işleri

1. **P1 — Tarayıcı worker güncellemesi:** `a84bbe0` değişikliğini ve worker Docker image import listesini inceleyip, ayrı onaylı deploy planı hazırla. Bu denetimde worker deploy edilmedi.
2. **P1 — Worker doğrulaması:** Worker `/health` yanıtındaki `ok`, `protocol`, `commit`, `source` değerlerini gerçek HTTP üzerinden alıp ana uygulamanın `/api/browser/versions` fingerprint'iyle karşılaştır. Worker'ın Render ayarında HTTP healthCheckPath şu anda boş.
3. **P2 — Ana servis readiness:** `/api/health/ready` ve `/release.json` JSON body'lerini doğrudan HTTP istemcisiyle tekrar doğrula; bu denetimde yalnız Render deploy SHA ve rollout sağlık kapısı doğrulandı.
4. **P2 — Metrikler:** CPU, request count ve latency metriklerini Render'ın veri döndürdüğü bir zaman penceresinde tekrar incele.
5. **P2 — Veri kalıcılığı:** Upstash kota/connection ve şifreli backup readback durumunu ayrı salt-okunur kanıtla doğrula. Bu denetimde Upstash kayıtları sorgulanmadı.
6. **P2 — Release dokümanı:** `HAFIZE_RELEASE_STATUS.md` içindeki son canlı sürüm kaydını `11081fd` Render deploy kanıtıyla eşitle. Depo dosyaları bu denetimde değiştirilmedi.
7. **P2 — Sağlayıcı güvenliği:** OpenAI free-credit onay kapıları ve linked environment-group değerleri doğrulanmadan API adapter etkin kabul edilmesin; hiçbir ücretli/live provider çağrısı bu denetimde yapılmadı.

## Sonuç

**Ana Hafize web servisi `11081fd` commit'i ile Render'da canlıdır.** Render deploy ve build event'leri başarılı; yapılandırılmış `/api/health/live` rollout kontrolü `live` deploy ile geçmiş. RAM örneği yaklaşık %26.8 / 512 MiB ve sorgulanan son 24 saatte error/5xx filtreleri boş. Bununla birlikte CPU/HTTP metrikleri boş, `/release.json` ve `/api/health/ready` JSON gövdeleri doğrudan okunamadı.

**Tarayıcı worker'ı eski sürümdedir.** Render'daki son kaynak commit `5a441be` (9 Aralık); 18 Aralık `a84bbe0` tek-sekme/bellek düzeltmesi deploy edilmemiştir. 8 Aralık 512 MiB OOM event geçmişi vardır. Bu, sonraki üretim işlerinde en yüksek öncelikli somut bulgudur.

OpenAI API anahtar değişken adı doğrudan servis listesinde mevcut; free-credit attestation/limit adları bu listede yok. Linked environment-group değişkenleri görünmediği için etkin runtime durumu kesin doğrulanamadı; kaynak kod varsayılanı kapalıdır. Hiçbir gizli değer okunmadı, hiçbir ayar/deploy/veri değişikliği yapılmadı.

Ayrıntılı araç çağrıları ve kanıt sınırları: [HAFIZE_RENDER_LIVE_AUDIT_ADDENDUM.md](HAFIZE_RENDER_LIVE_AUDIT_ADDENDUM.md).
