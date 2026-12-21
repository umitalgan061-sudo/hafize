# Hafize — Eksik Özellikler ve Kabul Kriterleri

**Tarih:** 21 Aralık 2026  
**Önceliklendirme:** P0 kritik üretim güvenilirliği; P1 mevcut özellikleri gerçekten çalıştırma; P2 temel ileri asistan yetenekleri; P3 ileri otonomi.

Aşağıdaki her madde geliştirme önerisi veya doğrulanmış boşluk olarak sunulmuştur. Kodda bulunan bir şeyin üretimde çalıştığı varsayılmamıştır.

## P0 — Kritik güvenilirlik ve kanıt

### 1. Tek ekranda canlı sürüm / sağlık / bağımlılık kanıtı
- **Ne işe yarar:** Main SHA, Render SHA, API live/ready, frontend ve worker sürümlerini tek bir doğrulanabilir görünümde gösterir.
- **Bugünkü eksik:** 21 Aralık main merge SHA `11081fd`; son belgelenmiş Render canlı SHA `117b42d`. Güncel canlı doğrulama bu oturumda alınamadı.
- **Yarar:** “Merge edildi” ile “canlıya çıktı” karışmaz.
- **Teknik bileşenler:** `project_health`, `/release.json`, health live/ready, deploy receipt, worker fingerprint, read-only admin dashboard.
- **Zorluk:** Orta. **Ücretsiz:** Evet; mevcut Render/GitHub API sınırları içinde.
- **Bağımlılıklar:** Render workspace, service ID, authenticated owner session.
- **Kabul kriteri:** Main, deployed SHA, UI SHA ve worker SHA ayrı gösterilir; bilinmeyen alan “doğrulanamadı”; HTTP code, timestamp ve source attached.
- **Test:** Bilerek eski SHA, eksik `release.json`, backend down, frontend alias eski, worker hash mismatch.

### 2. Render Free ephemeral storage ve yedek kurtarma güvencesi
- **Ne işe yarar:** SQLite/hesap verisi restart/deploy/sleep sonrası kaybolduğunda veri kaybı olmadan geri getirir.
- **Bugünkü eksik:** `render.yaml` persistent disk tanımlamıyor; SQLite `HAFIZE_DATA_DIR` `/tmp` alanında. Şifreli yedek ve reconcile var; canlı veride recovery deneyi raporlanmamış.
- **Yarar:** Hafıza, kurallar ve görev geçmişinin korunması.
- **Teknik bileşenler:** Şifreli snapshot, append-only deletion markers, integrity verify, idempotent reconcile, restore drill.
- **Zorluk:** Yüksek. **Ücretsiz:** Mevcut ücretsiz GitHub/Upstash kotalarıyla sınırlı; ek kalıcı disk ücretsiz varsayılmamalı.
- **Bağımlılıklar:** Yedek anahtarı, Upstash budget, repo backup token, test kopyası.
- **Kabul kriteri:** Test kopyasında boş SQLite ile restore; satır sayısı, kayıt hash'leri ve silme izleri birebir karşılaştırılır; production mutation yok.
- **Test:** Restart, deploy, 502/Upstash cut, bozuk envelope, eski yedek, duplicate note, deleted tombstone.

### 3. 04.00 bakımının güvenilir zamanlaması
- **Ne işe yarar:** Hafıza, provider, quota, failed task ve güvenlik kontrollerini düzenli yürütür.
- **Bugünkü eksik:** Cron kodu ve GitHub Actions schedule var; `HAFIZE_KNOWN_ISSUES.md` #36 geçmişte 04.00 TR koşularının 11–15 saat geciktiğini kaydetmiş. Render Free uykusu uygulama içi timer'ı durdurabilir.
- **Yarar:** Kayıp/gecikmiş görev ve sessiz arıza azalır.
- **Bileşenler:** Uyanık bağımsız schedule, idempotency key, misfire policy, run ledger, alert on delay.
- **Zorluk:** Orta-yüksek. **Ücretsiz:** GitHub Actions cron ücretsiz sınırlar dahilinde olabilir; zamanlama gecikmesi yine ölçülmeli.
- **Bağımlılıklar:** GitHub schedule, artifact/log retention, Upstash quota, external watchdog optional.
- **Kabul kriteri:** 30 gün boyunca planlanan/gerçek başlama, gecikme, atlanan iş ve bitiş raporu; gecikme 60 dk üzeriyse uyarı.
- **Test:** Saat dilimi, DST, Render sleep, gecikmiş wake, duplicate run, quota exhausted.

