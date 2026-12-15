import { describe, expect, it } from 'vitest';
import { claimCorrection, unbackedClaims } from './answer-claim-check.ts';

describe('answers never present an action as done without a successful tool call', () => {
  it('flags a save claim with no save call, and names a failed one as failed', () => {
    expect(unbackedClaims('Notunu kaydettim, merak etme.', [])).toEqual([{ category: 'memory_save', action: 'hafızaya kaydetme', phrase: 'kaydettim', failed: false }]);
    expect(claimCorrection('Notunu kaydettim.', [{ name: 'memory_save', ok: false, error: 'MEMORY_STORE_UNAVAILABLE' }]))
      .toBe('Doğrulama notu: "kaydettim" deniyor, ancak bu turda hafızaya kaydetme denendi ve başarısız oldu; işlem tamamlanmış sayılmamalı.');
  });
  it('accepts a claim backed by a successful call of the same kind', () => {
    expect(claimCorrection('Notunu kaydettim ve aramayla geri bulduğumu doğruladım.', [{ name: 'memory_save', ok: true }, { name: 'memory_search', ok: true }])).toBeNull();
    expect(claimCorrection('Her sabah 09.00 için hatırlatıcı kurdum.', [{ name: 'rule_create', ok: true }])).toBeNull();
    expect(claimCorrection('PR açtım ve CI geçince birleştirdim.', [{ name: 'github_release', ok: true }])).toBeNull();
  });
  it('a success of another kind does not back the claim', () => {
    expect(unbackedClaims('Hatırlatıcıyı kurdum.', [{ name: 'memory_save', ok: true }]).map((c) => c.category)).toEqual(['rule']);
    expect(unbackedClaims('E-postayı gönderdim.', [{ name: 'memory_search', ok: true }]).map((c) => c.category)).toEqual(['send']);
    expect(unbackedClaims('E-postayı gönderdim.', [{ name: 'gmail_send', ok: true }])).toEqual([]);
  });
  it('ignores negations, future tense, questions, quotes and code', () => {
    for (const text of ['Notu kaydedemedim, depolama erişilemiyor.', 'İstersen kaydedeceğim.', 'Bunu kaydettim mi diye soruyorsun.', 'Örnek cevap: "Notunu kaydettim."', '`kaydettim` kelimesi geçmiş zamandır.', '> kaydettim\nBu bir alıntı.', 'Kaydetmedim.'])
      expect(unbackedClaims(text, [])).toEqual([]);
  });
  it('a verification claim needs at least one successful tool result', () => {
    expect(unbackedClaims('Kaynakları kontrol ettim, bilgi doğru.', [])).toEqual([{ category: 'verify', action: 'doğrulama', phrase: 'kontrol ettim', failed: false }]);
    expect(unbackedClaims('Kaynakları kontrol ettim.', [{ name: 'web_search', ok: true }])).toEqual([]);
  });
  it('handles Turkish capital letters and keeps the note to at most three claims', () => {
    expect(unbackedClaims('HAFIZAMA EKLEDİM.', []).map((c) => c.category)).toEqual(['memory_save']);
    const note = claimCorrection('Kaydettim. Hatırlatıcı kurdum. Görsel oluşturdum. Mesajı gönderdim. Doğruladım.', [])!;
    expect(note.match(/deniyor|desteklenmiyor/g)).toHaveLength(3);
  });
});
