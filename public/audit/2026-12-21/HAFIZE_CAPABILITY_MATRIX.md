# Hafize — Yetenek ve Araç Matrisi

**Tarih:** 21 Aralık 2026  
**Kaynak sürüm:** `11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76`

## Durum ölçeği

- **A — ÇALIŞIYOR:** gerçek çağrı/test başarılı.
- **B — KISMEN ÇALIŞIYOR:** bir parçası test edilmiş; uçtan uca veya canlı kabul eksik.
- **C — YAPILANDIRILMIŞ AMA TEST EDİLMEMİŞ:** kod ve yapılandırma yolu var, gerçek çağrı yok.
- **D — KODDA VAR AMA ENTEGRASYON EKSİK:** kod var, gerekli runtime/cihaz/servis bağlantısı yok veya bekliyor.
- **E — MEVCUT DEĞİL:** gerekli ürün yeteneği yok.
- **F — ERİŞİLEMİYOR:** oturum/izin/çalışma alanı kısıtı nedeniyle kontrol edilemedi.

**Önemli:** Durum kodu, uygulamanın kaynak ve mevcut kanıtına ilişkindir; aynı isimli ChatGPT connector aracı Hafize'nin kendi backend aracı sayılmaz.

## A. Çekirdek platform ve araçlar

| Yetenek / araç | Kaynak | Durum | Kanıt | Eksik / sınırlama |
|---|---|---:|---|---|
| GitHub repo keşfi ve okuma (bu denetim oturumu) | GitHub connector | A | `get_repo`, `fetch_file`, `search_commits` çağrıları başarılı. | Salt-okunur denetim dışında yazma eylemi yapılmadı. |
| Hafize GitHub okuma | `github_read_file`, `github_inspect` | B | `tool-runtime.ts`, `runtime-capabilities.ts`; Hafize repo okunabilir. | Hafize uygulama runtime token/allowlist ve oturum testi yok. |
| Hafize GitHub geliştirme | `github_develop`, `github_development` | C | Tool katalog ve GitHub write kodları var. | Hafize backend izin durumu ve gerçek PR/branch akışı test edilmedi. |
| Hafize GitHub release | `github_release` | C | Release aracı ve CI/release workflow tanımlı. | Canlı deploy doğrulaması bu denetimde yapılmadı. |
| Dosya çalışma alanı | `workspace_files` | C | list/read/write sözleşmesi; context servis fonksiyonu varsa kullanılabilir. | Bu ChatGPT oturumunda kullanıcının yerel Hafize workspace'i yok. |
| Yerel SQLite çalışma alanı | `workspace_sqlite` | C | Kod ve test izin listesinde. | Kullanıcının gerçek yerel DB'sine erişilmedi. |
| SQLite platform DB | `lib/hafize-db.ts` | B | SQLite/FTS5 şeması ve CI testleri. | Render `/tmp` geçici; üretim DB satırları bu oturumdan okunmadı. |
| Kabuk komutu | `shell_run` | C | Kısıtlı çalışma klasörü ve onay kuralı belgeli. | Gerçek kabuk komutu çalıştırılmadı; yazma/çalıştırma için kullanıcı onayı. |
| Yerel sunucu yönetimi | `localhost_start/list/stop` | C | `lib/localhost-servers.ts`; yalnız loopback 127.0.0.1. | Fiziksel kullanıcının bilgisayarında test edilmedi. |
| Test runner | `test_run`, `test_read_result` | B | Kod sözleşmesi ve 7 test; repo CI tam suite geçti. | Hafize ürün aracı bu oturumdan çağrılmadı. |
| Salt-okunur Git | `git_run` | C | Dev tools belgesi; push/commit/reset engelleniyor. | Gerçek ürün workspace içinde test edilmedi. |
| Uygulama health | `project_health` | C/F | `lib/project-delivery-health.ts` var. | Hafize oturum ve Render çalışma alanı olmadığı için çağrı sonucu yok. |
| Runtime capability snapshot | `/api/capabilities` | F | `runtime-capabilities.ts` ve platform endpoint'i. | Auth gerektirir; gerçek `availableTools` listesi alınmadı. |

## B. Model ve çok modlu yetenekler