### 4. Upstash kesintisinde sahibin oturum kurtarması
- **Ne işe yarar:** Upstash kota/ağ sorunu sırasında sistemin sahibi güvenli şekilde yönetim ekranına erişebilir.
- **Bugünkü eksik:** Bilinen sorun #4: uyku sonrası owner session restore Upstash'e bağlı; Upstash hata/kota durumunda özel API 503. Güvenlik zayıflatılmadan çözülmeli.
- **Yarar:** Admin panel ve bakım komutlarına erişim sürekliliği.
- **Bileşenler:** Signed offline recovery policy, secure owner re-auth path, rate-limited local session bootstrap, audit log.
- **Zorluk:** Yüksek. **Ücretsiz:** Evet, ancak güvenlik tasarımı gerekli.
- **Bağımlılıklar:** Google OAuth, owner verification, CSRF, session revocation.
- **Kabul kriteri:** Upstash yokken yetkisiz kullanıcının hiçbir erişim kazanmadığı; owner yeniden doğrulamasının açık hata/receipt üretmesi.
- **Test:** Redis 429/5xx, session revoked, wrong owner, replay attack, stale cookie.

## P1 — Mevcut kodu üretimde gerçekten çalıştırma

### 5. Hafıza kapsamı ve yeniden indeksleme denetimi
- **Ne işe yarar:** Semantic/episodic/procedural kayıt sayısı, embedding kapsamı ve sparse index durumunu ayırır.
- **Bugünkü eksik:** `0/12` gerçek runtime metrik olarak alınamadı; `coverage()` yalnız private toplam ve embedding-indexed sayar. FTS/BM25 ayrı indeks.
- **Yarar:** “Hafızam çalışmıyor” teşhisi ölçülebilir hale gelir.
- **Bileşenler:** Memory coverage API, per-kind/per-namespace coverage, embedding health, FTS row count, reindex dry-run, safe backfill.
- **Zorluk:** Orta. **Ücretsiz:** Evet; mevcut local SQLite ve provider quota ile.
- **Bağımlılıklar:** Owner session, embedding model, storage backup.
- **Kabul kriteri:** Toplam, indexed, pending, sparse rows, expired, unreadable ayrı gösterilir; kişisel metin açıklama dışı.
- **Test:** 10 hatırlama senaryosu, Türkçe ekler, çoklu owner, embedding timeout, duplicate, stale vector.

### 6. Gerçek model sağlayıcı doğrulama ve maliyet kapısı
- **Ne işe yarar:** Modelin yalnız kimliğine değil gerçek health, latency ve görev başarısına göre seçilmesi.
- **Bugünkü eksik:** Router ve cooldown kodu mevcut; bu denetimde NVIDIA/Groq/OpenRouter/OpenAI canlı çağrısı yapılmadı. CI mock'ta Groq ve NVIDIA not configured.
- **Yarar:** Daha hızlı ve güvenilir model, kota koruması.
- **Bileşenler:** Provider status, short probe budget, task eval sets, actual token/cost recording, breaker, fallback receipt.
- **Zorluk:** Orta. **Ücretsiz:** Ücretsiz NIM/Groq/OpenRouter model ve kotalarıyla; hiçbir quota aşılmamalı.
- **Bağımlılıklar:** Operator credentials, per-provider quota, benchmark prompts.
- **Kabul kriteri:** Her modelde model id, provider, probe time, first-token/total latency, result status; gizli key yok.
- **Test:** 401/403, 429, 5xx, timeout, degraded function, invalid model, exhausted quota.

