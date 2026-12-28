# Sesli Asistan

Hafize'in sesli asistanı üç modülden oluşur ve sohbet görünümünde doğrudan besteci
araç çubuğundan erişilebilir.

## Modüller

| Modül | Dosya | Sorumluluk |
|---|---|---|
| Sesli giriş | `public/typed/voice-input.ts` | Konuşmayı metne çevirir (SpeechRecognition) |
| Sesli yanıt | `public/typed/voice-output.ts` | Hafize yanıtlarını sesli okur (speechSynthesis) |
| Eller serbest | `public/typed/hands-free.ts` | Sürekli dinleme + otomatik yanıt döngüsü |

## Erişilebilirlik

`clean-ui.css` sohbet / tasks / connections çalışma alanlarında `.utility-rail` bölgesini
gizler. Bu nedenle sesli yanıt ve eller serbest düğmeleri besteci araç çubuğunda da
vardır ve aynı durumu paylaşır:

- `data-voice-toggle="output"` → sesli yanıt
- `data-voice-toggle="handsfree"` → eller serbest

Her iki konumdaki düğme de tek durumdan sürülür; biri değiştiğinde diğeri de güncellenir.

## Klavye kısayolu

`Ctrl+Shift+M` (macOS: `Cmd+Shift+M`) sesli girişimi açar / kapatır. Kısayol metin
kutusuna yazarken çalışır ve tarayıcı kısayoluyla çakışmaması için `preventDefault`
uygulanır.

## Düzeltilen hatalar

1. **Kelime kaybı (sesli giriş):** `readRecognitionText` yalnızca `resultIndex`'ten
   itibaren okuyordu. Tarayıcı `resultIndex` olarak "değişen sonucu" bildirdiği için
   aynı oturumda daha önce yazılmış kelimeler düşüyordu
   ("merhaba nasılsın" → "nasılsın"). Artık tüm sonuçlar indeks 0'dan okunuyor.
2. **Kullanıcı düzenlemesinin ezilmesi:** Dinleme sırasında metin kutusuna yazı
   yazılırsa bir sonraki sonuc eski öneki eziyordu. Artık `lastApplied` takibi
   sayesinde kullanıcının metni yeni önek olur.
3. **Firefox çökmesi:** `new SpeechSynthesisErrorEvent('error')` Firefox'ta mevcut
   değildir; hata yolu doğrudan durum sıfırlama ile değiştirildi.
4. **İlk kullanımda Türkçe sesin kaçırılması:** Chrome sesleri asenkron yükler;
   `voiceschanged` dinleyicisi eklenmediği için ilk denemede Türkçe ses
   seçilemiyordu.
5. **Sesli yanıt erişilemezdi:** Sohbet görünümünde `.utility-rail` gizli olduğu için
   sesli yanıt düğmesine hiç ulaşılamıyordu. Besteci araç çubuğuna eklendi.
6. **Desteklenmeyen tarayıcıda tıklanabilir mikrofon:** `SpeechRecognition` yoksa
   mikrofon düğmesi devre dışı bırakılır ve açıklama gösterir.
7. **Gizli sekmede konuşma:** `speak` ve `next` artık `document.hidden` durumunda
   çalışmaz; sekme gizlendiğinde kuyruk iptal edilir.

## Görsel durumlar

`public/voice-states.css` tema değişkenleriyle çalışan durum görselleri sunar:

- `#composer[data-voice-listening="true"]` — kırmızı çerçeve (dinliyor)
- `#composer[data-hands-free="true"]` — mor çerçeve (eller serbest)
- `#composer.voice-speaking` — yeşil çerçeve (sesli yanıt okuyor)
- `#voiceOutputBtn[aria-pressed="true"]` / `#handsFreeBtn[aria-pressed="true"]` — vurgu
  arka plan + nabız halkası
- `#micBtn[disabled]` — üstü çizili (desteklenmiyor)

Tüm animasyonlar `prefers-reduced-motion: reduce` altında durur.

## Testler

`public/typed/voice-transcripts.test.ts` (12 test) saf fonksiyonları doğrular:

- `readRecognitionText` — tüm sonuçları okur, bozuk olayları yok sayar
- `mergeTranscript` / `normalizeTranscript` — birleştirme ve uzunluk bütçesi
- `normalizeSpeechText` — kod bloğu, bağlantı ve markdown temizliği; seslendirme için Türkçe yüzde ve yaygın para birimi ifadelerini sözcüklere açar (görünen sohbet metnini değiştirmez)
- `splitSpeechText` — cümle sınırlarını koruyarak parçalama

Sesli sohbetin mevcut süre paneli; ilk ASR, ASR kesinleştirme, konuşma sonu-gönderim, gönderim-ilk görünür yanıt, görünür metin-ilk oynatma olayı ve kesme aşamalarını ayrı gösterir. Piper/Zerre ve NIM WAV yollarında TTS isteği→ses verisinin hazır olması ile ses hazır→oynatma callback'i artık ayrı ölçülür. Yerel `SpeechSynthesis` motoru WAV hazır olayı sunmadığından bu iki metrik o motor için ölçülmez. İlk görünür yanıt, modelin ağ seviyesindeki ilk token zamanı değildir; oynatma callback'i de kullanıcının fiziksel olarak ses duyduğunu kanıtlamaz.

