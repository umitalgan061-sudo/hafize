# Açık onaylı embedding geçişi

Ayarlar → Gelişmiş → Hafıza model geçişi. Yapılandırılmış modeli ve özel kayıtlar için uyumlu/kalan sayısını görüntüler. Kullanıcı başlatmadan eski notlar yeniden gönderilmez. Uzak model seçilmişse not metni mevcut sağlayıcıya gider; yeni bir uç nokta veya model kimliği seçilemez. Her düğme işlemi en çok iki kayıt, tek eşzamanlı grup, 30 saniye bekleme ve 18 saniye süre sınırı. Yanlış model/fallback, bozuk vektör, iptal, eşzamanlı değişiklik ve sağlayıcı hatasında eski kayıt korunur. Başarılı yeni vektör atomik güncellenir. Ortak/kamu kayıtları taşınmaz. Uyumlu kayıtlar tekrar işlenmez. Eski şifreli vektör saklaması değiştirilmedi. Sınırlama: okunamayan veya sır içeren kayıtlar kalabilir, gerçek sağlayıcı erişimi ve kalite testi ayrı yapılmalıdır. API ve ekran yeni yetki sağlamaz. Kaynak: lib/model-services.ts, lib/memory-backend.ts, lib/hafize-platform.ts.

Geçiş acil durdurma ve sunucu kapanışı sinyalini de izler. Ayrılmış API yolu DELETE/PATCH işlemlerini kabul etmez. Her gruptan sonra güncel durum yeniden okunmalıdır.

Önceden başlamış otomatik backfill de mevcut vektör ve model kimliğine karşı koşullu yazım yapar; yeni geçişi eski yanıtla ezemez.