| Yetenek | Kaynak | Durum | Kanıt | Eksik / sınırlama |
|---|---|---:|---|---|
| NVIDIA NIM sohbet | `model-router.ts` | C | Varsayılan model zinciri, cooldown, 429/5xx/degraded fallback. | Gerçek API çağrısı yok; CI testinde NVIDIA not configured. |
| Groq sohbet | Groq provider ve budget modülleri | C | GPT-OSS 120B/20B ve Qwen 3.8-27B kimlikleri kodda. | Gerçek API çağrısı yok; CI testinde Groq not configured. |
| OpenRouter ücretsiz rota | `max_price=0` belgeli yönlendirme | C | Ücretsiz model rotası fiyat filtresiyle kodda. | Gerçek fiyat/erişim çağrısı yapılmadı. |
| OpenAI son çare | `lib/openai-free-credit-fallback.ts` | C | PR #1700 merged, CI yeşil. | Varsayılan kapalı, gerçek promo kredisi doğrulanmadı, API isteği yapılmadı. |
| Ollama yerel model | `local-ollama-provider` | D | Opt-in loopback provider yolu var. | Kullanıcının bilgisayarındaki Ollama durumu bilinmiyor. |
| AMD / ayrılmış GPU yolu | Mimari notları | C | Sağlayıcı adaptörü/rota belgeli. | Gerçek GPU ve hesap kredisi doğrulanmadı. |
| Embedding | `models.embed`, `memory-backend.ts` | B | Embedding yazma, backfill, migration ve unit test var. | Üretim embedding model durumu ve indeks kapsamı alınmadı. |
| Vision | `vision_analyze`, `NEMOTRON_SUPER_VL`, `LLAMA_VISION_11B` | C | Tool/ID ve image payload sözleşmeleri var. | Bu oturumda görüntü ile gerçek model çağrısı yok. |
| Görsel üretimi | `image_generate` | C | Media tool ve provider error testleri var. | Gerçek üretim isteği yapılmadı. |
| ASR/TTS | NIM specialists, browser/device voice | B/D | İstemci ses davranış testleri; iPhone microphone loop testleri. | Gerçek telefon hoparlörü doğrulaması yok; wake-word modeli yok. |
| Video anlama | Görsel/sayfa medya altyapısı | D | Video/file türleri ve medya araçları kısmen var. | Gerçek video frame/audio uçtan uca testi doğrulanmadı. |

## C. Hafıza, ajan ve görev

| Yetenek | Kaynak | Durum | Kanıt | Eksik / sınırlama |
|---|---|---:|---|---|
| Semantic/episodic/procedural bellek | `memory-backend.ts` | B | Üç tür ve 15 backend testi. | Gerçek owner verisi okunmadı. |
| Şifreli uzun dönemli bellek | `envelope-crypto.ts`, `memory-backend.ts` | B | AES-GCM şifreleme, owner scope, şifreli embedding. | Render restart sonrası canlı kayıt bütünlüğü sahibiyle test edilmedi. |
| BM25/FTS hibrit arama | `memory-backend.ts`, `hafize-db.ts` | B | FTS token indeksi ve dense/sparse RRF. | Gerçek hatırlama precision/recall ölçümü yok. |
| Hafıza reindex/backfill | `backfillEmbeddings`, migration endpoint | B/C | 15 dakikada 8 embedding backfill ve explicit migration yolu. | Runtime coverage ve model hedefi bilinmiyor. |
| Ajan envanteri | `agents/registry.json` | C | 46 kayıt, 45 uzman. | Kayıtlar canlı görev yapma kanıtı değildir. |
| Uzman keşfi/delegasyonu | `expert_find`, `agent_delegate` | B | Registry/ranking/delegation code; mock tests. | Gerçek görev ve distinct model kanıtı yok. |
| Orchestrator DAG | `orchestrator.ts` | B | DAG, checkpoint, retry guard, critic, step/time limits; CI suite. | Gerçek görev ve kalıcı disk bağımsızlığı yok. |
| Task resume | `orchestrator_resume` | B | Interrupted SQLite checkpoint resume path ve testler. | Render Free'de `/tmp` kaybı ve worker detachment sınırı. |
| Gerçek background worker | Render deployment | D | Schedule worker code; tek worker kararı bilinçli. | Render Free 512 MB ve kalıcı disk/ayrı worker yok. |

