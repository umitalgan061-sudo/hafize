# Hafize alıştırma asistanı
Hafize sohbetinde Alıştırma düğmesi mevcut ekran görüntüsü seçicisini ve sohbet akışını kullanır. Yalnız kullanıcı tarafından seçilen görüntü, kullanıcı Gönder dediğinde mevcut paylaşım mekanizmasıyla işlenir. Önizlemede üç sağ tıklama taslağı hazırlar; sistem genelinde dinleme veya otomatik gönderme/tıklama yoktur. Açık sohbet taslağı korunur.

Yerel Windows uygulaması tools/question-practice altında sabit v1.0 kaynaklarıyla bulunur. Türkçe/İngilizce Tesseract OCR, Ollama modeli, görüntü önizlemesi ve öneri işaretleme için bu uygulamanın README.md kurulumunu izle. Hafize web arayüzü bu yerel süreci otomatik başlatmaz veya USB üzerinde çalıştırmaz. Web modu mevcut Hafize modelini, Windows modu yerel Ollama'yı kullanır. Model yanılabilir; sonuçları kontrol edin.

Testler:
- node --test tests/question-practice.test.mjs
- cd tools/question-practice && python -m unittest discover -s tests -v

Windows gerçek OCR/model/GUI testi ve web ekran paylaşımı E2E testi ayrıca yapılmalıdır.
