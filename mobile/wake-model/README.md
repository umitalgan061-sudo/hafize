# Hey Hafize uyandırma modeli hattı

Bu klasör, "Hey Hafize" uyandırma sözcüğü için izinli verilerle küçük bir model eğitmeye,
ölçmeye ve Android uygulamasının okuyabildiği biçime dönüştürmeye yarar.

**Şu an uygulamada eğitilmiş bir model yok.** Uygulama, kullanıcının kendi kaydettiği
örneklerle çalışan kişisel modeli kullanmaya devam ediyor ve bunu her yerde "ölçülmemiş"
olarak gösteriyor. Aşağıdaki kapıları geçen gerçek bir model olmadan bu durum değişmez.

## Neden kendi küçük modelimiz?

Lisansı açık, Türkçe "Hey Hafize" için hazır bir anahtar sözcük modeli bulunamadı.
Sherpa-ONNX'in açık sözcük dağarcıklı modelleri Çince ve İngilizce için eğitilmiş. Bu
yüzden hat, uygulamanın zaten kullandığı MFCC özelliklerinin üzerine küçük bir sinir ağı
(84 → 32 → 1) eğitiyor. Python tarafındaki MFCC hesabı Kotlin'deki `MfccExtractor` ile
birebir aynıdır ve bu, `wake-golden.txt` test dosyasıyla her Android derlemesinde denetlenir.

## Veri kuralları

Her ses dosyası bir manifest satırıyla gelir (JSON Lines):

```json
{"path": "pos/k01-001.wav", "label": "positive", "speaker": "k01", "consent": true, "consentAt": "2026-12-20", "source": "own-recording"}
```

- Gürültü dışındaki her kayıt için `consent: true` ve `consentAt` zorunludur.
- Kendi kaydımız (`source: own-recording`) değilse `license` alanı zorunludur.
- `speaker` zorunludur. Eğitim ve test konuşmacıya göre ayrılır; bir kişinin sesi iki
  tarafa birden düşmez.
- Kullanıcıların uygulamadaki sesleri bu hatta **hiçbir zaman** kendiliğinden girmez.
- Gürültü kayıtları `label: "noise"` satırlarıyla verilir; izin alanı gerekmez ama kaynak ve lisans yazılmalıdır.
- Ses dosyaları depoya eklenmez. Yalnızca eğitilmiş model ve model kartı PR ile gelir.

`python3 hey_hafize.py check veri.jsonl` eksik izinleri ve dosyaları listeler.

## Komutlar

```bash
pip install numpy
python3 hey_hafize.py check veri.jsonl
python3 hey_hafize.py train veri.jsonl --out cikti/
python3 hey_hafize.py selftest          # sentetik veriyle uçtan uca deneme, her zaman "hazır değil"
python3 -m unittest -q test_hey_hafize
```

`train` sırasıyla şunları yapar: izin denetimi, konuşmacıya göre bölme, 20/10/5 dB gürültü
karıştırma, eğitim, int8 nicemleme, test kümesinde ölçüm ve model kartı. Çıktılar:
`hey-hafize.hkws` (model), `hey-hafize.card` (uygulamanın okuduğu kart) ve
`hey-hafize.card.json` (insanlar için).

## Kapılar

Model ancak şunların hepsini geçerse "hazır" sayılır. Aynı sınırlar uygulamanın içinde
de (`TrainedKeywordGates`) yazılıdır; uygulama kartı kendi sınırlarıyla yeniden denetler.

| Ölçüt | Sınır |
| --- | --- |
| Farklı konuşmacı (olumlu örnek) | en az 20 |
| Test kümesindeki olumlu klip | en az 100 |
| Olumsuz ses (konuşma, TV, gürültü) | en az 5 saat |
| Kaçırma oranı | en çok %10 |
| Yanlış uyanma | saatte en çok 0,5 |

Sentetik veriyle üretilen model kartında `synthetic=true` yazar ve uygulama onu reddeder.

## Model uygulamaya nasıl girer?

1. Kapıları geçen `hey-hafize.hkws` ve `hey-hafize.card`,
   `mobile/android/app/src/main/assets/wake/` klasörüne PR ile eklenir.
2. Android CI derler ve testleri çalıştırır.
3. Uygulama açılışta modelin SHA-256 değerini karttakiyle karşılaştırır, biçimi ve
   kapıları denetler. Herhangi biri tutmazsa modeli kullanmaz ve kişisel modele döner.
4. Uygulama kendi model dosyasını değiştirmez; yeni model yalnızca yeni bir sürümle gelir.

## Fiziksel cihaz denemesi (Ümit için, yaklaşık 45 dakika)

Bu deneme yapılmadan hiçbir model "cihazda doğrulandı" diye işaretlenmez.

1. GitHub'daki son başarılı "Hafize Android" çalışmasından debug APK'yı indirip telefona
   kurun.
2. Uygulamada "Hey Hafize"yi başlatın. Bildirimde dinlemenin açık olduğunu görün.
3. Telefondan yaklaşık 1 metre uzakta 20 kez "Hey Hafize" deyin. Kaçının uyandırdığını
   yazın.
4. 2–3 metreden 10 kez daha deneyin ve sonucu yazın.
5. Telefon açıkken 30 dakika TV, müzik ya da sohbet sürsün. Kaç kez kendiliğinden
   uyandığını yazın.
6. Ekranı kilitleyin: dinlemenin durduğunu görün. Yeniden başlatıp bildirimdeki
   "Durdur" düğmesiyle durdurun.
7. Sonuçları (telefon modeli, 1 m ve 3 m başarı sayısı, 30 dakikadaki yanlış uyanma, kilit
   ve bildirimle durma) Hafize'ye ya da bu göreve yazın.