## D. Tarayıcı, dosya ve coğrafya

| Yetenek | Kaynak | Durum | Kanıt | Eksik / sınırlama |
|---|---|---:|---|---|
| Web arama/sayfa okuma | `web_search`, `web_page_read` | C/F | Tool sözleşmesi var. | Bu oturumda Hafize uygulama aracı çağrılmadı. |
| DOM/sayfa gözlemi | `web_page_render` | B | DOM/sayfa yapısı, ağ özeti ve tablo/offer çıkarımı belgeli. | Salt okunur; tam DOM edit/DevTools erişimi gibi düşünülmemeli. |
| Genel web kontrollü tarama | browser worker + local companion | B/D | Chromium gerçek-browser testleri; ağ koruması. | Bulut canlı sekme owner flags kapalı/worker deploy bekliyor; gerçek LLM görev testi açık. |
| Kullanıcının yerel browser'ı | companion `127.0.0.1:18787` | D | Yerel yardımcı protokolü var. | Kullanıcının cihazında helper ve sürüm durumu test edilmeli. |
| PDF/DOCX/XLSX/PPTX | artifact/read tools | B | Dosya yaz/oku regresyonları CI'da. | Kullanıcıya özel içerik/dizgi kabulü gerçek UI'da yapılmadı. |
| CSV/Markdown/ICS | artifact_create | B | Kod ve test matrisi var. | Ürün içi tool gerçek oturumda çağrılmadı. |
| GeoJSON/KML/QR/koordinat | geo tools | B | Pyproj/PROJ ve OpenCV testleri; artifact tests. | Bazı CRS sınırları var; ED50 reddediliyor. |
| Kamera/ekran analizi | screen-watch, vision tool | C/D | Kareyi metne dönüştüren ekran izleme kodu. | Gerçek cihaz kamera/mikrofon izni ve eşzamanlı multimodal test yok. |

## E. Üretim, otomasyon ve güvenlik

| Yetenek | Kaynak | Durum | Kanıt | Eksik / sınırlama |
|---|---|---:|---|---|
| Render web servisi | `render.yaml` | F | Free, Frankfurt, 512 MB, auto deploy off. | Çalışma alanı seçilmedi; canlı HTTP/log/metric okunmadı. |
| Upstash persistent state | Upstash REST guard | C/B | Redis REST guard, quota ledger ve retry/circuit breaker code/tests. | Hesabın güncel kota/erişilebilirlik durumu yok. |
| Şifreli backup | `backup.ts` | B | GitHub encrypted snapshot testleri ve release note. | Güncel canlı restore deneyi yapılmadı. |
| Cron / event rules | `rule-engine.ts` | B | Cron/event tool ve 16 + 2 test. | Dakik 04.00 işleyişi kanıtlanmadı; bilinen gecikme var. |
| Nightly GitHub Actions | `.github/workflows/quality.yml` | B | 04.00 TR cron tanımlı; push CI başarılı. | Geçmişte 11–15 saat gecikme kaydı; güncel günlük zamanlama ölçülmedi. |
| Telemetry | `telemetry.ts` | C/B | Prometheus/OTLP/span/token counters code. | Live dashboard verified=false; Render metrikleri okunmadı. |
| Security controls | auth/guard/SSRF/secret policy | B | Kaynak güvenlik incelemesi; canlı pentest yok. | Dış sızma testi ve production XSS/CSRF testi yapılmadı. |

## F. Güncel tool registry sayımı

`lib/tool-runtime.ts` kaynak taramasında 50 tool kayıt anahtarı görüldü:

`fs_read`, `runtime_status`, `agent_delegate`, `github_read_file`, `github_inspect`, `github_develop`, `github_release`, `canva_read`, `gmail_read`, `weather_forecast`, `memory_save`, `memory_forget`, `project_health`, `nvidia_workspace`, `orchestrator_list`, `research_run`, `code_run`, `orchestrator_run`, `orchestrator_resume`, `memory_search`, `memory_consolidate`, `expert_find`, `vision_analyze`, `image_generate`, `artifact_create`, `diagram_render`, `web_page_render`, `web_page_browse`, `geo_capabilities`, `geo_capabilities_batch`, `geo_layer_check`, `geo_compute`, `qr_create`, `action_undo`, `workspace_files`, `workspace_sqlite`, `shell_run`, `localhost_start`, `localhost_list`, `localhost_stop`, `skill_invoke`, `test_run`, `test_read_result`, `git_run`, `github_development`, `rule_create`, `rule_list`, `rule_remove`, `rule_set_enabled`, `skill_create`.

