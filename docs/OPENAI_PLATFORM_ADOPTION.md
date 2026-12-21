# OpenAI Platform özellikleri — Hafize için benimseme kararı

**Karar tarihi:** 21 Aralık 2026  
**Ürün ilkesi:** Ücretsiz kullanım; ücretli API çağrısı, otomatik kredi yükleme veya ücretli yedek sağlayıcı yok.

Bu not, OpenAI Platform'da gösterilen Codex, Responses API, Agents API, GPT-Live, model yükseltme, API optimizasyonu ve prompt caching seçeneklerini Hafize'nin mevcut mimarisiyle karşılaştırır.

## Mevcut Hafize mimarisi

Depodaki mevcut uygulamada zaten:

- Hafize'nin kendi ajan döngüsü ve araç çağırma sistemi,
- uzman ajanlara devir ve çok adımlı görev yürütme,
- görev yaşam döngüsü, kontrol noktaları ve devam ettirme,
- Groq/NVIDIA model yolları ve yerel Ollama/NIM seçeneği,
- model yönlendirme, kota/devre kesici ve sağlayıcı hata geri dönüşü,
- ses, tarayıcı ve MCP/connector tabanlı yetenekler

bulunur. Bu nedenle yeni bir ajan altyapısını doğrudan eklemek yerine mevcut sistemleri geliştirmek daha düşük risklidir.

## Karar tablosu

| Platform özelliği | Hafize açısından değer | Karar |
|---|---|---|
| Codex App / CLI | Depoyu anlayıp kod değişikliği, test ve PR hazırlama | **Şimdi benimsendi:** kök `AGENTS.md` Codex'e kalıcı depo talimatı verir. Üretim uygulamasına API çağrısı veya bağımlılık eklemez. |
| Chat Completions — GPT-6 Luna | Mevcut chat/tool response sözleşmesiyle uyumlu son çare metin modeli | **Kodda son sağlayıcı yedeği olarak eklendi:** yalnız önceki ücretsiz sağlayıcılar başarısızsa ve doğrulanmış promosyon kredisi varsa. Varsayılan kapalı; şu an $0.00 bakiye ile hiçbir istek göndermez. |
| Responses API | Model, araç ve çok modlu istekler için yeni birleşik API | **Etkin değil:** Hafize'nin mevcut Chat Completions sözleşmesi için gerekmez; ücretli API kullanımına dönüşebileceği için kullanılmıyor. |
| Agents API | OpenAI'nin yönettiği Codex çalışma ortamıyla oturum, orkestrasyon, bağlam sıkıştırma ve kurtarma | **Şimdilik benimsenmedi:** model ve araç kullanımı ücretlidir; mevcut Hafize orkestrasyonuyla önemli ölçüde örtüşür ve harici bir çalışma zamanı bağımlılığı yaratır. |
| OpenAI Agents SDK | TypeScript içinde ajan döngüsü, araç, devir ve guardrail bileşenleri | **Şimdilik benimsenmedi:** mevcut ajan/araç/delegasyon katmanını ikinci kez kurar. Somut bir boşluk ölçülmeden yeni bağımlılık eklenmemeli. |
| GPT-Live / Realtime | Düşük gecikmeli, çift yönlü ses | **Şimdilik etkin değil:** API tabanlı kullanım ücretlidir. Mevcut Hafize ses akışı geliştirilmeli; fiziksel cihaz ve uçtan uca gecikme ölçülmeli. |
| En yeni modele yükseltme | Kalite, hız ve araç başarımını artırma ihtimali | **Yalnız eval ile:** model adı veya pazarlama iddiası tek başına yeterli değildir. |
| API uygulamasını optimize etme | İstem, gecikme, maliyet ve hata oranı iyileştirme | **Şimdi uygulanabilir yöntem:** mevcut Groq/NVIDIA ölçümleri korunur; OpenAI yedeği yalnızca ücretsiz promosyon kredisi kapısından geçerse denenir. |
| Prompt caching | Tekrarlanan sabit istem önekinde gecikme ve giriş token maliyetini düşürme | **Genel istem tasarım ilkesi olarak benimsenebilir:** sabit yönergeler/araç şemaları başta, dinamik kullanıcı bağlamı sonda; geçmişi mümkün olduğunca eklemeli biçimde koru. OpenAI'ye özgü alanlar diğer sağlayıcılara gönderilmemeli. |