### 7. Gerçek uzman ajan ve orchestrator görevi
- **Ne işe yarar:** İşi alt görevlere böler, farklı uzmanlara verir, raporları doğrular ve tek sonuç oluşturur.
- **Bugünkü eksik:** 45 kayıt ve mock parallel test var; gerçek uzmanların model/araç/çıktı kalitesi uçtan uca ölçülmedi.
- **Yarar:** Sadece uzman listesi değil, gerçek takım çalışması.
- **Bileşenler:** Agent routing, task DAG, per-agent model evidence, output schema, critic, retry, resume checkpoint.
- **Zorluk:** Yüksek. **Ücretsiz:** Mevcut sağlayıcı ücretsiz limitleri içinde; paralel istek bütçesi korunmalı.
- **Bağımlılıklar:** Sağlıklı model, tool permission, Upstash/SQLite, run ledger.
- **Kabul kriteri:** İki farklı uzman aynı görevi bağımsız yürütür; gerçek model isimleri receipt'te; çelişkiler açık; ana görev sonucu test edilir.
- **Test:** Agent failure, different model unavailable, parallel quota, partial result, interrupted run, prompt injection.

### 8. Browser gerçek-model kabul testi
- **Ne işe yarar:** Hafize'nin gerçek LLM ile sayfayı okuyup güvenli biçimde gezinmesi, formu doldurması ve kullanıcı onayı istemesi.
- **Bugünkü eksik:** Chromium/DOM testlerinin önemli kısmı betikli veya mock. Bilinen test matrisi gerçek model + live browser koşusunu sahibin oturumuna bırakıyor; cloud worker flags kapalı / deploy bekliyor.
- **Yarar:** Gerçek web görevleri.
- **Bileşenler:** Local companion, browser worker, DOM snapshot, safe proxy, step planner, user approval.
- **Zorluk:** Yüksek. **Ücretsiz:** Yerel companion yolu ağırlıklı; cloud browser Render Free bellek sınırlarına bağlı.
- **Bağımlılıklar:** Sahip oturumu, local helper, worker version, browser process, model provider.
- **Kabul kriteri:** Sabit bir test sitesinde gerçek modelin 5 ardışık adımı; doğru sayfa kanıtı, no SSRF, form submit için onay.
- **Test:** Popup, redirect, malicious DOM, private IP, stale tab, worker crash, user takeover.

### 9. Ürün içi GitHub yazma ve release receipt'i
- **Ne işe yarar:** Kod değişikliği, PR, CI, merge ve production yayın adımlarını izlenebilir yapar.
- **Bugünkü eksik:** ChatGPT connector repo admin/push izni doğrulandı; Hafize'nin kendi uygulama GitHub integration'ı ise oturum/allowlist ve runtime kapılarıyla ayrı. Bu denetimde write işlemi yapılmadı.
- **Yarar:** Geliştirme döngüsünün güvenli uçtan uca tamamlanması.
- **Bileşenler:** GitHub App/token, allowlisted repos, branch writer, PR diff, CI wait, release workflow, receipt.
- **Zorluk:** Orta-yüksek. **Ücretsiz:** GitHub Actions ücretsiz sınırları dahilinde.
- **Bağımlılıklar:** Repo permission, GitHub App, required checks, Render hook.
- **Kabul kriteri:** PR head SHA, base SHA, CI sonucu, merge SHA ve live SHA ayrı kaydedilir; hiçbirinde tahmin yok.
- **Test:** permission denied, conflict, failed CI, stale branch, release hook absent.

### 10. Ses ve Türkçe konuşma kalitesini cihazda ölçme
- **Ne işe yarar:** Kullanıcıyla doğal, düşük gecikmeli konuşma ve konuşma sırasında kesinti.
- **Bugünkü eksik:** Unit audio tests passed; gerçek iPhone hoparlörü ve tam duplex deneyimi ölçülmedi. iPhone'da konuşma sırasında araya girmek için küreye dokunulması gerekiyor.
- **Yarar:** Telefon asistanı deneyimi.
- **Bileşenler:** ASR streaming, TTS streaming, mic state machine, barge-in, turn-taking, playback fallback.
- **Zorluk:** Yüksek. **Ücretsiz:** Web Speech/device TTS ve ücretsiz API limitleriyle kısmen.
- **Bağımlılıklar:** iOS/Android cihaz, browser permissions, ASR/TTS service.
- **Kabul kriteri:** 20 gerçek kısa/uzun Türkçe cümle; p50/p95 ilk ses, konuşma sırasında interrupt ve speaker output kayıtları.
- **Test:** Mic deny, Bluetooth, silent mode, app background, voice endpoint failure, ASR partial, barge-in.