Doğrudan `strictDefinition(...)` regex taramasında 38 tanım bulundu. Kalan tanımların bir kısmı ortak/imported tool tanımlarından gelebilir; bu sayı bir “eksik araç” sayısı değildir. `runtime-capabilities.ts` gerçek snapshot'ın `catalogSize`, `availableToolCount`, `unavailableTools` alanlarıyla üretilmesini sağlar; o snapshot bu denetimde alınamadı.

## Temel kaynaklar

- [lib/tool-runtime.ts](HAFIZE_FULL_SYSTEM_AUDIT.md)
- [lib/runtime-capabilities.ts](HAFIZE_FULL_SYSTEM_AUDIT.md)
- [docs/PLATFORM.md](HAFIZE_FULL_SYSTEM_AUDIT.md)
- [HAFIZE_TEST_MATRIX.md](HAFIZE_FULL_SYSTEM_AUDIT.md)


## G. Kayıtlı 50 aracın tek tek envanteri

Aşağıdaki tablo `lib/tool-runtime.ts` içindeki 50 kayıt anahtarının kaynak kod envanteridir. “Runtime koşulu” sütunu, kodun aracı hangi bağlam/servis/izin geldiğinde kullanılabilir saydığını özetler. Bu oturumda Hafize'nin authenticated runtime'ı açılmadığından **bu 50 iç aracın hiçbirine Hafize üzerinden doğrudan çağrı yapılmadı**. Dolayısıyla tablo “kayıtlı” ve “gerçekten çalıştı” kavramlarını ayırır.

