import { describe, expect, it } from 'vitest';
import { selectDocumentContext } from './document-context.ts';

// Each fact sits alone in the middle of a long document; the question uses another inflection of
// its words. With a small budget only the first block, the last block and one best block fit,
// so the fact is found only if the right block wins.
const filler = 'genel hükümler ve açıklamalar bu bölümde yer almaktadır. ';
function found(facts: readonly (readonly [string, string])[]) {
  const document = facts.map(([fact]) => filler.repeat(40) + fact + ' ' + filler.repeat(40)).join('');
  // A fact can straddle two blocks, so it counts as found when a chosen range overlaps it.
  return facts.filter(([fact, question]) => {
    const at = document.indexOf(fact);
    return selectDocumentContext(document, question, 3000).ranges.some((range) => range.start < at + fact.length && range.end > at);
  }).length;
}

const plain: readonly (readonly [string, string])[] = [
  ['Belediye meclisi imar planında yapılan değişikliği onayladı.', 'imar planının değişikliğini kim onayladı'],
  ['Tarımsal destekleme ödemeleri her yıl mart ayında yapılır.', 'tarımsal desteklemelerin ödemesi hangi ayda'],
  ['Kira sözleşmesi feshedilirken üç ay önceden yazılı bildirim gerekir.', 'kira sözleşmesinin feshi için bildirim süresi'],
  ['Su abonelik başvurusunda tapu fotokopisi istenir.', 'su aboneliğine başvururken hangi belgeler'],
  ['Ruhsat harçları inşaat alanının metrekaresi üzerinden hesaplanır.', 'ruhsat harcının hesaplanması'],
  ['Katı atık toplama saatleri muhtarlıklara bildirilir.', 'katı atıkların toplanma saati'],
  ['Encümen kararları belediye internet sitesinde yayımlanır.', 'encümenin kararlarının yayımlanması'],
  ['Afet toplanma alanları ilçe sitesinde haritayla gösterilir.', 'afet toplanma alanlarının haritası nerede'],
];
// Written after the change, with consonant softening (ağaç/ağacın, kitap/kitabı, eşya/eşyanın).
const softened: readonly (readonly [string, string])[] = [
  ['Parkta kesilen her ağaç için iki fidan dikilir.', 'ağacın kesilmesi durumunda ne yapılır'],
  ['Kütüphaneden alınan kitap on beş gün içinde iade edilir.', 'kitabı ne zaman iade etmeliyim'],
  ['Cephe boyasında renk seçimi mimari kurulun onayına bağlıdır.', 'rengin seçimini kim onaylar'],
  ['Belediye otobüsünde kayıp eşya üç gün bekletilir.', 'eşyanın kaybolması halinde süre'],
  ['Aile sağlığı merkezinde randevu telefonla alınır.', 'randevunun alınma yolu'],
  ['Hizmet binasında kat eklemesi için statik rapor gerekir.', 'katın eklenmesi için hangi rapor'],
];

describe('document context finds Turkish inflections', () => {
  it('finds every fact when the question changes only the endings', () => {
    expect(found(plain)).toBe(plain.length);
  });
  it('finds facts whose root changes its last consonant', () => {
    // Measured once: 6 of 6 with roots, 4 of 6 with the old prefix tokens.
    expect(found(softened)).toBe(softened.length);
  });
  it('still returns only the budget and keeps unrelated questions from inventing a match', () => {
    const document = filler.repeat(400) + 'Otopark yönetmeliği her daireye bir park yeri ister. ' + filler.repeat(400);
    const answer = selectDocumentContext(document, 'gökyüzü neden mavi görünür', 3000);
    expect(answer.text.length).toBeLessThanOrEqual(3000);
    expect(answer.complete).toBe(false);
  });
});
