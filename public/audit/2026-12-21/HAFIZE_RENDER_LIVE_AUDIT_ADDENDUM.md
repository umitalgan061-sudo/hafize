# Hafize — Render Canlı Ortam Denetim Eki

**Denetim zamanı:** 21 Aralık 2026, yaklaşık 07:04 UTC (10:04 Europe/Istanbul)  
**Kapsam:** Render `My Workspace`; yalnızca salt-okunur servis, deploy, event, log, metrik ve environment-variable-adı sorguları.  
**Değişiklik:** Bu denetim sırasında yok. Ortam değişkeni değerleri okunmadı; hiçbir deploy, restart, ayar değişikliği veya cron çalıştırması tetiklenmedi.

## 1. Çalışma alanı ve servis envanteri

Render `list_workspaces` sonucu `My Workspace` döndürdü. Kullanıcının açık onayından sonra sorgular, bu çalışma alanının açıkça sağlanan `workspaceId` değeriyle çalıştırıldı.

| Servis | Tür | URL | Bölge / plan | Son durum |
|---|---|---|---|---|
| `hafize-free` | Web service | https://hafize-free.onrender.com | Frankfurt / Free | Son deploy `live`; ana uygulama |
| `hafize-browser-worker` | Web service | https://hafize-browser-worker.onrender.com | Frankfurt / Free | Son deploy `live`, ancak eski kaynak commit'i |
| `kale-muhafizi-ar` | Static site | — | Bu Hafize denetiminin kapsamı dışında | Servise dokunulmadı |

Kaynak: Render `list_services(mode="compact")`, ardından her Hafize servisi için `get_service`.

## 2. Ana uygulama: `hafize-free`

**Doğrulandı**

- Service: `srv-dc1valbl550s73flt7rg`; repo `umitalgan061-sudo/hafize`, branch `main`, Docker runtime ve `./Dockerfile`.
- Public URL: https://hafize-free.onrender.com
- Plan: `free`; bölge: `frankfurt`; yapılandırılmış instance sayısı: `1`.
- Service `not_suspended` döndürdü.
- Render ayarları `autoDeploy=no`, `autoDeployTrigger=off`; otomatik commit deploy'u kapalı. Son deploy `deploy_hook` ile tetiklenmiş.
- Health check path: `/api/health/live`.
- Son deploy ID: `dep-dckcivt9el5s73c9bgm0`; status `live`; başlangıç `2026-12-21T06:38:55Z`, bitiş `2026-12-21T06:39:59Z`.
- Deploy edilen commit: `11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76` — “Add gated OpenAI free-credit final fallback”. Böylece önceki denetim raporundaki “bugünkü SHA doğrulanamadı / en son bilinen `117b42d`” notu artık güncel değildir. **Ana uygulamanın 21 Aralık `11081fd` sürümü Render'da canlıdır.**
- Deploy event'leri build ve deploy için `succeeded` gösterdi. Render `live` deploy durumunu verdi.
- `2026-12-21T06:57–07:04Z` aralığındaki uygulama loglarında `/api/health/live` istekleri yaklaşık 5 saniyelik aralıklarla görülüyor. `/release.json` için de bir `request.received` kaydı var. Bu log satırları isteğin alındığını gösterir; tek başlarına HTTP yanıt kodunu veya JSON gövdesini göstermez.
- `2026-12-20T06:00Z`–`2026-12-21T07:03Z` aralığında `level=error` sorgusu boş döndü; aynı dönem için 500/502/503/504 request-log sorgusu da boş döndü.
- 21 Aralık 07:00Z metrik örneği: memory `143,654,910` byte; limit `536,870,900` byte (512 MiB). Yaklaşık **136.9 MiB / 512 MiB = %26.8**. 06:00Z örneği yaklaşık 136.5 MiB.
- Render metrics yanıtında CPU usage, HTTP request count, HTTP latency ve instance_count dizileri bu sorgu penceresinde boştu. Bu alanlar için sayısal performans sonucu verilemez.

### Sağlık kanıtının kapsamı

Render'ın canlı deploy durumu ve tanımlı `/api/health/live` HTTP health-check ayarı, yeni sürümün Render rollout kapısından geçtiğine dair üretim kanıtıdır. Render belgelerine göre tanımlı HTTP health check, 2xx/3xx yanıtı beş saniyede alınırsa başarılı sayılır; yeni sürüm bütün örnekleri aynı anda sağlık kontrolünden geçirdiğinde `live` olur ([deploys](https://render.com/docs/deploys.md), [health checks](https://render.com/docs/health-checks.md)). Bu nedenle `/api/health/live` rollout kontrolü **Render tarafından başarılı kabul edilmiştir**.

