import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { loadAgentRegistry } from './agent-runtime.ts';
import { createExpertRegistry } from './expert-registry.ts';

// Natural Turkish requests and the specialist(s) that should take them. The first set was used
// while choosing roots + IDF; the second was written before the first run and never tuned on.
// Measured once (old exact-prefix overlap → roots + IDF): tuned 24/37 → 32/37, held-out 11/20 → 18/20.
const tuned: string[][] = [
  ['bu denklemi çözer misin','expert-math'],
  ['olasılık hesabında yardım et','expert-math'],
  ['üçgenin alanını bul','expert-math'],
  ['kira sözleşmemde ev sahibi depozitoyu vermiyor','expert-legal-tr'],
  ['iş kanununa göre kıdem tazminatı','expert-legal-tr'],
  ['tüketici hakem heyetine dilekçe yaz','expert-legal-tr'],
  ['başım ağrıyor hangi ilaç iyi gelir','expert-health'],
  ['beslenme programı öner','expert-health'],
  ['dolar kuru ne kadar','expert-finance'],
  ['kredi faizini hesapla','expert-finance'],
  ['enflasyona göre bütçemi planla','expert-finance'],
  ['bu e-postayı İngilizceye çevir','expert-writer'],
  ['makalemi özetle','expert-writer'],
  ['metindeki dilbilgisi hatalarını düzelt','expert-writer'],
  ['bu fotoğrafta ne var','expert-vision'],
  ['ekran görüntüsündeki yazıyı oku','expert-vision'],
  ['csv dosyasındaki satışların ortalamasını çıkar','expert-data-analyst'],
  ['excel tablosundan grafik hazırla','expert-data-analyst'],
  ['python kodumdaki hatayı ayıkla','expert-coder','agency-minimal-engineer'],
  ['typescript fonksiyonu yaz','expert-coder'],
  ['pull requestimi incele','agency-code-reviewer','team-code-review'],
  ['bu konuda akademik makaleleri araştır','expert-researcher'],
  ['haberin doğru olup olmadığını doğrula','expert-researcher'],
  ['harita servisinde koordinat sistemi sorunu','team-gis'],
  ['wms katmanları yavaş açılıyor','team-gis'],
  ['veritabanı şemasına indeks ekleme riski','team-database'],
  ['servis worker önbelleği güncellenmiyor','team-pwa'],
  ['sayfanın erişilebilirliğini wcag açısından incele','team-accessibility'],
  ['websocket bağlantısı kopuyor','team-realtime'],
  ['sesli asistanın yankı sorunu','team-voice'],
  ['kurulum dokümanı hazırla','team-documentation'],
  ['sözleşmelerin incelenmesi','expert-legal-tr'],
  ['ilaçların yan etkileri','expert-health'],
  ['faizlerin artması kredimi etkiler mi','expert-finance'],
  ['denklemlerin çözümü','expert-math'],
  ['fotoğrafların analizi','expert-vision'],
  ['grafiklerin hazırlanması','expert-data-analyst'],];
const heldOut: string[][] = [
  ['ikinci dereceden denklemin köklerini bul','expert-math'],
  ['geometri sorusunu ispatla','expert-math'],
  ['mevzuata göre kiracının hakları neler','expert-legal-tr'],
  ['işten çıkarılınca hangi kanun maddesi geçerli','expert-legal-tr'],
  ['hastalığın belirtileri nelerdir','expert-health'],
  ['egzersiz rutinimi değerlendir','expert-health'],
  ['euro kurunun son durumu','expert-finance'],
  ['borsada vergi nasıl hesaplanır','expert-finance'],
  ['bu yazıyı redakte et','expert-writer'],
  ['toplantı özetini çıkar','expert-writer'],
  ['diyagramdaki akışı açıkla','expert-vision'],
  ['resimdeki metni ocr ile çıkar','expert-vision'],
  ['istatistiksel analiz yap','expert-data-analyst'],
  ['tabloyu grafiğe dönüştür','expert-data-analyst'],
  ['javascript algoritmasını açıkla','expert-coder'],
  ['literatür taraması hazırla','expert-researcher'],
  ['tile performansını artırmak için öneri','team-gis'],
  ['migration riskini değerlendir','team-database'],
  ['paket boyutunu ve yükleme süresini incele','team-performance'],
  ['meta etiketlerini seo için düzenle','team-seo'],];

async function score(cases: string[][]) {
  const db = openHafizeDb(':memory:');
  const experts = createExpertRegistry({ db, registry: await loadAgentRegistry() });
  const misses: string[] = [];
  let ok = 0;
  for (const [query, ...accepted] of cases) {
    const top = experts.resolve(query!, { limit: 1 })[0]?.agentId ?? null;
    if (top && accepted.includes(top)) ok += 1; else misses.push(query + ' -> ' + top);
  }
  db.close();
  return { ok, misses };
}

describe('expert routing for Turkish requests', () => {
  it('routes the tuned requests', async () => {
    const { ok, misses } = await score(tuned);
    expect(ok, misses.join('\n')).toBeGreaterThanOrEqual(32);
  });
  it('routes requests it was never tuned on', async () => {
    const { ok, misses } = await score(heldOut);
    expect(ok, misses.join('\n')).toBeGreaterThanOrEqual(18);
  });
  it('does not let a generic verb pick a specialist, and returns nothing for unrelated text', async () => {
    const db = openHafizeDb(':memory:');
    const experts = createExpertRegistry({ db, registry: await loadAgentRegistry() });
    expect(experts.resolve('beslenme programı öner', { limit: 1 })[0]?.agentId).toBe('expert-health');
    expect(experts.resolve('faizlerin artması kredimi etkiler mi', { limit: 1 })[0]?.agentId).toBe('expert-finance');
    expect(experts.resolve('merhaba', { limit: 3 })).toEqual([]);
    db.close();
  });
});