## P2 — Temel ileri asistan özellikleri

### 11. Hey Hafize uyandırma kelimesi
- **Ne işe yarar:** Kullanıcının uygulamaya dokunmadan seslenmesi.
- **Bugünkü eksik:** Bilinen sorun #39: eğitilmiş model yok; en az 20 konuşmacı ve 5 saat olumsuz örnek gibi izinli eğitim verisi bekliyor.
- **Yarar:** Eller serbest doğal etkileşim.
- **Bileşenler:** Wake word model, VAD, on-device inference, false-positive suppression, opt-in data pipeline.
- **Zorluk:** Yüksek. **Ücretsiz:** Açık kaynak model/eğitim araçlarıyla mümkün; cihaz maliyeti ve veri toplama emeği var.
- **Bağımlılıklar:** Lisanslı dataset, cihaz, privacy consent, ONNX/TFLite runtime.
- **Kabul kriteri:** Türkçe 20+ konuşmacıda yanlış uyanma/saat ve kaçırma oranı ölçülür; çevrimdışı çalışır.
- **Test:** TV/radyo, benzer isimler, gürültü, uzak mikrofon, düşük ses, aksan.

### 12. Güvenli genel web DOM zekâsı
- **Ne işe yarar:** Bir sayfanın DOM, tablo, ürün, form ve ağ davranışını anlamak.
- **Bugünkü eksik:** Sayfa gözlemi var; uzak interaktif kontrol domain scope ile sınırlı, tam LSP/DevTools yok.
- **Yarar:** Daha karmaşık web işleri.
- **Bileşenler:** Accessibility tree, DOM diff, selector grounding, network policy, screenshot alignment.
- **Zorluk:** Yüksek. **Ücretsiz:** Yerel Chromium ile mümkün.
- **Bağımlılıklar:** Browser companion, safe proxy, security review.
- **Kabul kriteri:** Sayfadaki hedef elementin doğru bulunduğuna dair DOM + screenshot kanıtı; yanlış form submit sıfır.
- **Test:** Dynamic SPA, shadow DOM, modal, iframe, hidden button, hostile instructions.

### 13. Kamera ve ekranın eşzamanlı multimodal yorumlanması
- **Ne işe yarar:** Ekran/kamera ve ses bağlamını tek görevde yorumlar.
- **Bugünkü eksik:** Screen watch ve vision code var; gerçek video+audio+user-device acceptance yok.
- **Yarar:** Görsel iş akışı ve fiziksel çevre farkındalığı.
- **Bileşenler:** Frame sampling, VAD, timestamps, vision model, privacy redaction, synchronized event stream.
- **Zorluk:** Yüksek. **Ücretsiz:** Local inference ile mümkün; hosted vision free quota sınırlı.
- **Bağımlılıklar:** Device permission, model, bandwidth, storage policy.
- **Kabul kriteri:** Frame/audio alignment, no persistence unless consent, latency and error measurements.
- **Test:** Occlusion, low-light, fast motion, sensitive screen, audio mismatch.

### 14. Türkçe niyet anlama %95 bağımsız hedefi
- **Ne işe yarar:** Sohbet, güncel araştırma, browser, memory ve device action niyetlerini doğru ayırır.
- **Bugünkü eksik:** Son kilitli bağımsız küme `HAFIZE_KNOWN_ISSUES` / test docs notlarında %91,7 civarında; %95 hedef tutmamış.
- **Yarar:** Daha az yanlış araç çağrısı.
- **Bileşenler:** Locked holdout, train/dev/test separation, confusion matrix, language normalization, calibrated abstention.
- **Zorluk:** Orta. **Ücretsiz:** Evet.
- **Bağımlılıklar:** Etiketlenmiş Türkçe test cümleleri ve onay.
- **Kabul kriteri:** Yeni kilitli, sızıntısız testte overall ≥95%; critical action false positive ≤0,5%.
- **Test:** Spelling errors, colloquial speech, negation, ambiguous pronouns, mixed intents.

## P3 — İleri otonomi ve üretkenlik