Bununla birlikte bu oturumdan bağımsız bir HTTP istemcisiyle `/release.json`, `/api/health/live` ve `/api/health/ready` yanıt gövdeleri doğrudan okunamadı: web açma denemesi uç noktayı erişilebilir görmedi; container `curl` denemesi DNS çözümleme hatası verdi. Dolayısıyla `/release.json` JSON içindeki commit alanı ile `/api/health/ready` gövdesi doğrudan bu oturumda teyit edilmedi. Son deploy kaydındaki commit SHA ayrı ve doğrudan Render kanıtıdır.

## 3. Ana serviste OpenAI ve sağlayıcı yapılandırma adları

Render `list_environment_variables` yalnızca değişken **adlarını** döndürür. Ana serviste `OPENAI_API_KEY` ve `OPENAI_API_KEY2` adları mevcut. `GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN` adları da listede.

Ancak `HAFIZE_OPENAI_FREE_CREDIT_CONFIRMED`, `HAFIZE_OPENAI_FREE_CREDIT_NO_PAYMENT_METHOD`, `HAFIZE_OPENAI_FREE_CREDIT_NO_PURCHASED_CREDITS`, `HAFIZE_OPENAI_FREE_CREDIT_NO_INVOICE_BILLING`, `HAFIZE_OPENAI_FREE_CREDIT_AUTO_RECHARGE_OFF`, kredi tutarı ve bitiş tarihi değişkenlerinin adları Render listesinde **yok**. Kaynak koddaki adaptör, bu attestation/limit kapıları olmadan kapalı kalacak şekilde tasarlanmış. `list_environment_variables` çıktısı environment group üzerinden miras kalan değişkenleri içermediği için, bu kapıların tüm çalışma zamanı ortamında kesinlikle bulunmadığını söyleyemem. Bu nedenle:

- OpenAI key adı var diye API çağrısı başarılı veya faturalama güvenli denemez.
- Doğrudan servis değişkenlerinde ücretsiz kredi onay kapıları görünmüyor; bağlı environment group durumu bu oturumda doğrulanamadı. Kaynak kod varsayılanı kapalıdır, fakat etkin runtime flag durumunu kesin olarak **doğrulayamadım**. Canlı OpenAI isteği yapılmadı.
- Anahtar değerleri ve diğer secret değerleri bu denetimde okunmadı veya rapora yazılmadı.
- Groq/NVIDIA/OpenRouter key adlarının bulunması, bu sağlayıcılara canlı istek atılabildiğinin kanıtı değildir.

## 4. Ayrı tarayıcı işçisi: `hafize-browser-worker`

**Doğrulandı**

- Service: `srv-dcc1pk68bjmc73am3pc0`; URL https://hafize-browser-worker.onrender.com
- Repo aynı Hafize deposu, branch `main`; Dockerfile path `./browser-worker/Dockerfile`.
- Plan `free`, Frankfurt; `autoDeploy=no`, `autoDeployTrigger=off`; service `not_suspended`.
- `healthCheckPath` boş. Bu servis için yapılandırılmış bir HTTP `/health` health check yok; Render'ın güncel belgesine göre bu durumda web service varsayılan TCP socket probe kullanır. TCP probe, `/health` cevabının veya browser API davranışının doğrulandığı anlamına gelmez.
- Son deploy ID `dep-dccidvvf3r2c73fm3bs0`, status `live`, source commit `5a441be188f603d327317d03b1f5de0fc6ff2b5c`; deploy tarihi 9 Aralık 2026 10:01–10:02 UTC. Bu serviste 21 Aralık itibarıyla daha yeni deploy kaydı yok.
- 17 Aralık app loglarında `component=browser-worker`, `event=ready`, `protocol=2` kayıtları var. Bu, o tarihte worker sürecinin başlatılıp hazır olayını yazdığını gösterir; güncel `/health` JSON'unu veya kaynak fingerprint eşleşmesini kanıtlamaz.
- 8 Aralık event geçmişinde 512 MiB limitinde `oomKilled` ile biten birden fazla instance olayı var. Bu eski OOM olaylarıdır; 21 Aralık için yeni OOM kaydı göstermez.
- 20–21 Aralık hata logu sorgusu boş; 17 Aralık sonrası request log sorgusu boş; son 24 saat CPU/RAM/instance/request/latency metriklerinin tümü boş döndü. Bu, işçinin sağlıklı trafik taşıdığını doğrulamaya yetmez.
- Worker servisinin env-var listesinde yalnız `HAFIZE_BROWSER_WORKER_TOKEN` adı döndü; değer okunmadı.

### Kaynak sürüm uyuşmazlığı / yüksek öncelikli bulgu

