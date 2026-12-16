# Türkçe niyet anlama ölçümü

`lib/request-understanding.ts` tek bir Türkçe isteği bağlamıyla birlikte okur: birden fazla istek,
önceki konuşmaya gönderme, eksik bilgi, kalıcı tercih, kullanıcının önceki kararlarıyla çelişki,
araç bulunmaması ve görevin gerektirdiği çalışma biçimi (hızlı, standart, derin, araştırma, çok adımlı).
Deterministiktir; model çağrısı yapmaz, kota tüketmez. CI'da `lib/request-understanding.test.ts` ile çalışır.

| Küme | Rol (`splits.json`) | Senaryo | Nasıl yazıldı |
| --- | --- | --- | --- |
| `tr-acceptance.json` | eğitim | 116 | Kurallar bu küme görülerek geliştirildi |
| `tr-holdout.json` | eğitim | 44 | İlk ayrı küme; hataları düzeltildiği için artık eğitim |
| `tr-holdout-2.json` | geliştirme | 44 | 34/44 ölçüldü, 10 hata kök nedenine göre (örneğe özel değil) giderildi |
| `tr-holdout-3.json` | geliştirme | 102 | 11 zor alan × 9 + 3 araç; hiçbir kural değişmeden önce ölçüldü (69/102) |
| `tr-holdout-4.json` | **bağımsız test** | 58 | Yeni kurallar yazıldıktan sonra yazıldı, bir kez ölçüldü, kurallar ona göre değiştirilmedi |

Toplam **364 senaryo**. Regresyon kümesi eğitim ve geliştirme kümelerinin hepsidir. Test kümesindeki hiçbir cümle
eğitim veya geliştirme kümesinde yer alamaz; `lib/request-understanding.test.ts` bunu denetler.
Ölçmek için: `node scripts/intent-score.mjs` (kaçırılanları gizlemek için `SHOW_MISSES=0`).

Zor alanlar: yazım hatası, Türkçe karakter eksik, konuşma dili, eksik cümle, dolaylı istek, çoklu niyet,
önceki mesaja gönderme, zamir, argo, Türkçe-İngilizce karışık, bağlamdan çıkarım.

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

## Genelleme turu (16 Aralık 2026, akşam)

Örneğe özel kural yazılmadı. Okuyucu üç katmana ayrıldı:
1. **Normalleştirme** (`lib/turkish-normalize.ts`): Türkçe harfleri katlar, İngilizce ve karışık kelimeleri
   (weather, reminder, research, email…) Türkçe karşılığına çevirir, "meyil/imeyl" gibi okunuşa göre yazımları,
   "-iyo" konuşma eklerini, "-sana/-sene" emir kipini ve bitişik soru ekini düzeltir. Yazım düzeltme
   (Damerau uzaklığı, ilk harf sabit, korunan kelimeler listesi) yalnızca düz okuma hiçbir araç niyeti
   bulamadığında devreye girer; böylece doğru kelimeler bozulmaz.
2. **Kavram kuralları** (`lib/intent-classifier.ts`): tek tek cümleler yerine anlam kümeleri; örneğin hava için
   "üşümek, terlemek, ayaz, denize girmek, dışarıdaki etkinliği iptal etmek", hatırlatıcı için "aklıma getir,
   unutursam", cihaz için "beni kaldır, uyuyakalmak, ekran gözümü yakıyor".
3. **Benzerlik** (`lib/intent-similarity.ts`): kurallar hiçbir şey bulamazsa yalnızca eğitim kümesinden üretilen
   64 örneğe en yakın üç komşuya bakılır. Bu okuma `belirsiz` olarak işaretlenir.

Belirsiz okumalarda ek model çağrısı yapılmaz: tur bütün araçları ve tam araç turu bütçesini korur, kararı zaten
çalışan ana model verir. Basit isteklerde ek API tüketimi olmaz; belirsizlik sayısı gözlemlenebilirlik özetine
(`requestUnderstanding.uncertain`) yazılır.

| Küme | Önce | Sonra |
| --- | --- | --- |
| Kabul (eğitim) | 116 / 116 | 116 / 116 |
| İlk ayrı (eğitim) | 44 / 44 | 44 / 44 |
| İkinci ayrı (geliştirme) | 34 / 44 | 44 / 44 |
| Üçüncü ayrı (geliştirme) | 69 / 102 (%67,6) | 101 / 102 |
| **Dördüncü ayrı, bağımsız test, tek ölçüm** | — | **42 / 58 (%72,4)** |

Dürüstlük notu: üçüncü kümenin "sonra" sonucu iyimserdir, çünkü kavram kuralları yazılırken o kümenin kaçırılanları
görüldü; bu yüzden geliştirme kümesi sayıldı. Gerçek genelleme ölçüsü bağımsız test kümesidir: **%72,4**, %95
hedefinin altında. Test kümesinde en zayıf alanlar dolaylı istek (0/5), bağlamdan çıkarım (0/5) ve önceki mesaja
gönderme (1/5). Kural tabanlı okuyucunun sınırı burada görünüyor; bu alanlar belirsiz okumaya düşüp ana modele
bırakılıyor. Test bu kümede 42/58'in altına düşmeyi engeller; kurallar bu kümeye göre ayarlanmayacak.

## Ne değildir

Bu ölçüm modelin cevabının doğruluğunu ölçmez; yalnızca Hafize'nin isteği nasıl okuduğunu ölçer. Sonuç şu an
gözlemlenebilirlik özetine (`/api/observability/summary`, `requestUnderstanding`) yazılır. Ayrıca selamlaşmada araç
listesinin gönderilip gönderilmeyeceğini (#1570) ve turun araç turu bütçesini (#1576) belirler; araç seçimini modele bırakır. Gerçek model çağrısıyla cevap ölçümü `scripts/eval.mjs` ile ayrıca yapılır.

## Çalışma biçiminin ilk gerçek kullanımı

Yalnızca emin olunan bir selamlaşma veya teşekkür (önceki tura gönderme yok, tercih yok) araç listesi olmadan
modele gönderilir. Önceden "Merhaba" bile 44 araç tanımıyla 67 KB'lık bir istekti; şimdi 35 KB'tır ve araç turu
başlatılamaz. Emin olunmayan her okuma araçları korur. Kanıt: `scripts/test-light-turn.mjs`.