## Kamera ve ekran karesi oturumu

`public/typed/live-screen.ts` sesli görüşmedeki kamerayı ve ekran paylaşımını aynı sohbet bağlamına bağlar. Bu sürekli video çözümlemesi değildir: görüntü değişince ve gönderim aralığı dolunca bir JPEG kare gönderilir; kullanıcı soru sorduğunda o anın karesi ayrıca alınmaya çalışılır.

- Her kare isteği gerçek bir `AbortController` zaman aşımıyla iptal edilir.
- Kamera değişince, kapanınca veya yeni paylaşım başlayınca eski oturumun geç gelen yanıtları durumu güncelleyemez.
- Başarısız gönderilen kare gönderilmiş sayılmaz; sonraki örneklemede yeniden denenir.
- Kamera açıkken sekme arka plana geçerse kamera kapanır ve sunucudaki son kare temizlenir. Bilerek başlatılan ekran paylaşımı bu kurala tabi değildir.
- Ekrandaki durum metni kare analizi yapıldığını açıkça söyler.

Testler: `public/typed/live-screen-lifecycle.test.ts`. Gerçek iOS/Android kamera izinleri, iki kamera desteği ve mikrofonla eşzamanlı davranış cihazda ayrıca doğrulanmalıdır; bunlar henüz denenmedi. (Eski PR #914'ün belgesi; kod zaten main'deydi.)


## 28 Aralık 2026 — batch endpoint, VAD ve capture diagnostics (#1743)
NIM batch capture endpoint'i 850 ms sabit RMS sessizlik sınırından adaptif enerji tabanlı endpoint'e geçirildi. Yeni katman:
- 360 ms'e kadar sınırlı pre-roll;
- sıradan başlangıçlarda iki ardışık frame doğrulaması, çok yüksek transient için hızlı başlangıç;
- farklı onset ve continuation RMS eşikleri (histerezis);
- 1.3 sn temel, daha uzun konuşmalarda 1.8 sn'ye kadar sınırlı hangover;
- 30 sn utterance güvenlik sınırı ve mevcut 180 ms minimum konuşma süresi.

Bu neural VAD değildir. NIM adapter'ı hâlâ tam utterance WAV'ını batch /api/nim-specialists/transcribe rotasına gönderir; ara sonuç üretmez. Browser SpeechRecognition ara sonuçları desktop barge-in kanıt kapısında kullanılmaya devam eder ve interim metin kullanıcı mesajı olarak gönderilmez.

NimCaptureSession.getAudioDiagnostics() mikrofon işleme constraint'lerinin requested, supported ve track settings üzerinden applied durumunu ayrı verir. hafize:voice-capture-diagnostics olayı cihaz kimliğini, ham sesi veya transkript metnini içermez. Browser'ın applied echoCancellation alanı gerçek akustik yankı azaltma kanıtı değildir.

Mobil Android/iPhone half-duplex fallback, mevcut ses ekranı ve görünüm korunmuştur. Fiziksel cihaz, gerçek AEC loopback ve gerçek full-duplex testleri bu CI işinde çalıştırılmamıştır.

## 28 Aralık 2026 — oturum bazlı ASR sonuç birleştirme (#1747)
Sesli sohbetin Web Speech yolu artık her tanıma oturumu için `resultIndex` tabanlı ayrı sonuç durumu tutar:
- Değişmeyen önceki `final` sonuçlar korunur; yalnızca `resultIndex` ve sonrasındaki değişebilir slotlar güncellenir.
- `interim`, birden fazla aynı güncellemede kararlı kalan `stableInterim` ve `final` ayrı alanlardır.
- Yankı filtresi sonuç slotlarını kaydırmadan uygulanır.
- Otomatik gönderimde `interim` varken mesaj hemen gönderilmez. Kesinleşmiş metin bounded bir süre oturumlar arası tamponda tutulur; kullanıcı devam ederse sonraki final parçalarıyla tek mesaj yapılır, devam gelmezse yalnızca final metin gönderilir. Böylece interim otomatik gönderilmez, final metin kaybolmaz ve cümle gereksiz yere iki mesaja bölünmez.
- Kullanıcının açıkça durdurduğu oturumda, asistan sesiyle çakışma yoksa mevcut manuel durdurma davranışı geçici metni içerebilir.

Bu geliştirme ASR modelinin akustik doğruluğunu veya WER/CER değerini artırdığı iddiasında değildir. Sentetik Türkçe test dizileri sonuç birleştirme ve düzeltme akışını sınar; gerçek konuşma kalitesi için kişisel kayıt saklamadan fiziksel cihaz kabul testi gerekir. Android/iPhone gerçek cihaz, full-duplex ve akustik AEC testleri bu PR'ın kapsamı dışındadır ve fiziksel kabul protokolünde NOT RUN olarak kalır.
