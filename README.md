# Hafize

## Lisans / License

Hafize'nin proje sahibinin lisanslama hakkına sahip olduğu özgün kaynak kodu **GNU Affero General Public License v3.0 only (AGPL-3.0-only)** kapsamında sunulur. Tam lisans metni: [LICENSE](LICENSE). Üçüncü taraf bileşenleri, varlıkları ve modelleri kendi lisanslarına tabidir; mevcut telif ve lisans bildirimleri korunur: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Bu lisans harici API'lere, hizmetlere, kullanıcı verilerine veya üçüncü taraf model ağırlıklarına ek kullanım hakkı vermez.

Hafize's original source code that the project owner has authority to license is licensed under **AGPL-3.0-only**. Third-party code, assets, and models retain their respective licenses. Network deployments must provide access to the corresponding source as required by the license, including applicable third-party notices and source obligations. See the [source repository](https://github.com/umitalgan061-sudo/hafize) and [license](LICENSE).

Hafize, NVIDIA NIM destekli kişisel yapay zekâ çalışma alanıdır. Uygulama Claude-benzeri bir sohbet deneyimi, agent registry/delegation, tool-calling, context compaction, kişisel memory, scheduled tasks, Redis lease, PWA, ses özellikleri ve kullanıcı izinli GitHub / Google / Gmail / Canva bağlantıları için backend runtime içerir.

## Yetenekler

### Kalıcı hafıza
Uzun vadeli hafıza hybrid arama ile çalışır: yoğun vektör (embedding cosine) + seyrek BM25/FTS. Kayıtlar `semantic`, `episodic` ve `procedural` türlerine ayrılır; sahibi ve ad alanına göre şifrelenir. Zaman boyutlu sorgu desteklenir (`filter.since`), TTL dolan kayıtlar budanır ve `memory_consolidate` ham konuşmaları özetleyip semantic ad alanına yazar. Detay: [docs/ENCRYPTED_PERSONAL_MEMORY.md](docs/ENCRYPTED_PERSONAL_MEMORY.md), [docs/MEMORY_CONSOLIDATION.md](docs/MEMORY_CONSOLIDATION.md).

### Skill yazımı (`skill_create`)
Ajan tekrarlanabilir bir beceriyi bir kez tanımlayıp kalıcı hâle getirebilir. Manifest built-in skill'lerle aynı doğrulayıcıdan geçer; ajan kendi yetkisinden geniş bir skill yazamaz, sandbox kodlu skill'ler kaydedilmeden önce sağlık kontrolünden geçirilir ve başarısızlıkta önceki dosyalar geri yüklenir. Kaydedilen skill `skill_invoke` ile çağrılır ve `action_undo` ile geri alınabilir. Detay: [docs/SKILL_AUTHORING.md](docs/SKILL_AUTHORING.md).

### Proaktif davranış (kural motoru)
Cron takvimi ve olay tabanlı tetikleyiciler sayesinde Hafize yalnızca sorulduğunda değil, kurala dayalı olarak da çalışır: "bu dosya değişince testleri koş", "her sabah 09:00'de özet çıkar". Kurallar sahip başına tutulur, cooldown ve guard ile sınırlandırılır ve hiçbir yetkiyi genişletmez. Detay: [docs/RULE_ENGINE.md](docs/RULE_ENGINE.md).

### Geliştirici araçları
### Dosya ekleri
Metin ve kod dosyalari eklenince ham icerik sohbet kutusuna yazilmaz. Dosya sunucuda sifreli saklanir, metin kutusuna yalnizca tek satirlik bir referans gider ve icerik modele istek aninda iletilir. Sonuc: ek alani okunabilir kalir, Hafize dosyayi yine de okur. Detay: [docs/DOCUMENT_ATTACHMENTS.md](docs/DOCUMENT_ATTACHMENTS.md).

`test_run` yalnızca bilinen test komutlarını koşturur ve sonucu `runId` ile saklar; `test_read_result` o sonucu geri okur. `git_run` çalışma klasöründeki depoda yalnız salt-okunur git komutlarını çalıştırır; yazma işlemleri reddedilir ve `shell_run` + kullanıcı onayı ile yapılmalıdır. Detay: [docs/DEV_TOOLS.md](docs/DEV_TOOLS.md).

## Çalıştırma

Node.js ile:

```bash
npm install
cp .env.example .env
npm start
```

Geliştirme ortamında varsayılan `HOST=127.0.0.1` olduğunda kullanıcı oturumu zorunlu değildir. `NODE_ENV=production` veya public bir `HOST` kullanıldığında `HAFIZE_AUTH_TOKEN` ile oturum koruması otomatik etkinleşir. Public deployment'ta `npm start` kullanılmalıdır; bu komut production guard'ı yükler.

## Zorunlu üretim ayarları

`HAFIZE_AUTH_TOKEN` en az 32 karakterlik rastgele bir secret olmalıdır. `HAFIZE_COOKIE_SECURE=true` HTTPS altında kullanılmalıdır. Reverse proxy arkasında gerçek istemci IP'sine göre rate limit isteniyorsa `HAFIZE_TRUST_PROXY=true` yalnızca güvenilen proxy ortamında açılmalıdır.

Uygulama oturumları imzalı, HttpOnly ve SameSite=Strict cookie kullanır. State-changing API isteklerinde ek CSRF başlığı doğrulanır. Giriş denemeleri, genel API ve chat/agent çağrıları için bellek içi bounded rate limit ve chat concurrency limiti vardır. `HAFIZE_CONNECTOR_AUTH_TOKEN` connector runtime'ın `/api/agent/run` ve connector status uçları için kullanılan ayrı bir Bearer kimliğidir; uygulama oturumu yerine geçmez ve diğer protected endpoint'leri açmaz.

## Servisler

NVIDIA anahtarı server-side tutulur. GitHub okuma erişimi allowlist ile sınırlandırılır. Scheduled task API'si kullanıcı oturumundan ayrı olarak `HAFIZE_SCHEDULE_AUTH_TOKEN` ile korunur; böylece dış worker/cron çağrıları web oturum cookie'sine ihtiyaç duymaz.

