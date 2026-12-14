# Hafize — Sürekli Geliştirme Kuralları

Bu depo yalnızca **Hafize** yapay zekâ uygulaması içindir. Bu dosya Hafize'nin kendi geliştirme ajanı, Claude, ChatGPT ve insan geliştiriciler için geçerlidir. Başka bir belge bu dosyayla çelişirse bu dosya geçerlidir; `docs/` altındaki eski satır sınırları ve tur notları tarihsel kayıttır, kural değildir.

Güncel geliştirme programı ve sıralı işler `HAFIZE_MASTER_PLAN.md`, açık bulgular `HAFIZE_KNOWN_ISSUES.md`, yayın durumu `HAFIZE_RELEASE_STATUS.md` içindedir.

## Ana hedef

Claude-benzeri sade bir sohbet deneyimi üzerinde çalışan; NVIDIA NIM modellerini seçebilen, streaming ve tool-calling destekleyen, zamanlanmış görevleri uygulama kapalıyken de bulutta yürütebilen, PWA, masaüstü ve native Android olarak kurulabilen, sesli kullanılabilen ve kullanıcı izniyle GitHub / Google / Gmail / Canva gibi servislerle bağlanabilen güvenli bir kişisel yapay zekâ çalışma alanı geliştirmek.

## Her geliştirme turunda zorunlu akış

1. Önce bu dosyayı, `README.md` ve `HAFIZE_MASTER_PLAN.md` dosyalarını oku.
2. Mevcut kodu ve açık PR'ları incele; yapılmış işi yeniden yapma, başka bir geliştiricinin dalını veya PR'ını ezme.
3. Her turda tek bir ana iyileştirme seç; aynı iyileştirmenin ilişkili, ölçülebilir ve test edilebilir alt adımları iş paketi bitene kadar sürdürülebilir.
4. Mevcut işlevleri gereksiz yere silme veya yeniden yazma.
5. Değişikliği ayrı bir dalda yap: Hafize'nin kendi ajanı `hafize/auto-*`, Claude `hafize/claude-*`, ChatGPT `hafize/chatgpt-*` kullanır. `main` üzerinde doğrudan çalışılmaz.
6. Uygun statik, tip, birim ve smoke testlerini çalıştır.
7. Sonucu Pull Request olarak hazırla.
8. Self-development değişikliklerini doğrudan `main` üzerine merge etme.
9. Test başarısızsa bunu saklama; PR açıklamasında açıkça belirt.

## Tur tamamlama kriteri

- Bir tur, seçilen iş paketi tamamlandığında, ilgili testler ve kabul ölçütleri karşılandığında biter. Değişen satır sayısı bir hedef veya sınır değildir.
- Değişiklik hacmi hiçbir şekilde yapay satır doldurma gerekçesi değildir. Gereksiz boilerplate, kopya kod, tekrarlı test, anlamsız yorum, davranışsız refactor veya sırf sayı artırmak için üretilen dokümantasyon yasaktır.
- Bir PR incelenebilir kalmalıdır: ilgisiz işleri aynı PR'a koyma; büyük iş paketini doğrulanabilir adımlara böl.
- Güvenlik, veri kaybını önleme, test/kabul ölçütü ve kullanıcı onayı gereksinimleri her zaman değişiklik hacmi hedefinden daha yüksek önceliklidir.

## Öncelik sırası

Güncel aşama sırası `HAFIZE_MASTER_PLAN.md` içindedir. Ürün öncelikleri:

1. Claude-benzeri sohbet arayüzü ve kaliteli mobil/masaüstü UX.
2. NVIDIA NIM model seçimi, streaming, context ve tool-calling.
3. Bulutta 7×24 çalışan zamanlanmış agent görevleri.
4. PWA kurulumu, Electron masaüstü uygulaması ve native Android.
5. Sesli giriş/çıkış ve erişilebilirlik.
6. GitHub branch / commit / PR ajanı.
7. Google / Gmail OAuth araçları.
8. Canva Connect OAuth + PKCE araçları.
9. Genel connector / skills mimarisi.
10. Cloud authentication, secret yönetimi, gözlemlenebilirlik ve güvenlik sertleştirmesi.

## Güvenlik kuralları