### 15. LSP ve Debug Adapter (DAP)
- **Ne işe yarar:** Kodda sembol bulma, refactor ve interaktif debug oturumu.
- **Bugünkü eksik:** Dev tools dokümanı LSP/DAP'ı açıkça kapsam dışı sayıyor.
- **Yarar:** Büyük projelerde daha az yanlış kod değişikliği.
- **Bileşenler:** Language server process, JSON-RPC bridge, debug adapter, sandbox and approvals.
- **Zorluk:** Çok yüksek. **Ücretsiz:** Açık kaynak LSP/DAP ile.
- **Bağımlılıklar:** Sandbox, process lifecycle, security policy.
- **Kabul kriteri:** TypeScript/Python projelerinde definition/rename/debug tests.
- **Test:** Malicious workspace config, path traversal, stuck process, memory limit.

### 16. Kalıcı/ayrık task queue
- **Ne işe yarar:** HTTP bağlantısından bağımsız uzun süreli görev yürütme.
- **Bugünkü eksik:** Orchestrator checkpoint var, fakat Render Free ephemeral storage ve tek background worker sınırları var.
- **Yarar:** Uzun görevlerin bağlantı kapanınca kaybolmaması.
- **Bileşenler:** Durable queue, idempotent worker, lease, dead-letter, retry and cancel.
- **Zorluk:** Yüksek. **Ücretsiz:** Upstash Free + GitHub Actions gibi kısıtlı seçenekler; throughput garanti edilemez.
- **Bağımlılıklar:** Persistent state, quota policy, worker availability.
- **Kabul kriteri:** Restart sonrası task resume ve exactly-once side-effect policy.
- **Test:** Worker crash, lease expiry, duplicate enqueue, provider failure, cancellation.

### 17. Performansa dayalı model kalite yönlendirmesi
- **Ne işe yarar:** Her görev türünde gerçek başarı ve gecikme verisiyle model seçmek.
- **Bugünkü eksik:** Router health, cooldown, first-token/total metrics code var; gerçek karşılaştırmalı benchmark erişimi yok.
- **Yarar:** Hem kalite hem hız artışı.
- **Bileşenler:** Locked evaluation set, task labels, provider metrics, utility scoring, drift detector.
- **Zorluk:** Orta-yüksek. **Ücretsiz:** Ücretsiz modeller ve sınırlı probe sayısı.
- **Bağımlılıklar:** Provider call logs, benchmark suite, quota ledger.
- **Kabul kriteri:** Her lane için model seçim doğruluğu, p50/p95 latency, success rate ve quota cost.
- **Test:** Provider drift, model retirement, rate limit, out-of-distribution task.

### 18. Kişisel iş akışı ve MCP ekosistemi için güvenli izin merkezi
- **Ne işe yarar:** Gmail/Calendar/Canva vb. bağlantılarda hangi veri ve hangi eylemin erişilebilir olduğunu gösterir.
- **Bugünkü eksik:** Bazı connector tools ve permissions kodda; bütün bağlantıların kullanıcı hesabında uçtan uca doğrulaması yapılmadı.
- **Yarar:** Asistanın yetki sınırlarını anlaşılır kılar.
- **Bileşenler:** Connector permission inventory, expiry, scopes, read/write split, audit log, approval prompts.
- **Zorluk:** Orta. **Ücretsiz:** Mevcut sağlayıcı kotaları dahilinde.
- **Bağımlılıklar:** OAuth scopes, connector policies.
- **Kabul kriteri:** Her connector için scope ve action listesi; yetki yoksa açık hata; minimum privilege.
- **Test:** Revoked token, partial scopes, expired consent, prompt injection in external data.

## Öncelik sırası

1. P0 canlı SHA + sağlık + persistent state kanıtı.
2. P0 Upstash kesintisi/oturum ve geciken 04.00 görevlerinin ele alınması.
3. P1 gerçek hafıza kapsamı, provider health ve gerçek iki ajanlı görev.
4. P1 gerçek browser ve GitHub release uçtan uca kabulü.
5. P2 Hey Hafize ve fiziksel cihaz ses/video testleri.
6. P2 Türkçe bağımsız seti %95'e çıkarma.
7. P3 LSP/DAP, bağımsız durable worker ve daha gelişmiş model kalite seçimi.