### Yerel modeller: Ollama, NIM, LM Studio, llama.cpp ve vLLM

Hafize, yerel modelleri tarayıcıdan doğrudan çağırmaz; bağlantıyı uygulama sunucusu kurar. Böylece yerel servis adresi ve varsa yerel erişim anahtarı istemciye aktarılmaz. Yerel sağlayıcı araç çağrılarını desteklemez; web araştırması ve GitHub gibi haricî işlemler bu modda çalıştırılmaz.

- **Ollama:** `HAFIZE_LOCAL_MODEL_PROTOCOL=ollama`, varsayılan adres `http://127.0.0.1:11434`.
- **NVIDIA NIM (yerel):** `HAFIZE_LOCAL_MODEL_PROTOCOL=nim`, örnek adres `http://127.0.0.1:8000/v1`.
- **LM Studio / llama.cpp / vLLM:** `HAFIZE_LOCAL_MODEL_PROTOCOL=openai-compatible`; OpenAI uyumlu `/v1/models` ve `/v1/chat/completions` uç noktaları kullanılmalıdır. Örnek LM Studio adresi `http://127.0.0.1:1234/v1`. İsteğe bağlı `HAFIZE_LOCAL_MODEL_API_KEY` yalnızca sunucuda tutulur ve yalnızca loopback servisine gönderilir.
- **OpenLapwing:** `HAFIZE_LOCAL_MODEL_PROTOCOL=openlapwing`, varsayılan adres `http://127.0.0.1:8399/v1`. Hafize, OpenLapwing'in OpenAI uyumlu metin sohbet uç noktasını kullanır; MCP, medya üretimi ve diğer protokol köprüleri bu adaptöre otomatik taşınmaz.

Yerel sağlayıcıyı etkinleştirmek için `HAFIZE_LOCAL_MODEL_ENABLED=true` ayarla ve sohbet alanındaki **Sağlayıcı** menüsünden **Yerel** seç. Uygulamanın sunucu süreci ile model servisi aynı bilgisayarda çalışmalıdır. Örneğin Render üzerindeki `127.0.0.1`, senin Windows bilgisayarını değil Render konteynerini gösterir; bu nedenle Render'daki Hafize, masaüstü bilgisayarındaki Ollama/LM Studio/OpenLapwing servisine bu adresle erişemez. OpenLapwing bağlantısı yalnızca Hafize backend'i de aynı bilgisayarda çalıştırıldığında kullanılabilir; Render canlı servisi yerel sağlayıcıyı otomatik olarak etkinleştirmez.

### OpenCode Go ve OpenCode Zen (isteğe bağlı)

