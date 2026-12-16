# Hafize Intelligence Benchmark

`evals/benchmark/areas.json` 19 yeteneği ve her birinin kanıtını katmanlara ayırır. Sonuçlar tek bir puanda
birleştirilmez; ölçülmeyen her katman "ölçülmedi" yazar.

| Katman | Ne | Kota |
| --- | --- | --- |
| Deterministik | Vitest dosyaları; model ve ağ yok | Yok |
| Simülasyon | Gerçek `server.ts`, süreç içinde sahte sağlayıcı | Yok |
| Gerçek model | `evals/suites` vakaları, çalışan bir sunucuya `scripts/eval.mjs` ile | Var: yalnızca `--real --base … --max-cases N` ile, toplam vaka sınırı aşılırsa hiç çalışmaz |
| Kullanıcı kabulü | İnsanın veya fiziksel cihazın doğrulaması | Burada puanlanmaz, yalnızca listelenir |

```
node scripts/intelligence-benchmark.mjs          # ücretsiz katmanlar, son kayıtla karşılaştırır
node scripts/intelligence-benchmark.mjs --save   # sonucu evals/benchmark/results altına yazar
```

Her önemli sürümde `--save` ile bir sonuç saklanır; bir sonraki çalıştırma önceki kayda göre geriye giden
katmanları listeler ve sıfırdan farklı çıkış koduyla biter.

## İlk ölçüm (16 Aralık 2026)

- Deterministik: 19 alanın hepsinde 59 dosya, 0 başarısız.
- Simülasyon: 8 betikten 7'si geçti. `scripts/test-nested-delegation.mjs` başarısız: iç içe uzman çağrısında
  alt uzmanın sonucu üst uzmana ulaşmıyor (`DELEGATED_AGENT_FAILED`). Betik CI'da çalışmadığı için fark
  edilmemişti; neden ürün değişikliği mi test kayması mı henüz ayrılmadı.
- `scripts/test-context-compaction-server-wiring.mjs` aynı nedenle eskimişti (çağrıya `provider` eklenmiş);
  düzeltildi.
- Gerçek model katmanı çalıştırılmadı (kota korunuyor). 19 Kasım tarihli tek kayıt `akil-yurutme` açıklamasında.
- Simülasyon kanıtı olmayan alanlar: Türkçe anlama, akıl yürütme, matematik, kodlama, hata ayıklama, teknik
  analiz, araştırma, kaynak doğrulama, görev planlama, araç kullanımı, görsel analiz, tarayıcı, otomasyon.