GitHub geçmişinde `a84bbe0dfacec7bf86cf843cae768c23f9527e5d` commit'i 18 Aralık 2026'da `browser-worker/` kaynaklarına dokunuyor: başlık “one live tab on the 512 MB cloud worker, measured in its own image” (#1654). 21 Aralık ana deploy commit'i `11081fd` bu commit'ten daha yenidir ve mevcut `browser-worker/server.mjs` kaynağı `oneLiveTab:true` kullanır. Fakat Render worker servisi hâlâ 9 Aralık `5a441be` commit'inde. Bu nedenle **Render'daki worker deploy'u, 18 Aralık tek canlı sekme / bellek koruma değişikliğini içermiyor**. Daha önce kaydedilen 512 MiB OOM geçmişiyle birlikte ele alındığında bu **YÜKSEK** öncelikli operasyonel risktir.

Worker'ı bu denetimde yeniden dağıtmadım. Worker güncellemesi; uygulama kodu ve işçi protokol uyumluluğu için ayrı doğrulama, deploy ve canlı `/health`/fingerprint testi gerektirir.

## 5. Önceki raporla çelişen noktaların düzeltmesi

| Önceki denetim notu | Render sonrası güncel durum |
|---|---|
| Render workspace seçilmemiş, servis sorgusu yapılamadı | Kullanıcı onayından sonra `My Workspace` sorgulandı; iki Hafize servisi denetlendi. |
| `11081fd` canlı mı bilinmiyor; son belgelenmiş sürüm `117b42d` | `hafize-free` deploy kaydı `11081fd` commit'ini `live` gösteriyor. |
| Ana uygulama `/release.json` ve health durumu hiç sorgulanmadı | Render rollout health-check sonucu ve app loglarında health isteği görüldü; JSON body ve `/api/health/ready` doğrudan okunamadı. |
| Worker son sürümünü bilmiyoruz | Son deploy `5a441be` / 9 Aralık; 18 Aralık `a84bbe0` worker dosyalarını değiştirmiş, worker deploy'u geride. |
| OpenAI key'in varlığı/etkinliği bilinmiyor | `OPENAI_API_KEY` adı doğrudan servis değişkenlerinde var. Free-credit kapıları bu listede görünmüyor; ancak Render listesi bağlı environment-group değişkenlerini dışarıda bırakıyor. Kod varsayılanı kapalı; etkin runtime flag durumu doğrulanamadı. Değerler okunmadı, API çağrısı yapılmadı. |

## 6. Öncelikli öneriler (bu ek sırasında uygulanmadı)

1. **P1 — Tarayıcı worker'ını kontrollü güncelleme:** Önce worker image içeriğini, `WORKER_FILES`/fingerprint sözleşmesini, `a84bbe0` değişikliklerini ve Render Docker build'ini gözden geçir; sonra ayrı deploy/health doğrulaması yap. Bu denetimde hiçbir deploy yapılmadı.
2. **P1 — Worker HTTP health-check kabulü:** Worker `/health` endpoint'inin `ok`, `protocol`, `commit`, `source` alanlarını gerçek HTTP üzerinden doğrula; ana uygulamanın `/api/browser/versions` fingerprint'i ile karşılaştır. Render'da şu an HTTP healthCheckPath tanımlı değil.
3. **P2 — Ana servis performans gözlemi:** CPU usage, latency ve request count metriklerini yeterli trafik örneği oluştuğunda yeniden al; mevcut sorgularda boş veri döndü.
4. **P2 — Sağlayıcı erişim doğrulaması:** OpenAI dahil hiçbir gerçek API isteği bu aşamada atılmasın. Önce faturalama ekranındaki promosyon ve sıfır ödeme koşulları kullanıcı tarafından bağımsız doğrulanmalı; varsayılan kapalı kalsın.
5. **P2 — Release kaydını eşitle:** `HAFIZE_RELEASE_STATUS.md` son notu `117b42d` üzerinde duruyor; Render'daki `11081fd` canlı deploy kanıtı belgelere eklenmeli. Depo dosyaları bu denetimde değiştirilmedi.

## 7. Kullanılan salt-okunur çağrılar

- `mcp__Render__list_workspaces({})`
- `mcp__Render__list_services({workspaceId, mode:"compact", includePreviews:false})`
- Her iki Hafize servisi için `mcp__Render__get_service`, `list_deploys`, `get_deploy`, `list_events`, `list_logs`, `get_metrics`, `list_environment_variables`
- Render dokümanları: [Deploys](https://render.com/docs/deploys.md) ve [Health Checks](https://render.com/docs/health-checks.md)
- GitHub kaynak kontrolü: [main commit `11081fd`](https://github.com/umitalgan061-sudo/hafize/commit/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76), [worker memory fix `a84bbe0`](https://github.com/umitalgan061-sudo/hafize/commit/a84bbe0dfacec7bf86cf843cae768c23f9527e5d)

**Son hüküm:** Ana Hafize web servisi `11081fd` ile Render'da canlıdır ve Render'ın deploy/readiness kapısından geçmiştir. Ayrı tarayıcı worker'ı eski `5a441be` sürümünde kalmıştır; 18 Aralık'taki bellek/tek-sekme düzeltmesi Render'a dağıtılmamıştır. Ana servis için RAM kullanımı düşük görünür; CPU/HTTP metrikleri ve hazır olma JSON'u doğrudan doğrulanamamıştır. Hiçbir üretim ayarı veya kaynak değiştirilmemiştir.
