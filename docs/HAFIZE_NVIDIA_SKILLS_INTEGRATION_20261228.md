# Hafize — NVIDIA Agent Skills uyarlama ve RAG değerlendirmesi

**Tarih:** 28 Aralık 2026  
**Kapsam:** İlk uygulama paketi — yerel, sentetik Türkçe retrieval değerlendirmesi  
**Durum:** PR kapsamı; bu doküman tek başına hiçbir NVIDIA servisini canlıda etkinleştirmez.

## Karar özeti

NVIDIA Agent Skills, çalıştırılabilir bir model veya hazır API entegrasyonu değildir; geliştirici ajanına iş akışı ve uygulama talimatları verir. Bu nedenle becerileri doğrudan Hafize'nin kullanıcıya açık skill registry'sine kopyalamak yerine, her birinin önerdiği yöntemi Hafize'nin gerçek mimarisi ve kaynak sınırlarıyla karşılaştırdık.

Bu pakette uygulanan tek çalışma zamanı değişikliği yoktur. Yeni ve kalıcı bir kalite kapısı eklendi: sentetik Türkçe retrieval golden seti. Var olan encrypted SQLite memory backend, owner scope, dense/sparse hybrid retrieval, model kimliği ayrımı ve fallback davranışı değiştirilmemiştir.

## Beceri bazında uygunluk

| NVIDIA skill | Hafize'deki karşılığı | Karar |
|---|---|---|
| `nemotron-speech` | `public/typed/nim-voice.ts`, `lib/nim-specialists.ts`, mevcut Zerre/Piper ve browser speech yolları | Mevcut adaptör korunur. NIM streaming ASR veya yeni hosted TTS varsayılan yapılmaz: üretim için süreklilik arz eden ücretsiz endpoint kanıtı yok; self-host yolu GPU/NVIDIA AI Enterprise gerektirir. Türkçe ASR ve TTS desteği model bazında ayrı doğrulanmalıdır. |
| `nemotron-voice-agent-builder` | Mevcut browser/ASR → LLM → TTS akışı, VAD, barge-in, ses aşama ölçümü | İyileştirme rehberi olarak kullanılır. Pipecat/LiveKit'e geçiş yapılmaz; mevcut konuşma deneyimi çalışıyor ve yeni framework, servis, bağlantı ve dokümantasyon bağımlılığı getirir. Mobil half-duplex fallback korunur. |
| `nemo-retriever` | Şifreli `document-store`, `document-context` ve ayrı `memory-backend` | CLI/LanceDB tabanlı ikinci bir depo kurulmaz. Önce mevcut şifreli owner-scoped retrieval doğrulanır. Çok kipli belge çıkarımı ayrı ve daha sonra ölçülmüş bir iş paketi olmalıdır. |
| `rag-eval` | `lib/memory-backend.ts` ve bu PR'daki `evals/rag` sentetik golden seti | NVIDIA RAGAS çalıştırıcısı doğrudan uyumlu değil; kendi RAG/ingestor/vector-db endpoint'leri ve NVIDIA API anahtarı gerektiriyor. Aynı amaçtaki retrieval ölçümleri dış API kullanmadan yerel Vitest ile uyarlanmıştır. |
| `nemotron-retrieval-recipes` | Model lab embedding ve reranker sentetik probları, mevcut embedder sözleşmesi | Tarifler GPU/Docker/NIM ve bazı aşamalarda NVIDIA API erişimi gerektiriyor. Bu ortamda recipe pipeline çalıştırılmaz; mevcut sağlayıcı sözleşmesini değiştirmeden ileride test matrisi olarak kullanılabilir. |
| `rag-blueprint` | `docs/RAG_MEMORY_CONTRACT.md`, mevcut memory/document runtime | Docker/Compose veya Kubernetes/Helm ve GPU tabanlı NIM bileşenleri Render Free 512 MB web servisine uygun değil. Mimarisi referans alınabilir; Blueprint deploy edilmez. |
| `nvidia-skill-finder` | Geliştirici araştırma iş akışı | Katalog keşif aracıdır, son kullanıcı runtime özelliği değildir. Hafize'ye kullanıcıya açık bir araç olarak eklenmez. |
| `nemo-rl-session-memory` | Geliştirici oturum/iş devir belgeleri | Yazılım ajanının oturum hafızasına yöneliktir; Hafize'nin kişisel kullanıcı hafızası değildir. Mevcut şifreli kullanıcı hafızasına bağlanmaz ve onu değiştirmez. |

## Bu pakette uygulanan

### Sentetik Türkçe retrieval golden seti

- `evals/rag/turkish-memory-golden-v1.json`: 9 sentetik kayıt ve 9 Türkçe/teknik sorgu. Gerçek kullanıcı hafızası, belge veya konuşma içermez.
- `lib/memory-retrieval-golden.test.ts`: mevcut `createMemoryBackend` üzerinde yalnız bellekte çalışan deterministic test embedding'i kullanır.
- Ölçümler: Recall@5 ve MRR (Mean Reciprocal Rank); beklenen `sourceRef` üzerinden kaynak izlenebilirliği.
- Negatif durumlar: başka sahibin private kaydı, silinen kaynağın tekrar retrieval sonucuna girmemesi, embedder kesintisinde sparse fallback ve corpus'ta bulunmayan soruda boş kanıt.
- API anahtarı, NVIDIA/Groq/OpenAI isteği, harici servis veya yeni paket kullanılmaz.

Golden set bilinçli olarak küçüktür. Üretim kalitesini tek başına kanıtlamaz; mevcut retrieval sözleşmesinin bozulmasını önleyen tekrarlanabilir bir temel sağlar. Daha sonra gerçek kullanıcı verisi yerine anonimleştirilmiş ve açıkça onaylanmış test verileri ayrı bir değerlendirme sürecinde ele alınmalıdır.

## Değiştirilmeyenler

- UI, CSS, HTML, sesli sohbet görünümü ve kullanıcı ayarları.
- ASR, TTS, VAD, AEC, barge-in uygulama kodu ve mobil half-duplex davranışı.
- NVIDIA/Groq/OpenAI API anahtarları, model chain, provider ayarları ve gerçek API kotaları.
- Kullanıcı hafızası, SQLite, encrypted backup, Upstash ayarları ve retention.
- Render servis planı, çevre değişkenleri, deploy ayarları veya altyapı.
- ` .github/workflows/` altındaki iş akışları.

## Bilinen kapsam dışı işler

1. Gerçek Android/iPhone ve hoparlör-mikrofon loopback kabulü bu test ortamında yapılamaz; fiziksel test gerekir.
2. NeMo Retriever ile PDF sayfa/grafik/tablo ekstraksiyonu için mevcut belge parser'ından ayrı bir benchmark gerekir; ağır CLI ve GPU servisleri üretime kurulmadı.
3. NVIDIA RAGAS CLI, Hafize'nin mevcut kendi retrieval API'sine doğrudan bağlanmaz; mevcut endpoint'lere uyarlanmadan çalıştırılamaz.
4. NVIDIA hosted model deneylerinin prototip kotası veya üretim lisansı garanti edilmez. Ücretsiz ve production-use koşulları belgelenmedikçe otomatik yönlendirme yapılmaz.

## Tekrarlanabilir test

```bash
npx vitest run lib/memory-retrieval-golden.test.ts
```

Test yalnız sentetik fixture ve in-memory SQLite kullanır. Recall@5/MRR burada retrieval sıralamasını ölçer; LLM cevap doğruluğu, OCR kalitesi, gerçek ses gecikmesi veya fiziksel akustik kalitesi hakkında iddia değildir.