Hafize, [OpenCode Copilot Chat](https://github.com/ltmoerdani/opencode-copilot-chat) projesindeki sağlayıcı/endpoint yönlendirme yaklaşımını backend tarafında uyarlayan ayrı bir bağdaştırıcı sunar. Bu, VS Code eklentisini Hafize içine kurmaz; model kataloglarını ve OpenCode gateway API protokollerini mevcut sohbet sağlayıcı arayüzüne bağlar.

- **Go:** `HAFIZE_OPENCODE_GO_ENABLED=true` ve `HAFIZE_OPENCODE_GO_API_KEY` ayarlanır. OpenCode Go aboneliği ve plan koşulları geçerlidir.
- **Zen:** `HAFIZE_OPENCODE_ZEN_ENABLED=true` ve `HAFIZE_OPENCODE_ZEN_API_KEY` ayarlanır. Zen kullandıkça öde modelidir; bakiyeyi ve sağlayıcı fiyatlarını OpenCode hesabından kontrol et.
- Anahtarlar yalnızca Hafize sunucusunda tutulur. Tarayıcıya, sağlık yanıtına veya Git deposuna yazılmaz. NVIDIA varsayılan kalır; Go/Zen yalnızca Sağlayıcı menüsünden açıkça seçilince kullanılır.
- GPT/Claude/Gemini ve ilgili model aileleri için Responses, Anthropic Messages, Google GenerateContent ve Chat Completions endpoint'leri model kimliğine göre seçilir. Listeleme beş dakika önbelleğe alınır.
- Bu ilk bağdaştırıcı metin sohbeti içindir: Hafize ajan araçlarını, MCP eylemlerini, görsel girdiyi veya streaming token aktarımını OpenCode'a yönlendirmez. Araç/ajan yetkisi NVIDIA hattında kalır.
- Zen'in üçüncü taraf istemciye kapalı `-free` ve `big-pickle` modelleri listeden çıkarılır. Go'daki `-free` kimlikleri ise yalnızca geçerli Go aboneliği koşulları çerçevesinde listelenebilir; ücretsiz veya sınırsız kullanım garantisi değildir.

Ayrıntılar, çevresel değişkenler ve güvenlik sınırları: [docs/OPENCODE_GATEWAY_INTEGRATION.md](docs/OPENCODE_GATEWAY_INTEGRATION.md).

### OpenRouter ücretsiz model bağlantısı

`OPENROUTER_API_KEY` sunucu gizli değişkeni olarak ayarlanır. `OPENROUTER_MODEL` boş bırakılırsa yerleşik ücretsiz model seçilir; özel model kimliği yalnızca `:free` ile bitiyorsa kabul edilir. İsteklerde OpenRouter'ın sıfır fiyat tavanı ve veri toplamayan sağlayıcı filtresi kullanılır. Hafize ayrıca bu yol için kendi istek hızını sınırlar. Anahtar tarayıcı depolamasına veya Git deposuna yazılmaz.
## Sohbet çalışma alanı

Sidebar içindeki Conversation Workspace, yerel sohbet geçmişini toplu yönetmek için kullanılır. Mevcut tekli sabitleme/adlandırma/dışa aktarma yüzeylerinin yerine geçmez; onları tamamlar.

## Mesaj çalışma alanı

Mesaj Çalışma Alanı, mevcut sohbet içindeki tek tek mesajları yerel olarak kaydetme, geri bildirimleme, notlama, etiketleme, arama, filtreleme, sıralama ve seçerek JSON dışa aktarma yüzeyidir.

- Metadata sohbet metninden ayrı olarak `hafize.message-workspace.v1` anahtarında tutulur; sohbet yeniden kaydedildiğinde işaretler kaybolmaz.
- En fazla 240 kayıt tutulur; not 600, etiket 24 karakter ve mesaj başına 8 etiket ile sınırlıdır.
- Boş not, boş geri bildirim, boş etiket listesi ve kaydedilmemiş durum bir aradayken kayıt tamamen silinir.
- `Ctrl / ⌘ + Shift + B` panel aramasına odaklanır; düzenlenebilir alanlarda kısayol devre dışıdır.
- Dışa aktarma yalnızca seçilen kayıtları JSON olarak indirir; sunucuya veri gönderilmez.

Kontroller `node scripts/test-message-workspace-policy.mjs` ve `node scripts/test-message-workspace-adversarial.mjs` ile çalıştırılır. Ayrıntılar `docs/MESSAGE_WORKSPACE*.md` dosyalarındadır.

## Konuşma dalları

Sohbet içindeki herhangi bir user veya assistant mesajından **Buradan dallandır** ile yeni bir yerel konuşma açılabilir.

- Onay penceresi taşınacak mesaj sayısı, kısa mesaj önizlemesi, özel dal adı ve isteğe bağlı dal notunu gösterir.
- Aktif dal için soy ağacı, üst sohbete dönüş, fork noktası, karşılaştırma ve yerel dal yedeği eylemleri bulunur.
- Tüm dallar merkezi, cihazdaki child dalları arayıp doğrudan açmayı sağlar.
- Yeni dal parent sohbeti değiştirmez; seçilen noktaya kadar mesajların bounded bir kopyasını oluşturur.
- Sidebar altındaki **Konuşma dalları** paneli mevcut sohbetin doğrudan çocuk dallarını gösterir ve tek tıkla açar.
- Ctrl / ⌘ + Shift + F, düzenlenebilir bir alanın dışındayken son mesajdan fork akışını başlatır.
- Fork işlemi kendi başına network isteği yapmaz; ilk API çağrısı kullanıcı yeni mesaj gönderdiğinde mevcut chat akışından gelir.
- Yerel sınırlar: 30 konuşma, parent başına 8 doğrudan dal, 4 dal derinliği ve fork başına 100 mesaj.
- Fork metadata'sı `forkOf`, `forkMessageId` ve `forkDepth` alanlarıyla bounded tutulur.
- Dialog Escape/Tab/Enter erişilebilirlik davranışını destekler.
- Fork verisi `hafize.conversations.v1` içinde tutulur; ayrı network veya telemetry kaydı oluşturulmaz.

Ayrıntılar `docs/CONVERSATION_FORKS*.md` dosyalarındadır.

## İstem Kütüphanesi

İstem Kütüphanesi, tekrar kullanılan prompt'ları cihaz üzerinde saklayıp sohbet composer alanına aktaran yerel yardımcı araçtır.

Desteklenen akış:

- yeni prompt oluşturma, düzenleme ve silme,
- etiketleme ve favorileme,
- başlık/gövde/etiket/değişken araması,
- güncellenen, favoriler, yeni oluşturulan ve başlık sıralaması,
- `{{konu}}` benzeri değişkenleri kullanım sırasında doldurma,
- istem metnini panoya kopyalama veya yeni id ile çoğaltma,
- çoklu seçim, favorileme ve onaylı toplu silme,
- 1 MB sınırlandırılmış JSON import/export,
- 10 güvenli başlangıç istemi ve eksik starter'ları geri yükleme,
- `Ctrl / ⌘ + Shift + P` arama ve `Ctrl / ⌘ + Shift + N` yeni istem kısayolları.

`Kullan` yalnızca `#messageInput` değerini değiştirir; otomatik gönderim yapmaz. Prompt verisi `hafize.prompt-library.v1` altında tutulur ve conversation history ile paylaşılmaz. Ayrıntılar `docs/PROMPT_LIBRARY*.md` dosyalarındadır.

## Akıllı doldurma

Değişken içeren bir istemde `Kullan`, doğrudan aktarım yerine Akıllı doldurma panelini açar. Panel her `{{değişken}}` için bir alan üretir, önizlemeyi yazdıkça günceller ve yalnızca tüm alanlar dolduğunda composer'a aktarır.

- Alan başına 1000, istem başına 12 değişken ve 8000 karakter önizleme sınırı vardır.
- Sık kullanılan değer kümeleri istem başına en fazla 6 "değişken seti" olarak cihazda saklanır; anahtar `hafize.prompt-library.smart-fill.v1.<istem-id>` biçimindedir.
- Panel `role="dialog"` ile açılır, Tab odağını içeride tutar, `Escape` ile kapanır ve odağı paneli açan düğmeye geri verir.
- Aktarım composer'ı doldurur, submit etmez ve istemin kullanım sayacını (`useCount`) artırır.
- `/prompt` komut paleti aynı istemleri composer içinden arayıp seçmeyi sağlar.

Değişken değerleri ve setleri yalnızca cihazda tutulur; sunucuya gönderilmez. Ayrıntılar `docs/PROMPT_SMART_FILL*.md` dosyalarındadır.

## Akıllı görünümler

Prompt Library içindeki arama, etiket, favori ve sıralama durumları isimlendirilmiş yerel görünümler olarak saklanabilir.

- `tag:`, `-tag:`, `is:favorite`, `has:variable` ve `used:>=3` gibi sorgu operatörleri desteklenir.
- En fazla 24 görünüm, 20 kullanım geçmişi ve 300 KB görünüm yedeği tutulur.
- Görünüm sabitlenebilir, çoğaltılabilir, yeniden adlandırılabilir, dışa aktarılabilir ve geri yüklenebilir.
- Hızlı sorgu oluşturucu filtreleri form üzerinden üretir; Ctrl / ⌘ + Shift + Q ile odaklanabilir.
- Son kullanılan görünümler tek tıkla yeniden uygulanabilir.
- Görünüm sağlığı paneli bozuk/duplicate kayıtları tarar; güvenli onarım öncesinde checkpoint oluşturur ve son onarım geri alınabilir.
- Tüm görünüm ve geçmiş verileri cihazdaki local storage alanında tutulur; yeni backend, telemetry veya credential storage eklenmez.

Ayrıntılar `docs/PROMPT_SMART_VIEWS*.md` dosyalarındadır.

## Model ve ajan tercihleri

Composer içindeki model ve ajan seçimleri cihaz üzerinde hatırlanabilir ve sık kullanılan kombinasyonlar profil olarak kaydedilebilir.

- Son geçerli model ve ajan seçimi yeniden açılışta geri yüklenir.
- En fazla 6 profil tutulur; profil adı, model, ajan ve araç modu birlikte saklanır.
- Profiller uygulanabilir, yeniden adlandırılabilir, çoğaltılabilir veya onayla silinebilir.
- Tercihler paneli Ctrl / ⌘ + Shift + M ile açılır; Escape ve Tab odak yönetimi desteklenir.
- JSON dışa aktarma ve içe aktarma 200 KB ile sınırlıdır; import açık onaydan önce mevcut state'i değiştirmez.
- Veriler hafize.model-preferences.v1 altında tutulur; yeni network, telemetry veya credential saklama alanı yoktur.
- Profil uygulamak yalnız seçimleri değiştirir; sohbet mesajı göndermez.

Ayrıntılar docs/MODEL_PREFERENCES*.md dosyalarındadır.

## GitHub çalışma alanı

GitHub çalışma alanı, sunucu tarafındaki allowlist ile izin verilen repository'leri Hafize içinden salt-okunur incelemek için kullanılır.

- Repository özeti, varsayılan branch, branch listesi, commit geçmişi ve PR listesi okunabilir.
- Dosya görünümü güvenli path normalizasyonu, hassas dosya engeli ve plaintext credential kontrolünü mevcut GitHub read policy ile birlikte uygular.
- Tarayıcı GitHub token'ı görmez; istekler same-origin /api/github/workspace endpoint'ine gider ve endpoint production oturum koruması arkasındadır.
- UI yalnızca GET kullanır; branch oluşturma, commit, PR açma/merge etme ve silme işlemleri bu yüzeyde bulunmaz.
- Son repository/ref/path durumu sadece sessionStorage içinde tutulur; token veya GitHub yanıtı kalıcı browser storage'a yazılmaz.
- Ctrl / ⌘ + Shift + G repository alanına odaklanır.

GitHub çalışma alanı özel kontrolü:

```bash
node scripts/test-github-workspace-api.mjs
node scripts/test-github-workspace-security.mjs
node scripts/test-github-workspace-ui.mjs
node scripts/test-github-workspace-contract.mjs
```

Ayrıntılar docs/GITHUB_WORKSPACE*.md dosyalarındadır.

GitHub çalışma alanı ayrıca dizin listeleme, iki ref arasında salt-okunur karşılaştırma ve seçilen commit veya PR için ayrıntı okuma araçları sağlar. Hızlı işlemler son repository seçimini oturum içinde hatırlar, görünür sonucu kopyalamaya ve PR durumunu değiştirmeden filtrelemeye izin verir.

## GitHub App ile sohbetten geliştirme (ayrı dal ve taslak PR)

Hafize sohbet ajanı, GitHub App ve oturum-içi kullanıcı onayı etkinse `github_develop` aracını kullanarak Git komutu veya paket kurma gerektirmeden sadece izinli `hafize/auto-*` dalında dosya değişikliği ve taslak PR hazırlayabilir. Her GitHub yazması için ayrı onay alınır. Varsayılan ajan erişimi yalnız `umitalgan061-sudo/hafize` deposudur; **Retake bu aşamada kapsam dışındadır**. Ayrıntılar: [GITHUB_AGENT_DEVELOPMENT](docs/GITHUB_AGENT_DEVELOPMENT.md).

## GitHub güvenli yazma

GitHub workspace içinde ayrı bir güvenli yazma paneli branch oluşturma, non-default branch üzerinde dosya commit etme ve pull request açma işlemlerini açık kullanıcı onayıyla destekler.

- Yazma allowlist'i HAFIZE_GITHUB_WRITE_REPOS ile read allowlist'ten ayrı tutulur.
- Onaydan önce yalnız plan/önizleme hazırlanır; gerçek GitHub write çağrısı yapılmaz.
- Server iki dakikalık, tek kullanımlık ve payload fingerprint'ine bağlı bir approval ticket üretir.
- Varsayılan branch'e doğrudan commit, secret/credential yolları ve .github/workflows yazımı engellenir.
- Commit içeriği ve mesajında plaintext credential tespiti uygulanır.
- Merge, force-push ve destructive delete işlemleri bu yüzeyde yoktur.
- Son başarılı write işlemleri yalnız sessionStorage içinde repository/target/zaman/reference metadata'sı olarak tutulur; içerik ve token saklanmaz.

Ayrıntılar docs/GITHUB_WRITE*.md dosyalarındadır.

**GitHub App kimliği:** Hafize, sunucuda tanımlanan installation credentials ile `hafize-umitalgan[bot]` olarak onaylı dosya commit'leri ve PR oluşturabilir. Güvenli yerel Windows kurulum kılavuzu: [`docs/GITHUB_APP_LOCAL_BACKEND.md`](docs/GITHUB_APP_LOCAL_BACKEND.md). Firebase Hosting'deki statik uygulama bu yerel backend'e otomatik bağlanmaz.

## Bağlantılar çalışma alanı

Bağlantılar çalışma alanı, GitHub, Google/Gmail ve Canva connector'larının sunucu tarafındaki durumunu tek yerde gösterir.

- GitHub salt-okunur çalışma alanının hazır olma durumunu ve izinli okuma yeteneklerini gösterir.
- Gmail ve Canva için mevcut kullanıcı bağlantısının bağlı, bağlı değil, devre dışı veya oturum gerekli durumunu gösterir.
- Durumlar mevcut `/api/health`, `/api/connectors/gmail/status` ve `/api/connectors/canva/status` endpoint'lerinden okunur.
- Yenileme istekleri yalnızca same-origin GET kullanır; timeout ve refresh cooldown guard'ları vardır.
- Connector yanıtları browser storage'a yazılmaz; gizle/göster tercihi yalnız sessionStorage'da tutulur.
- Panel credential, OAuth secret veya token göstermez; branch/commit/PR merge gibi yazma işlemleri bu yüzeyde bulunmaz.
- “Tanı özetini kopyala” yalnız güvenli durum metinlerini panoya aktarır.

Ayrıntılar `docs/CONNECTOR_HUB*.md` dosyalarındadır.

## Zamanlanmış Görev Önizlemesi

“Görevi planla” eylemi artık önce yerel bir önizleme penceresi açar. Ajan, görev metni, çalıştırma zamanı ve maksimum deneme sayısı onaylanana kadar schedule API'ye gönderilmez.

- Önizleme ilk submit olayını capture aşamasında durdurur; mevcut typed workspace POST handler'ı korunur.
- “Düzenle” form değerlerini değiştirmeden önizlemeyi kapatır.
- “Onayla ve planla” tek kullanımlık submit bypass ile mevcut API akışını bir kez çalıştırır.
- `Escape` kapatır, `Tab` odağı dialog içinde tutar, `Ctrl / ⌘ + Enter` onaylar.
- Preview modülü kendi network isteğini, storage kaydını veya credential erişimini yapmaz.

Ayrıntılar `docs/SCHEDULED_TASK_PREVIEW*.md` dosyalarındadır.

## Tekrar Planlama

Planlanmış, tamamlanmış, başarısız veya iptal edilmiş görevlerde Tekrar planla eylemi bulunur. Ajan, görev metni, deneme sayısı ve en az 5 dakika ileri alınmış yeni çalışma zamanı forma aktarılır; form otomatik gönderilmez ve doğrudan ağ isteği yapılmaz. Ardından aynı görev planlama önizlemesi açılır.\n\nAyrıntılar `docs/SCHEDULED_TASK_DUPLICATE*.md` dosyalarındadır.\n\n## Görev Şablonları ve Hızlı Planlama

## Planlama Yedekleme ve Durum Özeti

## Görev Taslakları ve Başlangıç Seti

## Görev Özeti ve Hızlı Eylemler

Görev panelinde toplam, yaklaşan, çalışan ve başarısız görevlerin yerel özeti ile en yakın üç planlı görev gösterilir. Satırlardan görev metni veya Trace ID açık kullanıcı eylemiyle panoya kopyalanabilir. Bu yardımcılar yeni HTTP isteği oluşturmaz.


Görev formunda açık kullanıcı eylemiyle yerel taslak kaydedilip geri yüklenebilir. Taslak 24 saat sonra geçersiz olur ve çalıştırma zamanı bilinçli olarak saklanmaz. Ctrl / ⌘ + Alt + S kısayolu yalnız form dışındayken çalışır. Ayrıca seçili ajanla kullanılabilen altı başlangıç görev şablonu vardır; bu seçenekler otomatik kayıt oluşturmaz.

Şablonlar 200 KB sınırıyla JSON olarak yedeklenebilir ve geri yüklenebilir. Tüm bu yardımcılar doğrudan schedule API çağrısı yapmaz; gerçek planlama Preview onayı üzerinden mevcut workspace'e bırakılır.


Görev şablonları için açıkça tetiklenen Yedeği indir/Yedeği içe aktar akışı vardır; en fazla 12 şablon korunur ve 200 KB üstü dosyalar reddedilir. Görev listesinde Planlandı, Çalışıyor, Tamamlandı, Başarısız ve İptal edildi sayaçları görünür. Preview içinde son işlemler yalnız sayfa belleğinde tutulur; kalıcı activity log oluşturulmaz.

Ayrıntılar `docs/SCHEDULED_TASK_TEMPLATES_BACKUP*.md`, `docs/SCHEDULED_TASK_STATUS_SUMMARY.md` ve `docs/SCHEDULED_TASK_PREVIEW_ACTIVITY*.md` dosyalarındadır.


Görevler panelinde kullanıcı tarafından açıkça kaydedilen yerel görev şablonları bulunur. En fazla 12 şablon; ad, görev metni, ajan ID'si ve maksimum deneme sayısını içerir. Uygula yalnız formu doldurur; POST başlatmaz.

Hızlı zaman seçenekleri 5 dakika, 30 dakika, 1 saat ve yarın 09:00 değerlerini forma taşır. Görev listesinde yerel arama ve yakın/uzak tarih, durum ve göreve göre sıralama da bulunur. Bu yardımcı yüzeyler schedule API'sine yeni endpoint eklemez ve preview/onay akışını devre dışı bırakmaz.

Ayrıntılar `docs/SCHEDULED_TASK_TEMPLATES*.md` ve `docs/SCHEDULED_TASK_PLANNING.md` dosyalarındadır.

## Zamanlanmış Görevler

Görevler çalışma alanı, mevcut schedule HTTP API üzerinden authenticated kullanıcıya tek seferlik görev planlama, listeleme ve iptal etme yüzeyi sağlar.

- `/api/schedules` GET/POST ve `/api/schedules/:id` DELETE kullanılır.
- Ajan, task metni, gelecek tarih/saat ve 1–5 maksimum deneme seçilebilir.
- Günlük özet, satış özeti, kod incelemesi, araştırma özeti, haftalık plan ve kontrol listesi hızlı şablonları vardır.
- Durum filtreleri Planlandı, Çalışıyor, Tamamlandı, Başarısız ve İptal edildi olarak ayrılır.
- Planlanan görevlerde kalan süre göstergesi bulunur ve panel açıkken liste periyodik yenilenir.
- `Ctrl / ⌘ + Shift + T` ile görevler paneli açılır; düzenlenebilir alanlarda kısayol devre dışıdır.
- Görev içeriği browser storage'a otomatik kopyalanmaz ve schedule API response'ları service worker cache'lenmez.
- Server authentication, ownership, credential policy ve state transitions değiştirilmez; UI bunları yeniden uygulamaya çalışmaz.
- Ayrıntılar `docs/SCHEDULED_TASKS_*.md` dosyalarındadır.


## Runtime 2.0: gözlemlenebilirlik ve üretim dayanıklılığı

Çalışma zamanı katmanı artık bounded ve gizlilik odaklı runtime ölçümleri üretir. Her istek için `X-Hafize-Request-Id` verilir; metrikler route cardinality sınırı, durum kodu sayaçları, aktif istekler, iptal edilen istekler, gecikme histogramları, NVIDIA upstream hata/aktiflik sayaçları ve process memory özeti içerir. Ham istek gövdesi, kullanıcı mesajı, credential veya token metriklere yazılmaz.

Kubernetes/reverse-proxy benzeri ortamlarda `/api/health/live` liveness, `/api/health/ready` readiness kontrolüdür. Readiness bloklu/unknown ise HTTP 503 döner. Ayrıntılı `/api/metrics` endpoint'i varsayılan olarak kapalıdır; yalnızca `HAFIZE_METRICS_TOKEN` tanımlandığında doğru Bearer token ile açılır.

HTTP runtime ayrıca CSP, Cross-Origin Isolation ve resource policy başlıklarını uygular. Statik dosyalarda ETag/304 desteği vardır; fingerprint içeren Vite çıktıları uzun ömürlü immutable cache başlıkları kullanır.

Yeni kalite kapısı `npm run test:modernization` ile doğrulanır ve `npm run check:modern` zincirine bağlıdır. GitHub Actions, Node.js 24 LTS ve güncel Node.js Current hattında typecheck, test, build ve audit kontrollerini çalıştırır.

## Test

```bash
npm run precheck
npm run check
```

`npm run check` (ve eş komut `npm test`) `scripts/` altındaki tam regresyon
kapısını çalıştırır. Bu kapı CI'da koşmadığı için TypeScript migration sırasında
sessizce çürümüştü; `scripts/test-check-suite-integrity.mjs` artık her paketin
çalışabilir olduğunu `check:modern` zinciri içinden doğrular. Turun ayrıntıları
ve kalan iş `docs/CHECK_SUITE_REPAIR.md` dosyasındadır.

Scheduled Tasks özel kontrolleri:

```bash
node scripts/test-scheduled-tasks-contract.mjs
node scripts/test-scheduled-tasks-source.mjs
node scripts/test-scheduled-tasks-security.mjs
node scripts/test-scheduled-tasks-time-and-errors.mjs
node scripts/test-scheduled-tasks-ui.mjs
node scripts/test-scheduled-tasks-keyboard.mjs
node scripts/test-scheduled-tasks-countdown.mjs
node scripts/test-scheduled-tasks-pwa.mjs
node scripts/test-scheduled-tasks-index-and-sw.mjs
node scripts/test-scheduled-tasks-regression.mjs
```

Conversation Workspace özel kontrolleri:

```bash
node scripts/test-conversation-workspace.mjs
node scripts/test-conversation-workspace-adversarial.mjs
node scripts/test-conversation-workspace-data-compat.mjs
node scripts/test-conversation-workspace-keyboard.mjs
```

Mesaj Workspace özel kontrolleri:

```bash
node scripts/test-message-workspace-policy.mjs
node scripts/test-message-workspace-source.mjs
node scripts/test-message-workspace-adversarial.mjs
node scripts/test-message-workspace-compatibility.mjs
node scripts/test-message-workspace-keyboard.mjs
node scripts/test-message-workspace-runtime.mjs
node scripts/test-message-workspace-export.mjs
node scripts/test-message-workspace-regression.mjs
```

Production hardening için ayrıca:

```bash
node scripts/test-production-hardening.mjs
```

### TypeScript migration release gates

Modern kontroller typed runtime ve browser girişlerini ayrıca doğrular:

```bash
node scripts/test-typescript-entrypoints-release.mjs
node scripts/test-typescript-security-entrypoints.mjs
```

Bu gate'ler production entry'nin `server.ts` olduğunu, typed browser artifact'larının Vite üzerinden geldiğini, legacy browser girişlerinin HTML'den çıkarıldığını ve güvenlik çekirdeğinin TS kaynaklarını doğrular.

## TypeScript modernizasyonu
### Smart Insert TypeScript dalgası

Prompt Smart Insert'in dokuz legacy browser modülü TypeScript-first unified browser entrypoint'e taşındı. Değişken doldurma, profil, preset, öneri, geçmiş, aktivite ve klavye akışları aynı local-storage sözleşmeleriyle korunur; eski `.js` kaynakları artık üretimden çıkarılmıştır. Vite bu modülleri `typed-build/legacy-app.js` içinde paketler ve PWA shell `v55` çıktıyı cache'ler. Migration release gate'i `npm run test:prompt-smart-insert-ts` ile çalışır.


Hafize'nin üretim runtime'ı TypeScript tabanına geçirilirken browser tarafındaki büyük çalışma alanları da Vite üzerinden derlenen typed entrypoint'lere taşınıyor. Bu migration dalgasında Markdown Renderer ve Conversation Workspace kaynakları `public/*.ts`, Message Workspace, Prompt Library ve Scheduled Tasks kaynakları `public/typed/*.ts` altında tutuluyor; HTML üretimde `typed-build/*.js` çıktısını yüklüyor.

Toolchain TypeScript 7.0.2, Vite 8.3.0 ve Vitest 5.0.1 ile pinlenmiştir. Node.js 24.21+ LTS üretim tabanıdır. Legacy `.js` dosyaları yalnızca geriye dönük uyumluluk köprüsü olarak kalır ve yeni uygulama mantığı içermez. Migration sözleşmeleri `scripts/test-typescript-ui-wave.mjs`, `scripts/test-typescript-entrypoints-release.mjs` ve `scripts/test-legacy-entry-contract.mjs` ile korunur.


## Asistan yanıtı kontrolü

Sohbet içindeki son Hafize yanıtı için Yeniden üret, Kopyala ve yerel geri bildirim eylemleri bulunur.

- Yeniden üret yalnız konuşmanın son assistant yanıtında etkinleşir ve aynı kullanıcı/ajan/model bağlamını kullanır.
- Yönergeyle yeniden üret, Daha kısa / Daha detaylı / Daha resmi / Madde madde preset'leri veya en fazla 600 karakterlik özel yönerge kullanabilir.
- Başarılı yeni yanıt, önceki yanıtı en fazla 3 alternatiften oluşan yerel geçmişte saklar.
- Varyantlar paneli önceki cevapları incelemeye ve herhangi birini mevcut cevap yapmaya izin verir.
- Önceki yanıtı getir son saklanan alternatifi geri alır; eski içerik kaybolmaz.
- 👍 / 👎 işaretleri yalnız cihazdaki conversation kaydına yazılır; telemetry gönderilmez.
- Yanıt altında model, ajan, araç modu ve üretim süresi gibi güvenli metadata gösterilebilir.
- Regeneration başarısız olursa mevcut yanıt geri yüklenir.
- Hiçbir yanıt eylemi composer formunu otomatik göndermez.
- Alternatif geçmişi API requestMessages içine dahil edilmez.
- Service worker response içeriğini cache'lemez.

Ayrıntılar docs/CHAT_RESPONSE_REGENERATION*.md dosyalarındadır.

## Çalışma alanı yedeği

Yerel çalışma alanındaki kullanıcı verilerini seçmeli olarak JSON yedeğine çıkarabilir ve section bazında geri yükleyebilirsin. Sohbetler, mesaj workspace'i, prompt library, collections, revisions, Smart Fill değerleri, model tercihleri, composer history ve yerel görev şablonları desteklenir.

Yedek dosyası cihazda oluşturulur; server task kayıtları, API/OAuth token'ları, session state ve credential alanları dışarıda tutulur. Export 2 MB ile sınırlıdır ve SHA-256 bütünlük bilgisi taşır. Import önce preview ve integrity kontrolünden geçer, ardından açık kullanıcı onayıyla seçilen alanları geri yükler. Restore hatasında mevcut raw localStorage değerleri için rollback denenir.

Kısayol: Ctrl / ⌘ + Shift + Y.

Özel doğrulama:
```bash
npm run test:workspace-backup
```

## Yerel Veri ve Gizlilik Merkezi

Ayarlar içindeki **Yerel veri ve gizlilik** paneli, bu tarayıcıdaki Hafize localStorage yüzeylerinin metinlerini göstermeden envanterini çıkarır.

- Bilinen sohbet, mesaj, prompt, koleksiyon, revizyon, Smart Fill, model tercihi, composer geçmişi ve görev şablonu alanlarının yaklaşık boyutu gösterilir.
- Bilinmeyen localStorage anahtarları yalnız sayaç olarak görünür; uygulamanın tanımadığı alanlar toplu temizlemeye dahil edilmez.
- Tek bir veri yüzeyi temizlenebilir veya yalnız kullanıcı verileri topluca temizlenebilir; tüm bilinen alanları temizlemek için ikinci bir `TEMIZLE` onayı gerekir.
- Gizlilik raporu yalnız kimliksiz yüzey özeti, sayaç, byte ve tarayıcı depolama tahminini içerir; prompt, mesaj, token veya credential içeriği rapora yazılmaz.
- Tarayıcı `navigator.storage.estimate()` destekliyorsa kullanılan/kota bilgisi ayrıca gösterilir.
- `Ctrl / ⌘ + Shift + R` düzenlenebilir alanların dışındayken gizlilik merkezine odaklanır.
- Panel kendi başına network, telemetry, fetch, XHR veya WebSocket çağrısı yapmaz.

Özel kontroller:
```bash
node scripts/test-settings-privacy-inventory.mjs
node scripts/test-settings-privacy-clear.mjs
node scripts/test-settings-privacy-safety.mjs
node scripts/test-settings-privacy-report.mjs
node scripts/test-settings-privacy-accessibility.mjs
```

Ayrıntılar `docs/SETTINGS_PRIVACY*.md` dosyalarındadır.

### Yerel veri kontrolleri

Privacy Center ayrıca veri yüzeyi arama, ada/boyuta göre sıralama, yalnız dolu yüzeyleri gösterme ve yüzey bazında içeriksiz özet kopyalama sağlar. Tercihleri sıfırlama kullanıcı verilerini korur; bilinen tüm alanların temizlenmesi iki aşamalı onay gerektirir.

Feature doğrulaması:
```bash
node scripts/run-checks.mjs --filter=settings-privacy
```

## Sistem Sağlığı

Sistem Sağlığı kartı GET /api/health üzerinden typed readiness özeti gösterir.

- Kimlik doğrulama, PWA, Skills, bellek, zamanlama, bağlantılar, model ve release durumları görünür.
- Manuel yenileme, 60 saniyelik yenileme ve 8 saniyelik timeout koruması vardır.
- Güvenli özet panoya kopyalanabilir; secret, token ve credential içeriği kopyalanmaz.
- UI browser storage kullanmaz ve health API cevapları service worker cache'lenmez.

Ayrıntılar docs/SYSTEM_READINESS.md ve docs/TYPESCRIPT_READINESS_WAVE.md dosyalarındadır.

## Codex ile geliştirme

Depo kökündeki `AGENTS.md`, Codex App/CLI ve diğer kodlama ajanlarına kalıcı proje talimatları verir. Hafize'nin mevcut mimarisini, ücretsiz kullanım sınırlarını, test kapılarını, dal/PR akışını ve yayın güvenliğini açıklar. OpenAI Platform seçeneklerinin neden bazıları şu an etkinleştirilmediği için [OpenAI Platform benimseme kararına](docs/OPENAI_PLATFORM_ADOPTION.md) bakın.

## Güvenlik

Secret, token, `.env`, runtime data ve şifreli dosyalar repoya eklenmemelidir. GitHub/Gmail/Canva gibi dış servislerde yazma veya silme işlemleri açık kullanıcı onayı ve dar yetki politikalarıyla çalışmalıdır. Self-development değişiklikleri branch + Pull Request akışıyla yapılmalıdır; repository'nin ayrıntılı kuralları için `HAFIZE_RULES.md` dosyasına bakın.

## Mimari not

`server.ts` uygulamanın HTTP/API runtime'ıdır. `lib/production-guard.ts` public çalıştırma giriş noktasına preloaded olarak kimlik doğrulama, CSRF ve rate limit sınırlarını ekler. Tarayıcı tarafında `public/typed/*.ts` kaynakları Vite ile derlenir; erişim anahtarları server-side kalır.
## TypeScript runtime migration

Server çekirdeğinin güvenlik, agent, tool, model ve schedule sınırları TypeScript 7 strict mode ile çalışır. Node.js 24.21.0+ production hedefidir; Vite 8.3 ve Vitest 5 build/test zincirinin parçasıdır. Kalan .mjs modülleri güvenli kademeli migration için yaprak bağımlılık olarak korunur. Ayrıntılar: docs/TYPESCRIPT_MIGRATION.md, docs/TYPESCRIPT_ARCHITECTURE.md ve docs/TYPESCRIPT_TEST_MATRIX.md.

## İçe aktarma güvenliği ve kütüphane sağlığı

Prompt Library içe aktarma akışı dosyayı yazmadan önce güvenli bir önizleme üretir. Kayıt sayısı, geçersiz kayıtlar, ID çakışmaları ve kapasite etkisi kullanıcıya gösterilir; açık onay olmadan storage değiştirilmez.

- JSON dosyaları en fazla 1 MB olabilir; mevcut kütüphane en fazla 120 istem tutar.
- Çakışan prompt ID'leri mevcut kaydın üzerine yazılmaz; yeni bir ID ile korunur.
- Kütüphane Sağlığı paneli bozuk kayıtları, yinelenen ID'leri, geçersiz kullanım sayaçlarını ve koleksiyon/revizyon yetimlerini raporlar.
- Güvenli onarım yalnızca kullanıcı onayıyla çalışır. Yinelenen kayıtlar yeni ID ile korunur; yetim ilişkiler geçerli prompt ID'lerine göre sınırlandırılır.
- Geçersiz kayıtları kaldırma işlemi kalıcı silme yerine cihaz üzerindeki karantinaya taşır; Karantinayı geri al ile tekrar denenebilir.
- Yedek indir eylemi prompt, collection ve revision verilerini tek recovery JSON dosyasında dışa aktarır; sunucuya gönderilmez.
- Import/diagnostics katmanları fetch, XHR, WebSocket veya telemetry kullanmaz.

Ayrıntılar docs/PROMPT_LIBRARY_IMPORT_*.md ve docs/PROMPT_LIBRARY_DIAGNOSTICS_*.md dosyalarındadır.

### Import ve diagnostics kontrolleri

node scripts/test-prompt-library-safety-final-gate.mjs
node scripts/test-prompt-library-import-preview.mjs
node scripts/test-prompt-library-import-pwa.mjs
node scripts/test-prompt-library-diagnostics.mjs
node scripts/test-prompt-library-repair-checkpoint.mjs
node scripts/test-prompt-library-quarantine.mjs

İçe aktarma önizlemesi normal JSON yedeklerinin yanında recovery snapshot içindeki prompts alanını da tanır. Diagnostics paneli repair öncesi etki özeti gösterir; güvenli repair checkpoint üretir, geçersiz kayıtları karantinaya taşıyabilir ve son repair'i geri alabilir. Rapor ve repair planı prompt metinlerini içermeyen özet biçimde panoya kopyalanabilir.

### Bulut tabanlı Hafize (Windows/USB kurulumu gerekmez)

Render backend resmi NVIDIA NIM API'sini kullanır; GitHub kaynak kodunu tutar. Model ağırlıkları NVIDIA altyapısında çalışır, GitHub/Firebase/Render Free üzerinde indirilmez veya saklanmaz. Bu mimari kullanıcının cihazı kapalıyken de çalışır (Render Free uyku ve NVIDIA kota sınırları geçerlidir).

Varsayılan genel model zinciri Mistral Large 4 (1T toplam, 52B aktif) ile başlar; Nemotron 3 Ultra (550B) ikinci adaydır. Hızlı sesli sohbet hattı Bolt/Lightning/Flash gibi uygun hızlı modelleri önce dener; uzmanların ölçülmüş yönlendirme sonuçları ve operatörün HAFIZE_MODEL_CHAIN ayarı korunur. Bir adayın katalogda bulunması gerçek API erişimi anlamına gelmez. Model Laboratuvarı ve çalışma zamanı sonuçlarıyla erişim doğrulanmalıdır.

Kimi K3.1 Pro (2.8T): NVIDIA model kartında önizleme mevcut, ancak 2026-11-30 itibarıyla Build sayfası programatik API erişimini açıkça kapalı olarak belirtiyor. Bu nedenle varsayılan zincire alınmaz. Ücretli sağlayıcı veya otomatik ücretli geçiş eklenmemiştir.

- https://build.nvidia.com/mistralai/mistral-large-4-1t-a52b
- https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b
- https://build.nvidia.com/moonshotai/kimi-k3_1-pro
- https://render.com/docs/compute-plans

Önceki taşınabilir başlatıcı kaynak geçmişinde kalır; canlı arayüz artık cihazın localhost:8080 servisine bağlanmaz. Mevcut sunucu tarafı Ollama/NIM desteği değişmez ve varsayılan olarak kapalıdır.

### İkinci Upstash Redis hesabı

İkinci ücretsiz Redis veritabanının güvenli kurulumu ve veri ayrımı: [docs/UPSTASH_SECONDARY_DATABASE.md](docs/UPSTASH_SECONDARY_DATABASE.md).

## Yerel Chromium tarayıcı (Windows)
Kent Rehberi için bulut belleği yetersizse, [yerel tarayıcı yardımcı uygulamasını](docs/LOCAL_BROWSER_COMPANION.md) çalıştırıp Hafize panelinden eşleştirebilirsin. Ücretsizdir; bilgisayarın açık olmalı. Bu ilk sürüm yalnızca izinli Kent Rehberi adresini destekler.
