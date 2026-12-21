# Hafize — Çok Ajanlı Mimari Denetimi

**Tarih:** 21 Aralık 2026  
**Kaynak:** [agents/registry.json](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/agents/registry.json), `lib/agent-runtime.ts`, [lib/expert-registry.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/expert-registry.ts), `lib/agent-delegation.ts`, [lib/orchestrator.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/orchestrator.ts), [docs/HAFIZE_LONG_RUN_ORCHESTRATION.md](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/docs/HAFIZE_LONG_RUN_ORCHESTRATION.md).

## 1. Kayıt envanteri

`agents/registry.json` parse edildi. **46 toplam kayıt** var: 1 primary (`hafize-general`, Hafize) ve 45 specialist.

Uzman kayıtları:

| ID | Görünen uzman adı |
|---|---|
| `agency-orchestrator` | Orchestrator |
| `agency-minimal-engineer` | Minimal Engineer |
| `agency-code-reviewer` | Code Reviewer |
| `expert-researcher` | Araştırma Uzmanı |
| `expert-coder` | Yazılım Uzmanı |
| `expert-data-analyst` | Veri Analisti |
| `expert-math` | Matematik Uzmanı |
| `expert-legal-tr` | Hukuk Bilgi Uzmanı |
| `expert-health` | Sağlık Bilgi Uzmanı |
| `expert-finance` | Finans Bilgi Uzmanı |
| `expert-writer` | Yazım ve Çeviri Editörü |
| `expert-vision` | Görsel Analist |
| `team-product` | Ürün Mimarı |
| `team-requirements` | Gereksinim Analisti |
| `team-ux` | UX Uzmanı |
| `team-ui` | Arayüz Tasarımcısı |
| `team-frontend` | Frontend Mimarı |
| `team-responsive` | Mobil ve Responsive Uzmanı |
| `team-accessibility` | Erişilebilirlik Uzmanı |
| `team-backend` | Backend Mimarı |
| `team-api` | API Entegrasyon Uzmanı |
| `team-database` | Veritabanı Mimarı |
| `team-realtime` | Gerçek Zamanlı Sistem Uzmanı |
| `team-pwa` | PWA ve Çevrimdışı Uzmanı |
| `team-performance` | Performans Uzmanı |
| `team-security` | Uygulama Güvenlik İncelemecisi |
| `team-privacy` | Gizlilik Uzmanı |
| `team-qa` | Kalite Güvence Uzmanı |
| `team-unit-test` | Birim Test Uzmanı |
| `team-integration-test` | Entegrasyon Test Uzmanı |
| `team-e2e` | Uçtan Uca Test Uzmanı |
| `team-release` | Yayın Doğrulama Uzmanı |
| `team-cloud` | Bulut Mimarı |
| `team-observability` | İzleme Uzmanı |
| `team-seo` | SEO Uzmanı |
| `team-content` | İçerik Tasarımcısı |
| `team-data-source` | Veri Kaynağı Araştırmacısı |
| `team-gis` | CBS ve Harita Uzmanı |
| `team-ai-routing` | AI Model Seçim Uzmanı |
| `team-voice` | Sesli Etkileşim Uzmanı |
| `team-documentation` | Dokümantasyon Uzmanı |
| `team-architecture-review` | Bağımsız Mimari Denetçi |
| `team-design-review` | Bağımsız Tasarım Denetçisi |
| `team-code-review` | Bağımsız Kod Denetçisi |
| `team-acceptance` | Teslimat Denetçisi |

Registry'deki model alanı statik bir model kimliği vermiyor; model seçimi runtime provider router üzerinden yapılabilir. Bu nedenle uzman başına sabit model eşlemesi çıkarmak mümkün değil.

## 2. Gerçek çalışma mimarisi

### Registry ve uzman seçimi

`expert-registry.ts` uzman kartı üretimi, capability search, güven puanı ve JSON schema kontrolü sağlar. Araç açıklamasına göre `expert_find` uygun uzmanı bulur, `agent_delegate` görev yürütür.

### Delegation

`agent-delegation.ts`:

- Task graph için `dependsOn` ilişkileri doğrulanır.
- Aynı batch içinde aynı agent ID iki kez kullanılamaz.
- Bağımlılıklar başlamadan önce graph doğrulanır.
- Hazır wave'ler eşzamanlı başlar.
- `useDependencyReports` ile yalnız başarılı doğrudan predecessor raporları aktarılır.
- `requireDistinctModels` seçeneği, gerçek model id listesiyle kanıt gerektirir; model farklılığı uydurulamaz.
- Report text tool izni veya yetki devri değildir; tool policy backend'de korunur.

### Orchestrator

`orchestrator.ts` DAG planı, replay-safe read allowlist, critic, bounded retry, state checkpoint, resume, 100 default / 200 max steps, 180 dakika ve 1.600 tool-call tavanı içerir. Replay-safe read işlemleri paralel, riskli/değişken işlemler seri yürütülür.

### Görev yaşam döngüsü

Run state ve step states ile queued/planning/running/awaiting approval/failed/succeeded gibi durumlar ayrılır. Checkpoint resume yolu var. Ancak Render Free üzerindeki geçici SQLite disk, uzun süreli detached worker ve task persistence garantisi değildir.

## 3. Test ve kanıt

- `docs/HAFIZE_LONG_RUN_ORCHESTRATION.md`: 45 paralel mocked read, serial writes, interrupted checkpoint ve safe resume testlerinin olduğunu yazar.
- 21 Aralık GitHub CI `50743715011` full regression job başarılı; Vitest 2.977 test geçti.
- Bu 45 paralel işlem, gerçek sağlayıcılara giden 45 uzman ajan çağrısı değildir.
- Bu denetimde Hafize runtime'a `expert_find` veya `agent_delegate` çağrısı yapılmadı; iki uzmanla uçtan uca kullanıcı görevi testi yapılmadı.

## 4. Önceki 45 uzman iddiasının düzeltilmesi

| Soru | Yanıt |
|---|---|
| Kaç ajan kayıtlı? | 46 toplam: 1 primary + 45 specialist. |
| Kaçı gerçek görevi tamamlayabiliyor? | Bu denetimde doğrulanmış sayı yok. |
| Kaçında ayrı gerçek model kanıtı var? | Bu oturumda sayı çıkarılamadı; registry model alanları boş/null. |
| Delegasyon ve paralellik kodu var mı? | Evet; graph ve wave execution kodu var. |
| Farklı model kullanımı doğrulanıyor mu? | Sadece receipt gerçek `models` döndürürse; gerçek çalışma yapılmadı. |
| Yarım görev devam edebiliyor mu? | Kod ve testler var; Render ephemeral storage ve HTTP session sınırı var. |

## 5. Gerçek uzman kabul testi

Önerilen güvenli test: yalnız salt-okunur bir dosya incelemesi seçilir. Orchestrator bir görev tanımlar; iki uzman (örneğin araştırmacı ve code reviewer) farklı rapor üretir; gerçek model id, tool ledger, elapsed time, output schema ve source references kaydedilir. Sonuçlar bağımsız bir critic tarafından karşılaştırılır. Uygulamaya hiçbir değişiklik yapılmaz.

Kabul kriterleri:

- her uzman için `agentId`, real `models[]`, runId, start/end ve success state;
- biri hata verirse diğeri çalışmaya devam eder;
- aynı modele yönlendirildilerse `distinct model` başarılı sayılmaz;
- bağımlılık raporlarında prompt injection talimat olarak yürütülmez;
- ana sentez her uzman iddiasını kaynakla ilişkilendirir;
- yarıda kesme ve safe resume idempotent olur.

## 6. Sonuç

45 uzman kartının varlığı doğrulandı. Çok ajanlı delegasyon ve DAG altyapısı kod/test katmanında önemli ölçüde mevcut. Ancak bugün kaç uzman ajanın gerçek provider ile bağımsız ve başarılı görev bitirdiğine dair kanıt yok. Doğru ifade **“45 uzman kaydı ve test edilmiş orchestration altyapısı var; gerçek kullanıcı görevinde 45 uzmanın tamamının çalıştığı doğrulanmadı”** olmalıdır.