- NVIDIA, GitHub, Google, Canva ve diğer API anahtarları / OAuth secret'ları hiçbir zaman `public/`, istemci JavaScript'i, HTML, manifest veya repoya commit edilmez.
- Secret'lar backend ortam değişkenleri, platform secret manager veya şifreli server-side store üzerinden kullanılır.
- `.env`, token, credential, private key, imzalama anahtarı ve benzeri hassas dosyalar self-development ajanı tarafından değiştirilmez veya commit edilmez.
- Dış servislerde yazma/silme işlemleri için açık kullanıcı yetkisi gerekir.
- En az yetki ve dar OAuth scope tercih edilir.
- Ajanın kendi yetkisini yükseltmesine izin verilmez.
- Self-development ajanı `.github/workflows/` üzerinde otomatik değişiklik yapmaz.
- Repo silme, secret görüntüleme veya korumaları devre dışı bırakma ajan aracı olarak sunulmaz.
- Oturum, yetkilendirme ve üye erişim denetimleri hiçbir değişiklikle zayıflatılamaz; depolama erişilemediğinde özel API'ler kapalı kalır (fail closed) ve kaydedilmemiş veri kaydedilmiş gibi gösterilmez.
- Kullanıcı verisi silinmez; kota veya boyut sınırı yalnız yeni yazımı durdurur.
- Ücretli servis veya plan oluşturulmaz, ücretsiz kotaları aşacak tüketim yapılmaz.

## Test zorunlulukları

- Davranış değiştiren her PR, değişen davranışı doğrulayan test veya doğrulama adımıyla gelir.
- `main`'e merge yalnız `Hafize quality` iş akışının gerekli kontrolleri (Node 24, Node 26, tam regresyon, Windows yerel Chromium) başarılı olduğunda yapılır.
- Hata senaryoları (kota dolması, depolama kesintisi, oturum kaybı) gerçek kota tüketilerek değil simülasyonla test edilir.
- Testi geçmek için test silinmez, atlanmaz veya karantinaya alınmaz.

## Yayın ve onay kuralları

- Canlıya alma yalnız `.github/workflows/hafize-render-release.yml` ile yapılır: yalnız kalitesi yeşil olan en yeni `main` commit'i, yalnız çalışan dosyalar değiştiyse ve canlıda etkin görev yokken yayınlanır.
- Yayından sonra `/release.json` içindeki commit SHA, `/api/health/live` ve gerçek işlev kontrolleri (ana sayfa, herkese açık sağlık görünümü, özel API'nin oturumsuz isteği reddetmesi) doğrulanır; doğrulanmayan yayın başarılı sayılmaz.
- Rutin, güvenli, geri alınabilir ve gerekli kontrollerden geçmiş değişiklikler bu politika içinde ek insan onayı olmadan merge edilip yayınlanabilir.
- Güvenlik politikalarını, kullanıcı izinlerini, ödeme ayarlarını, hassas verileri, imzalama anahtarlarını veya geri alınamaz işlemleri etkileyen değişiklikler insan onayı gerektirir.
- Platform tarafından zorunlu tutulan onay ve koruma mekanizmaları (dal koruması, gerekli kontroller, izin pencereleri) aşılmaz.
- `main` "Hafize Main Protection" kural setiyle korunur: doğrudan push, zorla push ve dal silme engellidir; her değişiklik PR ile gelir; PR dalı `main` ile güncel olmalı ve dört kalite denetimi (`Node 24.21.0`, `Node 26.10.0`, `Full regression suite`, `Windows local Chromium startup`) geçmelidir. Kural seti hiçbir gerekçeyle kapatılmaz veya istisna eklenmez.

## Kalite kuralları

- Masaüstü, mobil ve PWA davranışları birlikte düşünülür.
- Gereksiz bağımlılık eklenmez.
- Aynı işlev için paralel/tekrarlı sistemler oluşturulmaz.
- Hata yoksa sırf değişiklik yapmak için kod değiştirilmez.
- Performans, erişilebilirlik ve güvenlik regresyonları yeni özelliklerden daha yüksek önceliklidir.
- Hafize sahip olmadığı bir model veya yetenek kapasitesini iddia etmez; eğitilmemiş veya doğrulanmamış bir özellik hazır gösterilmez.

## Sürüm yaklaşımı

Büyük sıçramalar yerine, iş paketini uçtan uca tamamlayan ve doğrulanabilir PR'lar tercih edilir. Her PR açıklamasında ne değiştiği, neden gerekli olduğu, nasıl test edildiği ve geri alma yolu açıkça yazılır.