| # | Araç | İşlev | Permission | Kodun availability koşulu | Bu denetimde gerçek çağrı |
|---:|---|---|---|---|---|
| 1 | `fs_read` | Çalışma klasöründe dosya okuma | `fs.read` | Varsayılan tool context | Yapılmadı — F |
| 2 | `runtime_status` | Runtime/araç/limit durumunu okuma | `runtime.status` | Varsayılan tool context | Yapılmadı — F |
| 3 | `agent_delegate` | Uzman ajana alt görev devretme | `agent.delegate` | `delegateAgent` service function | Yapılmadı — F |
| 4 | `github_read_file` | GitHub dosyası salt-okunur okuma | `repo.read` | GitHub read configured + readFile service | Yapılmadı (Hafize aracı) — F |
| 5 | `github_inspect` | Repo, PR, branch, CI, commit inceleme | `repo.read` | GitHub read configured + inspect service | Yapılmadı (Hafize aracı) — F |
| 6 | `github_develop` | İzinli depoda yeni branch/dosya/PR geliştirme | `repo.write_request` | Development enabled + repo/approval gates | Yapılmadı — F |
| 7 | `github_release` | Yetkili release/merge/deploy adımları | `repo.release_request` | Release enabled + safe autonomy + authorized actions | Yapılmadı — F |
| 8 | `canva_read` | Canva bağlantısından içerik okuma | `connector.canva.read` | Authenticated Canva connector + tool | Yapılmadı — F |
| 9 | `gmail_read` | Gmail bağlantısından e-posta okuma | `connector.gmail.read` | Authenticated Gmail connector + tool | Yapılmadı — F |
| 10 | `weather_forecast` | Hava durumu sorgusu | `web.weather.read` | Weather lookup service | Yapılmadı — F |
| 11 | `memory_save` | Hafızaya kayıt yazma | `memory.write` | Memory save service | Yapılmadı — F |
| 12 | `memory_forget` | Hafızadan kayıt silme | `memory.write` | Memory forget service | Yapılmadı — F |
| 13 | `project_health` | Proje URL/health/release sağlık denetimi | `repo.read` | Owner ID + projectHealth service | Yapılmadı — F |
| 14 | `nvidia_workspace` | NVIDIA envanter, blueprint ve model probe | `nvidia.workspace` | Owner ID + NVIDIA workspace service | Yapılmadı — F |
| 15 | `orchestrator_list` | Kayıtlı çok-adımlı görevleri listeleme | `orchestrator.run` | Owner ID + orchestrateList service | Yapılmadı — F |
| 16 | `research_run` | Çok kaynaklı araştırma çalıştırma | `research.run` | Research service | Yapılmadı — F |
| 17 | `code_run` | İzole JavaScript sandbox çalıştırma | `code.run` | CodeRun service | Yapılmadı — F |
| 18 | `orchestrator_run` | Plan/DAG üretip araçlarla görev yürütme | `orchestrator.run` | Orchestrate service | Yapılmadı — F |
| 19 | `orchestrator_resume` | Kesilmiş görevi checkpoint'ten sürdürme | `orchestrator.run` | OrchestrateResume service | Yapılmadı — F |
| 20 | `memory_search` | Hibrit hafıza araması | `memory.read` | MemorySearch service | Yapılmadı — F |
| 21 | `memory_consolidate` | Hafıza/episode birleştirme | `memory.consolidate` | MemoryConsolidate service | Yapılmadı — F |
| 22 | `expert_find` | Capability kartlarından uzman keşfi | `agent.discover` | ExpertFind service | Yapılmadı — F |
| 23 | `vision_analyze` | Görsel analiz | `vision.analyze` | VisionAnalyze service | Yapılmadı — F |
| 24 | `image_generate` | Yeni görsel üretimi | `image.generate` | ImageGenerate service | Yapılmadı — F |
| 25 | `artifact_create` | Office/PDF/CSV/Markdown/GeoJSON/KML/ICS üretimi | `artifact.create` | Workbook requested + owner + ArtifactCreate | Yapılmadı — F |
| 26 | `diagram_render` | Mermaid/Vega-Lite/Graphviz SVG/PNG | `diagram.render` | DiagramRender service | Yapılmadı — F |
| 27 | `web_page_render` | Sayfayı tarayıcıda inceleme/DOM görüntüsü | `web.render` | WebRender service | Yapılmadı — F |
| 28 | `web_page_browse` | Public HTTPS sayfasında kontrollü adımlar | `web.render` | WebBrowse service | Yapılmadı — F |
| 29 | `geo_capabilities` | Tek OGC servis GetCapabilities incelemesi | `web.read` | GeoCapabilities service | Yapılmadı — F |
| 30 | `geo_capabilities_batch` | Çoklu OGC servis GetCapabilities incelemesi | `web.read` | GeoCapabilitiesBatch service | Yapılmadı — F |
| 31 | `geo_layer_check` | WMS/WFS katman kontrolü | `web.read` | GeoLayerCheck service | Yapılmadı — F |
| 32 | `geo_compute` | Koordinat dönüşümü/mesafe/alan | `geo.compute` | GeoCompute service | Yapılmadı — F |
| 33 | `qr_create` | QR kod üretimi | `qr.create` | QrCreate service | Yapılmadı — F |
| 34 | `action_undo` | Desteklenen önceki işlemi geri alma | `action.undo` | ActionUndo service | Yapılmadı — F |
| 35 | `workspace_files` | Yerel çalışma klasörü listele/oku/yaz | `workspace.files` | WorkspaceFiles service | Yapılmadı — F |
| 36 | `workspace_sqlite` | Workspace SQLite SELECT ve onaylı yazma | `workspace.sqlite` | WorkspaceSqlite service | Yapılmadı — F |
| 37 | `shell_run` | Kullanıcı çalışma klasöründe kabuk komutu | `shell.run` | ShellRun service + approval policy | Yapılmadı — F |
| 38 | `localhost_start` | Yerel loopback web sunucu başlatma | `shell.run` | LocalhostStart service | Yapılmadı — F |
| 39 | `localhost_list` | Başlatılmış yerel sunucuları listeleme | `shell.run` | LocalhostList service | Yapılmadı — F |
| 40 | `localhost_stop` | Başlatılmış yerel sunucuyu durdurma | `shell.run` | LocalhostStop service | Yapılmadı — F |
| 41 | `skill_invoke` | Kayıtlı skill çalıştırma | `skill.invoke` | SkillsRuntime resolver | Yapılmadı — F |
| 42 | `test_run` | Bilinen komutlarla test koşma | `test.run` | TestRun service | Yapılmadı — F |
| 43 | `test_read_result` | Önceki test sonucunu runId ile okuma | `test.read_result` | TestReadResult service | Yapılmadı — F |
| 44 | `git_run` | Workspace git salt-okunur status/log/diff/show | `git.worktree` | GitRun service | Yapılmadı — F |
| 45 | `github_development` | Kapsamlı GitHub geliştirme akışı | `repo.development` | GithubDevelopment service | Yapılmadı — F |
| 46 | `rule_create` | Cron/interval/event proaktif kuralı oluşturma | `rule.create` | RuleCreate service | Yapılmadı — F |
| 47 | `rule_list` | Kullanıcının kurallarını listeleme | `rule.read` | RuleList service | Yapılmadı — F |
| 48 | `rule_remove` | Kullanıcı kuralını silme | `rule.create` | RuleRemove service | Yapılmadı — F |
| 49 | `rule_set_enabled` | Kuralı etkinleştir/duraklat | `rule.create` | RuleSetEnabled service | Yapılmadı — F |
| 50 | `skill_create` | Yeni skill tanımlama | `skill.create` | SkillCreate service | Yapılmadı — F |

