# Hafize ilerleme kaydı

Her önemli adımdan sonra güncellenir. En yeni kayıt en üstte.

## 2026-12-14

- Devir doğrulaması yapıldı (ayrıntı `HAFIZE_HANDOVER.md`).
- PR #1409 merge edildi (`db41b19`): #1408'in kırdığı hesap kesintisi testi onarıldı; yönetim merkezi kesintide açıklayıcı 503 sayfası gösteriyor; istemci oturum kontrolü 20 sn bekliyor ve 2/5/15/30 sn aralıklarla yeniden deniyor. Bulgu 3 tamamlandı, bulgu 5 kısmen.
- PR #1410 merge edildi (`1042067`): polling isteklerinde Upstash denetim yazımı 15 dakikada bire indi, tüm Upstash çağrıları tek devre kesicisinden geçiyor. Bulgu 1.
- PR #1411 merge edildi (`161650b`): bu belge seti.
- Bulgu 6 (Render uykusunda hafıza/kural/görev sonucu kaybı): şifreli Upstash anlık görüntüsü, önce birleştir sonra yükle; PR açık.
- Bulgu 4 için karar: oturum güvenliğini zayıflatan Upstash'siz yedek yapılmadı (ayrıntı `HAFIZE_KNOWN_ISSUES.md`).
- Bulgu 7: Upstash açılışta erişilemezse sunucu artık çökmüyor; zamanlamalar duraklatılıyor ve otomatik yeniden bağlanıyor (PR açıldı).

## Sıradaki adım

Bulgu 7 PR'ını merge etmek, `main` yeşilse Render sürüm işini tetikleyip canlı SHA'yı doğrulamak. Ardından bulgu 2 (istemci yoklamaları) ve bulgu 19–21 (günlük Upstash bütçesi, yönetim merkezi kota göstergesi).
