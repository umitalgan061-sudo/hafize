# Türkçe niyet anlama ölçümü

`lib/request-understanding.ts` tek bir Türkçe isteği bağlamıyla birlikte okur: birden fazla istek,
önceki konuşmaya gönderme, eksik bilgi, kalıcı tercih, kullanıcının önceki kararlarıyla çelişki,
araç bulunmaması ve görevin gerektirdiği çalışma biçimi (hızlı, standart, derin, araştırma, çok adımlı).
Deterministiktir; model çağrısı yapmaz, kota tüketmez. CI'da `lib/request-understanding.test.ts` ile çalışır.

| Küme | Senaryo | Nasıl yazıldı |
| --- | --- | --- |
| `tr-holdout-2.json` | 44 (her alandan 4) | 16 Aralık'ta kurallar yazıldıktan sonra yazıldı; ilk ölçümden önce kurallara göre düzenlenmedi |
| `tr-acceptance.json` | 116 (10 alan × 11 + 6 araç) | Kurallar değiştirilmeden önce yazıldı; kurallar bu küme görülerek geliştirildi, yani eğitim kümesidir |
| `tr-holdout.json` | 44 (her alandan 4) | Kurallar geliştirildikten sonra, kurallara bakılmadan yazıldı |

## Ölçümler (16 Aralık 2026)

| Ölçüm | Sonuç |
| --- | --- |
| Eski sınıflandırıcı (`classifyIntent`), kabul kümesinde beklenen niyeti bulma | 46 / 101 |
| Yeni çözümleyici, kabul kümesi | 116 / 116 (16 Aralık, iki bilinen hata giderildi) |
| Yeni çözümleyici, ayrı küme, **ilk çalıştırma** (genelleme ölçüsü) | **37 / 44 (%84)** |
| Yeni çözümleyici, ayrı küme, hatalardan sonra | 44 / 44 (artık eğitim kümesi sayılır) |
| Yeni çözümleyici, **ikinci ayrı küme, ilk çalıştırma** | **34 / 44 (%77)** |

İlk çalıştırmada en zayıf alan dolaylı anlatımdı (0/4): "kaldır beni", "buz tutar mı", "aklımda olsun",
"kaç lira oldu". Kural tabanlı bir okuyucunun sınırı budur. Bir sonraki turda kurallara bakılmadan yeni bir
ayrı küme yazılıp ilk çalıştırma sonucu bu tabloya eklenmelidir.

İkinci ayrı kümenin ilk çalıştırmasında kaçırılanlar (düzeltilmedi, küme ayrı kalsın diye):
- Yazım hatası ağır mesajlar: "yarn istanbulda yamur yaicakmi", "son meyillerime bakarmısın", "sabah 6ya alarim kur".
- Dolaylı anlatım: "ince ceketle çıksam üşür müyüm", "gece ayaz olur mu", "aklında dursun", "iftara ... yarım saat önce uyar".
- Bağlam: "ilk sonucu aç" araştırmadan sonra cihaz işlemi sanılıyor; "bir sonraki adıma geç" ve "aynı hata yine çıktı" önceki işe gönderme olarak okunmuyor.

Test bu kümede 34/44'ün altına düşmeyi engeller; kurallar bu kümeye göre ayarlanmadı. Bu hatalar düzeltildiğinde
küme eğitim kümesi sayılacak ve yeni bir ayrı küme yazılacak.

## Ne değildir

Bu ölçüm modelin cevabının doğruluğunu ölçmez; yalnızca Hafize'nin isteği nasıl okuduğunu ölçer. Sonuç şu an
gözlemlenebilirlik özetine (`/api/observability/summary`, `requestUnderstanding`) yazılır. Ayrıca selamlaşmada araç
listesinin gönderilip gönderilmeyeceğini (#1570) ve turun araç turu bütçesini (#1576) belirler; araç seçimini modele bırakır. Gerçek model çağrısıyla cevap ölçümü `scripts/eval.mjs` ile ayrıca yapılır.

## Çalışma biçiminin ilk gerçek kullanımı

Yalnızca emin olunan bir selamlaşma veya teşekkür (önceki tura gönderme yok, tercih yok) araç listesi olmadan
modele gönderilir. Önceden "Merhaba" bile 44 araç tanımıyla 67 KB'lık bir istekti; şimdi 35 KB'tır ve araç turu
başlatılamaz. Emin olunmayan her okuma araçları korur. Kanıt: `scripts/test-light-turn.mjs`.