## Ücretsiz promosyon kredisiyle OpenAI son çare yedeği

Hafize'nin mevcut sırası değiştirilmeden korunur: ayrılmış GPU → OpenRouter'ın sıfır fiyat kısıtlı modeli → Groq → NVIDIA model zinciri. Bunların hiçbiri uygun yanıt veremezse, yalnızca düz metin sohbet ve izin verilen metin tabanlı araç turları için `gpt-6-luna` Chat Completions yedeği denenir. Model, NVIDIA `HAFIZE_MODEL_CHAIN` listesine eklenmez; farklı sağlayıcı ve endpoint kullandığı için uygulama seviyesindeki son sağlayıcı adımıdır.

OpenAI'nin resmî model sayfasında GPT-6 Luna için standart fiyat girişte 1 milyon token başına 0,10 USD, çıkışta 0,50 USD olarak listelenir; bu model ücretsiz API modeli değildir. Chat Completions araç çağrılarında `reasoning_effort: none` gerekir. Bu nedenle Hafize yalnızca harici hesapta gerçekten mevcut, süresi dolmamış promosyon kredisiyle çağrı yapabilir. [Model ve API desteği](https://developers.openai.com/api/docs/models/gpt-6-luna).

**Şu an etkin değil.** Önceki hesap denetiminde API bakiyesi $0,00 görünüyordu. API anahtarının Render'da bulunması yeterli değildir. Aktif promosyon kredisi olmadan çağrı yapılmaz; mevcut sağlayıcılar başarısızsa Hafize ücretli rotaya geçmek yerine hatayı/erişilemeyen sağlayıcı durumunu döndürür.

Açılması için OpenAI faturalandırma panelinde bağımsız olarak doğrulanması gerekenler: (1) aktif ve süreli promosyon kredisi, (2) API ödeme yöntemi bulunmaması, (3) satın alınmış kredi bakiyesinin sıfır olması, (4) faturalı/pay-as-you-go billing bulunmaması, (5) Auto Recharge'ın kapalı olması. Kod bu hesap durumlarını OpenAI'dan okuyamaz; ilgili Render değişkenleri operatörün açık teyit beyanlarıdır. Bunlardan biri doğrulanamıyorsa değişkenler kapalı kalır.

Sunucu tarafındaki korumalar: anahtar tek başına etkinleştirmez; promosyon tutarı pozitif ve bitiş tarihi gelecekte olmalıdır; yerel bütçe en fazla 1 USD ile sınırlandırılır ve maliyet hesabı yayımlanmış standart token fiyatlarının 10 katıyla rezerve edilir; günlük deneme varsayılan 5, çıktı en fazla 1.024 token'dır. Kredi bitti yanıtı `credit_balance_exhausted` alınırsa sağlayıcı devre dışı bırakılır. Ödeme yöntemi, satın alma, Auto Recharge veya başka bir faturalama ayarı kod tarafından değiştirilmez.

