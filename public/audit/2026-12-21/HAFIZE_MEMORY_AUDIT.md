# Hafize — Hafıza Sistemi Derin Denetimi

**Tarih:** 21 Aralık 2026  
**Temel kaynaklar:** [lib/memory-backend.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/memory-backend.ts), `lib/memory-tools.ts`, [lib/hafize-platform.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/hafize-platform.ts), `lib/memory-consolidator.ts`, `lib/hafize-db.ts`, [lib/memory-backend.test.ts](https://github.com/umitalgan061-sudo/hafize/blob/11081fd95b7db3e9a5e68ab7f6d6bb92c36ced76/lib/memory-backend.test.ts).

## 1. Mimari durum

### Kayıt türleri

Backend üç hafıza türü tanımlar:

- `semantic`: kalıcı kullanıcı bilgileri ve tercihleri.
- `episodic`: konuşma/olay özetleri ve geçmiş oturum bağlamı.
- `procedural`: tekrar kullanılabilir şablon, plan ve yöntemler.

Ayrıca `private`, `shared`, `public` namespace alanları ve private namespace için owner bazlı izolasyon vardır.

### Şifreleme ve saklama

`memory-backend.ts` kayıt içeriğini ve embedding vector'lerini owner data key üzerinden şifreler. `docs/PLATFORM.md` AES-256-GCM, keyed token hash ve FTS5 SQLite kullanımını tarif eder. SQLite `data/hafize.db`'de; Render üretiminde `HAFIZE_DATA_DIR` `/tmp` ise kalıcı disk değildir.

`memory-tools.ts` içinde tarayıcı listesi/cache ile server-side `MemoryPersistence` ayrı soyutlanır. Browser-side note listesi, server-side encrypted backend'in yerine geçmez.

### Arama

Hibrit arama şu sinyalleri birleştirir:

- dense: embedding cosine similarity;
- sparse: BM25 / FTS üzerindeki keyed token search;
- Reciprocal Rank Fusion;
- metadata/tag/source filter;
- recency boost.

Türkçe harf normalizasyonu ve kök/ek eşleştirmesi için tokenizer/stemmer var.

### Embedding ve yeniden indeksleme

`put()` kayıtları DB'ye yazar ve `memory_fts` tokenlarını üretir; embedder mevcut ve başarılıysa embedding ayrıca saklanır. Embedding yoksa sparse search yine mümkün olabilir. Platform her 15 dakikada en fazla 8 kayıt için backfill çalıştırır. Açık migration endpoint'i target model ile küçük partilerde embedding migration sağlar; kullanıcı oturumu gerektirir.

### Konsolidasyon ve TTL

- TTL alanı ve `pruneExpired()` mevcut.
- Conversation episodes konsolidasyon için quiet time policy var.
- `memory_consolidator` tekrarları ve özetlemeyi yönetir; özel merge/dedupe eylemlerinde onay sınırları var.
- Backend testleri owner ayrımı, deletion safety ve concurrency koşullarını kapsıyor.

## 2. 0/12 indeksi — ne biliniyor?

Kodda `coverage(ownerId)` şu SQL ölçüsünü döndürür:

- `total`: süresi dolmamış private kayıt sayısı;
- `indexed`: embedding_enc dolu ve embedding_model boş olmayan kayıt sayısı;
- `pending`: total - indexed.

Buna karşılık FTS/BM25 token indeksi `indexTokens()` içinde ayrı yazılır. Bu nedenle dashboard'daki `0/12` ifadesi `0 embedding / 12 private kayıt` anlamına geliyorsa, kayıtların sparse/BM25 indeksinin de boş olduğu sonucuna varılamaz.

**Gerçek durum:** Bu oturumda `/api/capabilities` veya `/api/memory/embedding-migration` çağrısı yapılamadı. O yüzden 12 sayısının gerçek toplam kayıt olup olmadığı, sahibi, namespace'i, `indexed` ölçüsünü gösterip göstermediği ve kaç kaydın FTS'te bulunduğu bilinmiyor.

### Yalnızca kodla uyumlu olası açıklamalar

1. 12 private memory kaydı var ama henüz embedding üretilmemiş; FTS/BM25 tokenları ise mevcut olabilir.
2. 12 farklı kayıt/namespace dashboard özetinden sayılmış olabilir; `coverage()` sadece aktif private kayıtları sayar.
3. 7 kayıt, eski browser cache ya da filtrelenmiş liste sayısı olabilir; 12 ise tüm private kayıt toplamı olabilir.
4. Eski index ya da owner mapping problemi olabilir; gerçek satırları görmeden ayırt edilemez.

Bunların hiçbiri gerçek teşhis olarak sunulmuyor.

## 3. “7 kayıt” ve kullanıcı/asistan adının karışması

Bu denetimde kişisel hafıza içeriği okunmadı. Kullanıcı verisine erişip değiştirmek yerine kod ve testler incelendi.

- 7 sayısının hangi endpoint/UI/cache tarafından üretildiği belirlenemedi.
- Kullanıcı adı ile asistan adının aynı notta neden geçtiği belirlenemedi.
- `owner_id`, `kind`, `source`, `sourceRef`, note id ve timestamp olmadan kök neden çıkarılamaz.

Gerekli salt-okunur teşhis çıktısı: içerik göstermeden kayıt sayısı, kayıt türü, source, sourceRef, owner hash, created/updated timestamps, embedding model ve decrypt success/failure sayaçları.

## 4. Hafıza backend testleri

`lib/memory-backend.test.ts` içinde 15 test bulundu. Test isimleri:

1. encrypted content + hybrid search;
2. owner separation + shared namespace consent;
3. dedupe, secret rejection, export/import/purge;
4. TTL expiry + conversation turns;
5. quiet conversation consolidation;
6. vectors from different models never mixed, including after restart;
7. shared owner key not destroyed by purge;
8. invalid import doesn't delete original;
9. stale embedding completion ignored;
10. coverage only active private owner records;
11. deferred browser notes searchable without provider calls and sparse fallback on embedding timeout;
12. same-model retrieval with large vector cache scope;
13. explicit per-owner vector migration, wrong-model preserves old data;
14. concurrent/cancelled migration doesn't overwrite newer data;
15. automatic backfill cannot overwrite explicit migration.

21 Aralık CI full Vitest run 2.977 testin tamamını geçti. Bu, bu testlerin CI ortamında geçtiği kanıtıdır; gerçek Hafize hesabındaki kayıtların doğruluğunu göstermez.

## 5. En az 10 hatırlama senaryosu — kabul planı

Aşağıdaki testler tasarlanmıştır ancak bu denetimde gerçek kullanıcı hafızasında çalıştırılmamıştır.

| # | Senaryo | Beklenen doğru kayıt | Yanlış pozitif kontrolü | Durum |
|---:|---|---|---|---|
| 1 | “İşim/mesleğim ne?” | Semantic profile | Asistan rolü/mesleği dönmemeli | Çalıştırılmadı |
| 2 | “Hafize projesinde en son ne kararlaştırdık?” | Episodic project decision | Başka proje notları baskın olmamalı | Çalıştırılmadı |
| 3 | “Ücretsiz altyapı kuralım neydi?” | Procedural cost rule | Ücretli servis önerisi yanlışlıkla gelmemeli | Çalıştırılmadı |
| 4 | Türkçe eklerle isim/yer arama | Aynı note, normalized Turkish token | Benzer kelime kayıtları getirilmemeli | Çalıştırılmadı |
| 5 | Aynı tercihi farklı ifadeyle sorma | Semantic preference | Duplicate note şişmesi ölçülmeli | Çalıştırılmadı |
| 6 | Eski karar ve yeni karar ayrımı | En güncel updatedAt / supersession | Eski karar güncel gibi sunulmamalı | Çalıştırılmadı |
| 7 | İki owner arasında arama | Yalnız ilgili owner private record | Başka owner sonucu sıfır olmalı | Çalıştırılmadı |
| 8 | TTL süresi geçmiş not | Sonuçta olmamalı | Expired record dönmemeli | Çalıştırılmadı |
| 9 | Embedding timeout | Sparse BM25 sonucu | “Hafıza boş” mesajı verilmemeli | Çalıştırılmadı |
| 10 | Kullanıcı/asistan adı ayrımı | Kullanıcıya ait doğru not | Assistant identity user profile'a yazılmamalı | Çalıştırılmadı |
| 11 | “Bunu geçen hafta konuşmuştuk” | Episode/time filter | Alakasız yeni notlar gelmemeli | Çalıştırılmadı |
| 12 | Procedural template recall | İstenen template ID/content | Benzer başlıklı yanlış plan seçilmemeli | Çalıştırılmadı |

Ölçülecek metrikler: Recall@5, Precision@5, MRR, yanlış owner hit sayısı, expired hit sayısı, exact identity match ve retrieval latency.

## 6. Güvenli yeniden indeksleme planı

**Yıkıcı işlem yapılmayacak.** Var olan kayıtlar silinmez veya üstüne yazılmaz.

1. Önce backup `verify` ve snapshot timestamp kontrolü; restore değil, salt-okunur doğrulama.
2. Owner hash bazında `total`, `indexed`, `pending`, kind, namespace, TTL ve unreadable sayımları çıkar.
3. FTS token row sayısını ve embedding coverage'ı ayrı ölç.
4. Embedding model identity ve vector dimensions doğrula; farklı modellerin vector'lerini aynı indexte karıştırma.
5. Kayıtların test kopyasını al; canlı DB'ye dokunma.
6. Test kopyasında batch=1 ile backfill, checksum ve search readback yap.
7. 10–12 sorguluk locked recall seti ile Precision@5/Recall@5 değerlendir.
8. Başarısız kayıtları listelenebilir bir quarantine raporunda tut; hiçbirini silme.
9. Test başarılıysa üretim için ayrı change planı ve kullanıcı onayı gerekir.
10. Geri alma: index/vector katmanını önceki model ve backup snapshot'a döndür; asıl note text değişmez.

## 7. Sonuç

Hafıza motoru kaynak kod ve test katmanında gelişmiş: encrypted owner-scoped store, semantic/episodic/procedural türler, FTS/BM25 + embedding hibrit arama, TTL, consolidation ve safe migration var. Ancak `0/12` ve “7 kayıt” konusu bu oturumdaki kanıtlarla çözülemiyor. Kullanıcının gerçek verisinde 10 senaryolu hatırlama doğruluğu ölçülmeden “uzun dönemli hafıza tam çalışıyor” denemez.