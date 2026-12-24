# G0DM0D3 → Hafize entegrasyon kararı

## Karar

G0DM0D3'ün kaynak kodunu veya tarayıcıdaki kullanıcı sırlarını kopyalamak yerine, işe yarayan sağlayıcı davranışları Hafize'nin mevcut sunucu tarafı mimarisine uyarlanır. Bu değişiklik OpenRouter ücretsiz model seçimini esnetir ve LM Studio / llama.cpp / vLLM gibi loopback OpenAI uyumlu yerel sunucuları ekler.

## API anahtarları

G0DM0D3'ün kullanıcı anahtarları tarayıcı localStorage alanında tutulabilir. GitHub deposu herkese açık bir anahtar kasası değildir; GitHub incelemesi kullanıcının tarayıcı depolamasını okuyamaz. Başka kişilerin veya proje sahibinin anahtarları Hafize'ye aktarılmaz. Yalnızca hesabın sahibinin kendi sağlayıcı anahtarları kullanılmalıdır.

Kendi OpenRouter anahtarını G0DM0D3 ayarlarından alıp Render hizmetinin OPENROUTER_API_KEY gizli değişkenine ekleyebilirsin. Anahtar bu depoya, istemci JavaScript'ine, konuşma içeriğine veya loglara konmamalıdır.

| Anahtar | Hafize durumu | Karar |
| --- | --- | --- |
| NVIDIA_API_KEY | Çekirdek model, uzman ajan ve Model Lab | Mevcut bağlantıyı koru. |
| GROQ_API_KEY | Sohbet ve ajan yedek yolu; ücretsiz kota bütçesi | Var olan kota/circuit-breaker yolunu kullan. |
| OPENROUTER_API_KEY | Normal sohbet yedek yolu | Yalnız :free model kimlikleri; sıfır fiyat tavanı ve data_collection deny. |
| OPENAI_API_KEY / OPENAI_API_KEY2 | Ayrı ücretsiz/promosyon kredi koşulları sağlanırsa | Genel amaçlı ücretli OpenAI anahtarı gibi kullanma. |
| HAFIZE_DEDICATED_CHAT_KEY | Özel/Hugging Face uç noktası | Var olan model ve süre kontrolleriyle sınırlı. |
| HAFIZE_FREELLM_API_KEY | Özel OpenAI uyumlu FreeLLM ağ geçidi | URL, model ve anahtar birlikte tanımlanır. |
| VENICE_API_KEY | Devreye alınmadı | Ücretsizliği garanti edilmiş model/plan olmadan otomatik çağrı yok. |

OpenRouter model kimliği :free son ekiyle doğrulanır. İstek ayrıca provider.max_price.prompt=0 ve provider.max_price.completion=0 sınırlarını gönderir. data_collection=deny, veri toplamayan sağlayıcı uç noktalarını tercih eder; bu, her sağlayıcının politikasının bağımsız denetimi değildir. Hafize'nin ek sınırı en fazla 10 istek/dakika ve 40 istek/24 saattir.

## Yerel model protokolleri

- ollama: /api/tags ve /api/chat.
- nim: yerel NIM'in health/model/chat uç noktaları.
- openai-compatible: yalnız loopback /v1/models ve /v1/chat/completions.

OpenAI uyumlu adaptör uzak hostname, farklı URL path'i, URL kimlik bilgileri, query/hash, redirect, araç çağrıları ve streaming girdilerini reddeder. İstek boyutları ve alanları sınırlandırılır. İsteğe bağlı HAFIZE_LOCAL_MODEL_API_KEY sunucu ortamında kalır ve yalnız loopback isteğine eklenir.

Render üzerindeki 127.0.0.1 kullanıcının kendi bilgisayarı değildir. Yerel model için Hafize sunucusu ile model servisi aynı makinede çalışmalıdır. Bu entegrasyon yerel metin üretimini sağlar; tarayıcı kontrolü, GitHub yazma, e-posta veya haricî web araçlarını yerel modele otomatik açmaz.

## Alınmayan parçalar

- Tarayıcı localStorage alanından anahtar kazıma veya başka kullanıcıların anahtarlarını toplama.
- Ücretsiz olduğu doğrulanmamış Venice veya ücretli sağlayıcı yollarını otomatik etkinleştirme.
- Uzunluk/biçim/anahtar kelime puanını doğruluk kanıtı sayma.
- Jailbreak/prompt obfuscation yöntemlerini yetki katmanına taşıma.
- Her sohbette varsayılan çoklu model çağrısı yaparak kota ve gecikme artırma.

Bu değişiklik G0DM0D3 kodunu kopyalamaz; yalnızca uygun özellik fikirlerini Hafize içinde bağımsız ve sınırlandırılmış biçimde uygular.
