# Hafize — Yapay Zekâ Model ve Sağlayıcı Denetimi

**Tarih:** 21 Aralık 2026  
**Kaynak:** [lib/model-router.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/model-router.ts), [lib/model-ids.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/model-ids.ts), [lib/openai-free-credit-fallback.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/openai-free-credit-fallback.ts), `HAFIZE_ARCHITECTURE.md`, [CI run 50743715011](https://github.com/umitalgan061-sudo/hafize/actions/runs/50743715011).

## 1. Yönlendirme mimarisi

Depo mimarisi sohbet için ücretsiz öncelikli akış tanımlıyor:

1. Ayrılmış GPU / dedicated chat (etkinlik ortam değişkeni ve endpoint'e bağlı).
2. OpenRouter ücretsiz model rotası (`max_price=0` kısıtı).
3. Groq.
4. NVIDIA NIM model zinciri.
5. OpenAI GPT-6 Luna Chat Completions yalnız en son çare; varsayılan kapalı ve promosyon kredisi kapılarına bağlı.

NVIDIA varsayılan model zinciri `lib/model-router.ts` içinde şu kimlikleri içeriyor:

- `nvidia/nemotron-3-ultra-550b-a55b` (`NEMOTRON_ULTRA`)
- `z-ai/glm-5.3-flash` (`GLM_FLASH`)
- `nvidia/nemotron-3.5-lightning-30b-a3b` (`NEMOTRON_LIGHTNING`)
- `nvidia/nemotron-3.5-bolt-e4b`
- `stepfun-ai/step-5-preview`
- `minimaxai/minimax-m3.1-flash`

Paylaşılan diğer model kimlikleri `lib/model-ids.ts` içindedir: `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`, `mistralai/mistral-large-4-1t-a52b`, `nvidia/nemotron-3.5-super-vl-120b-a12b`, `meta/llama-3.2-11b-vision-instruct`, `nvidia/nemotron-3-embed-1b`, `nvidia/nemotron-3.5-embed-1b`, `nvidia/nemotron-3.5-embed-8b`, `nvidia/riva-translate-4b-instruct-v2`.

**Bu listeler kullanılabilirlik kanıtı değildir.** `model-ids.ts` de bunu açıkça belirtir: burada model adı tanımlamak modelin mevcut, ücretsiz veya çalışan olduğu anlamına gelmez.

## 2. Sağlayıcı matrisi

| Sağlayıcı / yol | Kod durumu | Gerçek API testi | Ücretsiz kullanım durumu | Sonuç |
|---|---|---|---|---|
| NVIDIA NIM | Router, model chain, RPM guard, degraded model quarantine | Bu denetimde yapılmadı | Model/endpoint bazında kota değişir; gerçek hesap kotası doğrulanmadı | Kod var, erişim doğrulanmadı. |
| Groq | Provider adapter, free budget and GPT-OSS/Qwen lanes | Bu denetimde yapılmadı | Ücretsiz plan/kota sınırları harici hesap üzerinden doğrulanmadı | Kod var, erişim doğrulanmadı. |
| OpenRouter | Free price cap `max_price=0` documented route | Bu denetimde yapılmadı | Ücretsiz rota filtresi kodda; gerçek model fiyatı/availability yok | Kod var, erişim doğrulanmadı. |
| OpenAI | `gpt-6-luna` final fallback merged in PR #1700 | Bilerek yapılmadı | Ücretsiz değil varsayımıyla korumalı; yalnız aktif promosyon kredi koşulları varsa | Varsayılan kapalı. |
| Hugging Face | Proje/grant başvurusu ve Space bağlamı önceki proje notlarında var | Bu denetimde yapılmadı | Grant/Space GPU state erişilemedi | Mevcut üretim model provider'ı olarak doğrulanmadı. |
| Google models | Provider/model references not fully audited | Bu denetimde yapılmadı | Hesap/kota bilinmiyor | Doğrulanamadı. |
| Ollama/local | Opt-in local adapter; loopback only | Kullanıcının PC'sine erişim yok | Local compute, cloud API ücreti gerektirmez | Kod var; cihazda bağlantı bilinmiyor. |
| AMD / external GPU | Architecture references | Bu denetimde yapılmadı | Kredi durumu bilinmiyor | Doğrulanamadı. |

## 3. Router davranışları

`lib/model-router.ts` içinde:

- 402/403 kota; 429 rate; 404/410 missing; 408/5xx failing olarak sınıflandırılır.
- Farklı hata sınıflarına göre model cooldown uygulanır; `DEGRADED` NVCF özel durumunda ilgili model 2 dakika quarantine edilir.
- 401 genel key/auth sorunudur; model hatası gibi tüm zincirde tekrar tekrar denenmez.
- 429'da bir model daha denenip ikinci 429 sonrası anahtarın rate-limited olduğu kabul edilir.
- Görsel/ses/video içeren payload'lar içerik türüne göre ayrılır; her metin modelinin multimodal olduğu varsayılmaz.
- Streaming ilk yanıt ve tam yanıt için farklı zaman aşımı sınırları var.

Bunlar kaynak kod davranışlarıdır. Gerçek provider API yanıtı bu oturumda alınmadı.

## 4. OpenAI son-çare adaptörü

PR #1700 **21 Aralık 2026 09:32 Türkiye saati civarında** main'e merge edildi; merge commit `11081fd`. Push CI run `50743715011` başarılı.

Kapı koşulları:

- `OPENAI_API_KEY` mevcut olmalı ama tek başına asla etkinleştirmez.
- Aktif, süresi dolmamış promosyon kredisi açıkça onaylanmalı.
- API ödeme yöntemi olmadığının teyidi.
- Satın alınmış kredi bakiyesinin sıfır olduğunun teyidi.
- Faturalı/pay-as-you-go billing olmadığının teyidi.
- Auto Recharge kapalı olduğunun teyidi.
- Promosyon tutarı ve bitiş tarihi girilmeli.

Yerel koruma: USD 1 üst sınır, maliyeti 10 kat ihtiyatlı oranla reserve etme, varsayılan 5 istek/gün ve 1.024 çıktı tokenı. Hassas connector/hafıza istekleri, credential içeren metin ve image/audio/video içerikleri bu adaptöre yönlendirilmez. Kredi bitti yanıtında adaptör devre dışı kalır.

**Önemli:** Kullanıcı `OPENAI_API_KEY` değerini Render ortamına eklediğini bildirmişti; Render çalışma alanı erişilemediği için bu ortam değişkeninin varlığı bu denetimde bağımsız kontrol edilmedi ve secret değeri hiçbir zaman okunmadı. Kod hesap koşullarını uygulama API üzerinden bağımsız doğrulayamıyor; bunlar operatör beyanı. Önceki hesap denetim notunda API bakiyesi `$0.00` olduğu yazılmış. Bu nedenle canlı OpenAI çağrısı yapılmadı ve Render değişkenleri açılmadı. PR merge, deployment değildir.

## 5. Performans, bağlam kapasitesi ve yetenek matrisi

Bu denetimde hiçbir sağlayıcıya gerçek prompt gönderilmediği için model başına:

- first-token latency,
- total completion latency,
- gerçek context-window sınırı,
- araç çağrısı uyumluluğu,
- vision/ASR/TTS/embedding erişimi,
- rate limit ve error rate,
- görev başarısı

ölçülmedi. Repo içinde eski benchmark ve test fixture'ları var; bunlar 21 Aralık canlı hesap durumunun yerine geçmez.

CI logunda `provider_quick_test` için mock success satırlarından sonra test ortamının kendi gerçek configuration status satırları `GROQ_NOT_CONFIGURED` ve `NVIDIA_NOT_CONFIGURED` verdi. Bu yalnız CI runner'ın env durumudur; Render'daki key'lerin yokluğu anlamına gelmez.

## 6. Önerilen model kalite ölçüm protokolü

1. Her sağlayıcı için 1 kısa, 1 reasoning, 1 tool-calling, 1 Türkçe, 1 vision (yalnız sağlayıcı destekliyorsa) sabit test.
2. Her istek için model ID, HTTP status, first token, total time, token counts, quota response, task success.
3. `429`, `5xx`, `401`, timeout ve model-specific degraded vakalarını ayrı tut.
4. Gerçek API probes yalnız owner onayıyla ve kotalar içinde doğrulanmalı; test default olarak mock.
5. Model seçimi scorecard: kalite ≥ ağırlık, latency, quota headroom ve tool compatibility; tek bir hızlı model her iş için seçilmemeli.
6. OpenAI ancak tüm zero-cost attestations doğrulanırsa; aksi halde provider fallback zincirinden tamamen kapalı.

## Nihai durum

Hafize'nin dinamik model yönlendiricisi ve sağlayıcı adaptörleri kodda mevcut. Ancak **21 Aralık denetiminde herhangi bir sağlayıcının gerçek API erişimi doğrulanmadı**. OpenAI son çare kodu main'e merge edilmiş fakat varsayılan kapalı ve canlı API testi yapılmamış. Ücretsiz çalışma ilkesi, bu kapıların kapalı kalmasıyla korunuyor.