Görsel/ses/video istekleri, Gmail/Canva/connector/hafıza araçları ve credential içeren konuşmalar bu yedeğe gönderilmez. Gerçek API çağrısı testlerde yapılmaz; tüm sınamalar sahte yanıtlarla çalışır. API ve ChatGPT faturalandırmaları ayrıdır; promosyon kredisi tükendiğinde satın alınmış kredi yoksa API isteği `429 credit_balance_exhausted` ile reddedilir, satın alınmış kredi varsa API onu kullanır. [OpenAI kredi koşulları](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

## Codex nasıl kullanılır?

Codex uygulaması veya CLI ile bu Git deposu açıldığında kök `AGENTS.md` talimatları otomatik bağlam olarak kullanılabilir. Codex'e görev verirken:

1. Önce `HAFIZE_RULES.md`, `README.md` ve `HAFIZE_MASTER_PLAN.md` dosyalarını okumasını iste.
2. `main`, son commit'ler, açık PR'lar, mimari ve ilgili testleri incelet.
3. Tek, sınırlı bir iş paketi seçtir.
4. `hafize/codex-*` dalında değişiklik ve test yaptır.
5. PR diff'ini ve CI sonuçlarını incelet; yayın kuralını atlatmasına izin verme.

Codex'in geliştirici aracı olarak kullanılması, Hafize'nin canlı sunucusuna Codex API bağlantısı eklemek anlamına gelmez.

## Prompt caching için uygulanabilir tasarım kuralları

Prompt caching bir ücretsiz kullanım planı değildir. Uygun modellerde ön ekin tekrar kullanılması giriş tokenlarının fiyatını düşürebilir; önbellek yazımı ve okumaları da sağlayıcı fiyatlandırmasına tabidir.

Sağlayıcıdan bağımsız, güvenli istem hazırlama kuralları:

- Değişmeyen sistem/geliştirici yönergelerini ve statik araç tanımlarını öne koy.
- Kullanıcı adı, saat, anlık durum, bellek sonuçları ve istek özelindeki metinleri sabit ön ekin sonrasına koy.
- Çok turlu konuşmalarda mümkün olduğunca önceki mesaj ve araç sonuçlarını aynen koruyup yeni mesajları ekle.
- Sıkıştırma/özetleme gerektiğinde cache isabetinin düşebileceğini kabul et; daha kısa bağlamın toplam maliyet ve gecikmeye etkisini ayrıca ölç.
- Yalnız sağlayıcı gerçek cache kullanım sayaçları döndürüyorsa hit rate göster. Sayaç yoksa tahminî oran yayımlama.
- OpenAI'ye özgü `prompt_cache_key`, `prompt_cache_options` veya benzeri alanları OpenAI dışı uç noktalara gönderme.

## Diğer OpenAI API özellikleri için zorunlu kapılar

Promosyon kredili son çare Chat Completions adaptörü dışındaki ücretli özellikler mevcut sıfır maliyet politikasında etkinleştirilmez. İleride ayrı değerlendirme izni verilirse:

1. Ücretli model, araç, web arama, sandbox ve ses kullanımının tamamı için yazılı bütçe ve harcama sınırı belirle.
2. Ayrı sağlayıcı adaptörü kullan; varsayılan kapalı ve kod seviyesinde kill switch olsun.
3. Varsayılan yönlendirme Groq/NVIDIA/yerel ücretsiz sağlayıcılarda kalsın; ücretsiz rota yoksa ücretli rotaya otomatik geçme.
4. API anahtarını yalnız sunucu secret store içinde, en az yetkiyle tut.
5. Model allowlist'i, istek/token sınırları, zaman aşımı ve günlük/aylık iç bütçe uygula.
6. Türkçe kalite, araç çağrısı, yanıt gecikmesi, hata, token ve gerçek maliyet ölçümlerini gölge/simülasyon testleriyle doğrula.
7. Veri saklama, bölge, silme, oturum devamlılığı ve üçüncü taraf araçlara veri aktarımı koşullarını incele.
8. Küçük canary ve geri alma planı olmadan canlıya alma.

## Resmî belgeler

- Codex ve `AGENTS.md`: https://developers.openai.com/cookbook/examples/gpt-5/codex_prompting_guide
- Codex geliştirme iş akışları: https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex
- Responses API'ye geçiş: https://developers.openai.com/api/docs/guides/migrate-to-responses
- Agents API genel bakış ve fiyatlandırma: https://developers.openai.com/api/docs/guides/agents-api/overview
- Agents API hızlı başlangıç: https://developers.openai.com/api/docs/guides/agents-api/quickstart
- Prompt caching: https://developers.openai.com/api/docs/guides/prompt-caching
- Agents SDK for TypeScript: https://openai.github.io/openai-agents-js/

Bu belge, OpenAI son çare adaptörünün kodda bulunduğunu ancak gerçek promosyon kredisi doğrulanana kadar kapalı kaldığını kaydeder. Kodun merge edilmesi veya Render'da API anahtarının bulunması canlı bir OpenAI çağrısı yapıldığı anlamına gelmez.
