# Hafize ilerleme kaydı

Her önemli adımdan sonra güncellenir. En yeni kayıt en üstte.

## 2026-12-14

- Devir doğrulaması yapıldı (ayrıntı `HAFIZE_HANDOVER.md`).
- PR #1409 merge edildi (`db41b19`): #1408'in kırdığı hesap kesintisi testi onarıldı; yönetim merkezi kesintide açıklayıcı 503 sayfası gösteriyor; istemci oturum kontrolü 20 sn bekliyor ve 2/5/15/30 sn aralıklarla yeniden deniyor. Bulgu 3 tamamlandı, bulgu 5 kısmen.
- PR #1410 merge edildi (`1042067`): polling isteklerinde Upstash denetim yazımı 15 dakikada bire indi, tüm Upstash çağrıları tek devre kesicisinden geçiyor. Bulgu 1.
- PR #1411 merge edildi (`161650b`): bu belge seti.
- Bulgu 4 için karar: oturum güvenliğini zayıflatan Upstash'siz yedek yapılmadı (ayrıntı `HAFIZE_KNOWN_ISSUES.md`).
- PR #1412 (`e6147d0`): Upstash açılışta erişilemezse sunucu çökmüyor; zamanlamalar duraklayıp kendiliğinden yeniden bağlanıyor (bulgu 7).
- PR #1413 (`6d3e122`): avatar tercihleri 5 dk okuma önbelleği (bulgu 2, kısmen).
- PR #1414 (`444c3a5`): Upstash günlük komut bütçesi, kaynak bazında ölçüm, bütçe aşılınca arka plan durur; yönetim panelinde görünür (bulgu 21).
- PR #1415 (`c5109d8`): NVIDIA canlı model kataloğu, önbellek ve yedek zincir (bulgu 14).
- PR #1416 (`a334fa5`): model ve ajan listesi otomatik yeniden deneme (bulgu 5).
- PR #1417 (`ebdfb29`): hafıza, kural ve görev sonuçlarının şifreli Upstash anlık görüntüsü; önce birleştir, sonra yükle (bulgu 6; Upstash kotası 1 Ocak'ta açılınca etkin).
- PR #1418 (`3b762c8`): sohbetler 6 dk sessizlikten sonra hafızaya işleniyor, Render uykusundan önce (bulgu 23).
- PR #1419 (`705c24f`): geç kalan zamanlayıcının kaçırdığı cron dakikası telafi ediliyor (bulgu 8).
- PR #1420 (`2b0e92f`): NVIDIA 429'u anahtar sınırı sayılıyor, tüm model zinciri yakılmıyor (bulgu 10).
- PR #1421 (`7807055`): NVIDIA isteklerine anahtar başına dakikalık bütçe (varsayılan 36/dk), ön plan en çok 8 sn bekler (bulgu 9).
- PR #1422 (`75eb0f7`): sunucuda Chromium açılmadan önce konteyner belleği kontrol ediliyor, yalın Chromium bayrakları (bulgu 11).
- PR #1423 (`5ae3516`): vadesi gelmemiş zamanlamalar için Upstash okunmuyor (bulgu 20).
- Canlıya alındı: Render `5ae3516`, sürüm işi 49269470551 doğruladı (2026-12-14 10:54 UTC). Önceki canlı `f454acb`.
- Bulgu 16 (eski Firebase uygulaması): kod `hafize-siteler` deposunda; bu depo bu çalışmaya bağlı değil, ayrı karar gerekiyor.

## Sıradaki adım

1. aşamanın kalanları: bulgu 19 (tek değişiklik akışı), 22 (duraklamada kurtarma uç noktası), 12 (tarayıcı işçisi bellek koruması), 2'nin kalanı (cihaz paneli uç noktası), arıza senaryosu testleri. Bulgu 16 ayrı depoda (`hafize-siteler`), karar bekliyor. Ardından 2. aşama (yapay zekâ çekirdeği).