**Not:** Bu 50 satırın “Yapılmadı — F” olması aracın bozuk olduğu anlamına gelmez. Bu, Hafize uygulamasının authenticated runtime/service context'i bu oturumdan açılmadığı için çağrı yapılmadığı anlamına gelir. Kod ve unit/integration testleri bulunan bazı araçlar için genel test kanıtı ayrı bölümlerde gösterilmiştir. “A” statüsündeki gerçek çağrı, yalnızca bu oturumun GitHub connector'ı ve GitHub Actions CI işlemleri için geçerlidir; bu araçlar Hafize'nin 50 iç aracından farklıdır.


## Render connector — Hafize içindeki 50 araçtan ayrı, dış üretim denetim bağlantısı

21 Aralık kullanıcı onayından sonra Render workspace seçilip iki Hafize servisi salt-okunur sorgulandı. Bu satırlar `lib/tool-runtime.ts` içindeki 50 uygulama aracına dahil değildir.

| Dış araç | Gerçek çağrı | Sonuç |
|---|---|---|
| `list_workspaces` | My Workspace | Çalışma alanı bulundu; kullanıcı onayı ile kullanıldı. |
| `list_services` | compact | `hafize-free`, `hafize-browser-worker`, ayrıca Hafize dışı Kale Muhafızı AR bulundu. |
| `get_service` | Hafize ana + worker | Her iki servis `not_suspended`; ana servis `/api/health/live` check path, worker HTTP health path boş. |
| `list_deploys` / `get_deploy` | Her iki servis | Ana servis `11081fd` live; worker `5a441be` live (9 Aralık). |
| `list_logs` | error, request 5xx, app/request | Ana hata ve 5xx filtreleri boş; worker son 24 saat hata filtresi boş. Worker son app `ready protocol=2` kayıtları 17 Aralık. |
| `get_metrics` | CPU/RAM/HTTP/instance | Ana RAM 07:00 UTC'de 143,654,910 / 536,870,900 byte; CPU ve HTTP metrikleri boş. Worker metrikleri boş. |
| `list_environment_variables` | key names only | Ana serviste `OPENAI_API_KEY` adı doğrudan servis değişken listesinde var; free-credit kapıları bu listede görünmüyor. Linked environment-group değişkenleri liste dışında kaldığı için etkin runtime flag durumu doğrulanamadı. Secret değerleri okunmadı. |

Tam kanıt, çağrı kapsamı, Render health check dokümanı ve worker sürüm uyuşmazlığı [HAFIZE_RENDER_LIVE_AUDIT_ADDENDUM.md](HAFIZE_RENDER_LIVE_AUDIT_ADDENDUM.md) içindedir. Render connector erişimi, Hafize uygulamasının iç `project_health`/`runtime_status` araçlarının bu oturumda doğrudan çağrıldığı anlamına gelmez.
