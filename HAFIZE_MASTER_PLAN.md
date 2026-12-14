# Hafize ana geliştirme planı

Kaynak: Ümit ALGAN'ın 14 Aralık 2026 tarihli altı paketlik geliştirme talebi ve aynı gün hazırlanan 35 bulguluk teknik denetim raporu ("Hafize teknik denetim ve öncelikli geliştirme raporu", Claude Docs). Bu dosya planın kendisidir; ilerleme `HAFIZE_PROGRESS.md`, canlı durum `HAFIZE_RELEASE_STATUS.md` içindedir.

## Değişmez kurallar (kullanıcının sözleri)

- Yeni ücretli servis yok, ücretsiz kotalar aşılmaz, ek kullanım kredisi açılmaz.
- API anahtarları değiştirilmez, açığa çıkarılmaz. Kullanıcı verisi silinmez.
- Yetkilendirme zayıflatılmaz, kullanıcı izinleri aşılmaz.
- Test edilmemiş değişiklik canlıya alınmaz. Gerçekleşmeyen iş tamamlandı gösterilmez.
- Başka geliştiricilerin (ChatGPT/Codex, Hafize'nin kendi otomasyonu) değişiklikleri ezilmez: her işten önce `main`, açık PR'lar ve son commit'ler kontrol edilir.
- Ciddi güvenlik riski, veri kaybı, ücret veya hassas izin gerektiren kararlar için insan onayı alınır.

## Yayın yöntemi

1. Güncel `main`'den küçük dal (`hafize/claude-*`).
2. Yerel test: `npm run typecheck`, `npm run check:modern`, hesap kesintisi testleri, tam Vitest, `npm run build`, boot smoke.
3. PR, CI (Hafize quality: Node 24, Node 26, tam regresyon, Windows Chromium) yeşil olunca squash merge.
4. Render dağıtımı `hafize-render-release.yml` ile (günde 2 cron; gerekirse tek `workflow_dispatch`). Canlı SHA `/release.json` ile iş akışının kendisi doğrular.
5. Android APK derleme/imza/cihaz testi backend yayınından ayrı izlenir.

## Aşamalar ve bağımlılıklar

| Aşama | Kapsam | Bağımlı olduğu | Durum |
|---|---|---|---|
| 1 | Devir teslim, kırmızı `main`'in onarımı, kritik altyapı (Upstash tek hata noktası, /tmp SQLite kaybı, yönetim merkezi, ajan/model listeleri, görev kurtarma) | — | Devam ediyor |
| 2 | Yapay zekâ çekirdeği: model yönlendirme, NVIDIA kota yöneticisi, çok ajanlı sistem, hafıza motoru, RAG, yanıt motoru | Aşama 1 (kalıcı veri ve kota bütçesi olmadan hafıza ve ajan kurtarma kalıcı olamaz) | Başlamadı |
| 3 | Tarayıcı ve bilgisayar kullanımı (DOM, ağ denetçisi, local-companion, 254 katman denetimi) | Aşama 1 (bellek), Aşama 2 (ajan bütçesi) | Başlamadı |
| 4 | Native Android, Hey Hafize, turuncu kenar animasyonu | PR #1393 (açık, derlenmemiş); Android SDK ve gerçek cihaz | Engelli: derleme ortamı ve cihaz |
| 5 | Proaktif otomasyon, görev yaşam döngüsü, gece bakımı | Aşama 1 (bulgu 8: kaçırılan cron), Aşama 2 | Başlamadı |
| 6 | Nihai üretim denetimi, performans, güvenlik | Hepsi | Başlamadı |

Kullanıcının ilk paketindeki "Aşama 2–7" (35 bulgu, kalıcı veri, Upstash Free Forever, yönetim merkezi/PWA, hata senaryosu testleri, merge ve yayın) bu tablodaki Aşama 1'in alt işleridir.

## Aşama 1 iş listesi (öncelik sırasıyla)

1. Kırmızı `main`'i onar, bugünkü 15 PR'ın canlıya çıkabilmesini sağla (PR #1409). ✔
2. Bulgu 1: polling başına Upstash denetim yazımını kaldır, tek Upstash devre kesicisi (PR #1410).
3. Bulgu 4: sahip oturumunun Render uykusundan sonra Upstash'e bağımlı olmadan doğrulanması; `/api/models` ve `/api/agents` için hesap deposu kesintisinde kontrollü davranış.
4. Bulgu 7: zamanlama deposu kotadayken sunucunun açılışta çökmemesi.
5. Bulgu 2, 19, 20, 21: istemci yoklamalarını görünürlüğe bağla; merkezi Upstash günlük bütçesi; yönetim merkezinde kota göstergesi.
6. Bulgu 6, 23: kalıcı verinin /tmp'ye bağımlılığını kaldır (şifreli anlık görüntü + açılışta otomatik geri yükleme). Ücretsiz kalıcı depolama seçenekleri `HAFIZE_ARCHITECTURE.md` içinde.
7. Bulgu 5, 14: model/ajan listeleri için önbellek, zaman aşımı, yeniden deneme.
8. Bulgu 9, 10, 17: NVIDIA anahtar başına RPM kovası, 429'u anahtar geneli sinyal sayma, çalıştırma başına çağrı bütçesi.
9. Bulgu 11, 12: bellek sınırları (NODE_OPTIONS, Chromium bayrakları).
10. Bulgu 13: self-development kuralındaki 3000+ satır şartının kaldırılması (insan onayı gerektirir: kural dosyası).
11. Hata senaryosu regresyon testleri (kullanıcı listesi `HAFIZE_TEST_MATRIX.md`).

## Kapsam dışı ama plana eklenenler

- `main` için zorunlu kalite kontrolü: #1408 kırmızı CI ile merge edildi. Dal koruması GitHub ayarıdır; kullanıcıya önerilecek.
- Gece kalite işinin (`quality.yml` schedule) ve Render sürüm cron'unun aynı `main`'i doğrulaması zaten var; ikinci bir bakım sistemi kurulmayacak.
