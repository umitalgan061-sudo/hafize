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
| Responses API | Model, araç ve çok modlu istekler için yeni birleşik API | **Şimdilik etkin değil:** ücretli API kullanımı oluşturur; mevcut sağlayıcı zinciri korunur. |
| Agents API | OpenAI'nin yönettiği Codex çalışma ortamıyla oturum, orkestrasyon, bağlam sıkıştırma ve kurtarma | **Şimdilik benimsenmedi:** model ve araç kullanımı ücretlidir; mevcut Hafize orkestrasyonuyla önemli ölçüde örtüşür ve harici bir çalışma zamanı bağımlılığı yaratır. |
| OpenAI Agents SDK | TypeScript içinde ajan döngüsü, araç, devir ve guardrail bileşenleri | **Şimdilik benimsenmedi:** mevcut ajan/araç/delegasyon katmanını ikinci kez kurar. Somut bir boşluk ölçülmeden yeni bağımlılık eklenmemeli. |
| GPT-Live / Realtime | Düşük gecikmeli, çift yönlü ses | **Şimdilik etkin değil:** API tabanlı kullanım ücretlidir. Mevcut Hafize ses akışı geliştirilmeli; fiziksel cihaz ve uçtan uca gecikme ölçülmeli. |
| En yeni modele yükseltme | Kalite, hız ve araç başarımını artırma ihtimali | **Yalnız eval ile:** model adı veya pazarlama iddiası tek başına yeterli değildir. |
| API uygulamasını optimize etme | İstem, gecikme, maliyet ve hata oranı iyileştirme | **Şimdi uygulanabilir yöntem:** mevcut Groq/NVIDIA değerlendirme havuzları ve ölçümleri kullanılmalı; ücretli API isteği gönderilmemeli. |
| Prompt caching | Tekrarlanan sabit istem önekinde gecikme ve giriş token maliyetini düşürme | **Genel istem tasarım ilkesi olarak benimsenebilir:** sabit yönergeler/araç şemaları başta, dinamik kullanıcı bağlamı sonda; geçmişi mümkün olduğunca eklemeli biçimde koru. OpenAI'ye özgü alanlar diğer sağlayıcılara gönderilmemeli. |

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

## Gelecekte OpenAI API değerlendirmesi için zorunlu kapılar

Sahip sıfır maliyet politikasını açıkça değiştirmedikçe bu kapılar açılmaz. İleride değerlendirme izni verilirse:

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

Bu not bir entegrasyon veya canlı API testi yapıldığını iddia etmez. Bugünkü değişiklik yalnızca Codex'in Hafize deposuyla güvenli ve doğru çalışmasını sağlayan geliştirme talimatlarını ekler; ücretli API özellikleri kapalı kalır.
