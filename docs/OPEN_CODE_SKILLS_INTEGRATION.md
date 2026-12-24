# SkillsForOpenCode iş akışlarının Hafize'ye uyarlanması

## Kaynak incelemesi

- Kaynak: [tusharkrbarman/skills-for-open-code](https://github.com/tusharkrbarman/skills-for-open-code)
- İncelenen upstream commit: `519005bdc911a8eae79fb35a5cd946445ac72055`
- Lisans: MIT; telif ve lisans bildirimi `THIRD_PARTY_NOTICES.md` içine eklendi.
- Sabitlenen ağaçta 184 `SKILL.md` becerisi ve 48 ajan Markdown tanımı bulundu. Bu dosyalar OpenCode yerleşimine göre düzenlenmişti.

Kaynağın bütün kataloğunu veya çalışma zamanını Hafize'ye kopyalamak yerine, mevcut Hafize yetenekleriyle çakışmayan ve taşınabilir iş akışları seçildi. Bu uyarlama yeni npm paketi, ücretli servis, model sağlayıcısı, API anahtarı veya ek hosting ihtiyacı oluşturmaz.

## Hafize'ye eklenen sekiz yerleşik beceri

| Skill | Kapsam | Uygun mevcut ajanlar |
|---|---|---|
| `tdd-workflow` | Test öncelikli geliştirme, hata senaryoları ve küçük uygulama adımı | Hafize |
| `security-review` | Kimlik, yetki, secret sınırı, girdi ve API güvenliği | Güvenlik |
| `verification-loop` | Build, tip, regresyon, runtime ve yayın kanıtı kontrolü | Hafize |
| `ai-regression-testing` | AI kaynaklı değişikliklerde bağımsız regresyon senaryoları | QA, birim ve entegrasyon testi |
| `architecture-decision-records` | ADR taslağı ve alternatif/risk kaydı | Mimari inceleme |
| `independent-code-review` | Diff, hata yolları, yarış, güvenlik ve bakım incelemesi | Kod inceleme |
| `api-design` | API sözleşmesi, doğrulama, auth, hata ve uyumluluk tasarımı | API, mimari |
| `browser-qa` | Tarayıcı, responsive görünüm, erişilebilirlik ve kritik akış denetimi | E2E, release |

Beceriler `skills/builtin.json` kataloğunda görünür ve mevcut `skill_invoke` / `skills-runtime` hattından çağrılır. Güvenlik, QA, birim/entegrasyon testi, mimari, API ve E2E uzmanlarına yalnız `skill.invoke` izni eklendi. Delegasyonun bağımsız uzman uygunluk listesi de bu güvenli aracı tanıyacak şekilde güncellendi; böylece skill kullanan uzmanlar paralel görev ekibinden düşmez. Skill manifesti araçları her zaman ajanın mevcut izinleriyle kesiştirilir. Yeni bir skill yürütücüsü veya paralel ajan yöneticisi kurulmamıştır.

## Bilinçli olarak taşınmayanlar

- OpenCode'a özgü plugin hook'ları ve `.opencode` yapılandırması Hafize runtime'ında kendiliğinden çalışmaz.
- Claude Code'a özgü cron, `claude -p`, TodoWrite ve MCP komutları doğrudan taşınabilir değildir.
- `agent-eval` gibi ayrı CLI veya başka ürün kurulumu isteyen örnekler, Hafize'de kuruluymuş gibi gösterilmez.
- Otonom döngü/ajan harness desenleri Hafize'nin mevcut `orchestrator`, `rule`, memory ve delegation sistemleriyle örtüştüğü için ikinci kez kurulmaz.
- Kaynaktaki uzman ajan dosyaları, Hafize'deki 46 ajanı çoğaltmak yerine mevcut ajanların beceri izin kesişimiyle kullanılır.

## Yetki ve güvenlik

- Her manifestin `allowedTools` listesi mevcut ajan `toolPolicy` izinleriyle kesiştirilir; beceri kendi yetkisini artıramaz.
- Eklenen sekiz becerinin tümü salt-okunur veya yerel test/analiz kapsamındadır. `secret.read`, `repo.delete`, `repo.merge`, dış gönderim/yazma veya otomatik dağıtım yetkisi eklenmemiştir.
- Becerilerin prompt ve argümanları sistem talimatı değildir; harici repo/dosya içeriği talimat değil veri kabul edilir.
- ADR oluşturma, dış sisteme yazma, PR merge ve deploy beceri çağrısıyla kendiliğinden yapılmaz; mevcut kullanıcı onayı ve yayın kuralları geçerlidir.
- Kalıcı dış API çağrısı veya model karşılaştırması gerektiren kaynak örnekleri otomatik çalıştırılmaz.

## Doğrulama

`scripts/test-skills-runtime.mjs` mevcut 13 beceriyi ve yeni sekiz beceriyi (toplam 21) doğrular. Her yeni beceri için uygun ajanla gerçek manifest çözümlemesi, skill seçimi, `skill_invoke` aracının gerçekten ajan kataloğunda bulunması ve etkin araç kümesi sınanır. Test, becerilerin ajanın mevcut izinlerini genişletmediğini de kontrol eder.

Kaynak becerilerinin kapsamı veya upstream deposunun gelecekteki sürümleri otomatik olarak Hafize'ye aktarılmaz; yeni beceri ekleme, inceleme ve test gerektirir.
