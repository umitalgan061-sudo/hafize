import { describe, expect, it } from 'vitest';
import { checkTurkishAnswer, collapseRepeatedParagraphs, driftedToEnglish, ENGLISH_DRIFT_NOTE, repairMojibake } from './turkish-answer-quality.ts';

const english = 'Sure, here is the summary you asked for. The meeting is on Friday and you should bring the report with you. It will be held in the main office, and the team is going to review the budget for the next quarter as well.';
const turkish = 'Elbette, istediğin özet burada. Toplantı cuma günü ve raporu yanında getirmen gerekiyor. Ana ofiste yapılacak ve ekip gelecek çeyreğin bütçesini de gözden geçirecek.';

describe('Turkish answer quality', () => {
  it('repairs double-encoded Turkish letters in prose only', () => {
    const answer = 'ToplantÄ± gÃ¼nÃ¼ deÄŸiÅŸti. `Ã¼` kodda kalır.';
    const { text, repaired } = repairMojibake(answer);
    expect(text).toBe('Toplantı günü değişti. `Ã¼` kodda kalır.');
    expect(repaired).toBe(5);
  });

  it('leaves a single odd sequence and user-quoted mojibake alone', () => {
    expect(repairMojibake('Sadece bir Ã¼ var.').repaired).toBe(0);
    expect(repairMojibake('Ã¼ ve Ã§ neden çıkıyor? Ã¼ Ã§', 'Ekranda Ã¼ görüyorum, neden?').repaired).toBe(0);
  });

  it('keeps one copy of a paragraph repeated back to back', () => {
    const p = 'Notunu kaydettim ve aramayla geri bulduğumu doğruladım, istediğin zaman sorabilirsin.';
    const { text, removed } = collapseRepeatedParagraphs(`${p}\n\n${p}\n\nBaşka bir şey var mı?`);
    expect(removed).toBe(1);
    expect(text).toBe(`${p}\n\nBaşka bir şey var mı?`);
    expect(collapseRepeatedParagraphs('Kısa.\n\nKısa.').removed).toBe(0);
    expect(collapseRepeatedParagraphs('```\na\n```\n\n```\na\n```').removed).toBe(0);
  });

  it('flags an English answer to a Turkish question', () => {
    expect(driftedToEnglish('Toplantı ne zaman, özetler misin?', english)).toBe(true);
    expect(driftedToEnglish('Toplantı ne zaman, özetler misin?', turkish)).toBe(false);
  });

  it('does not flag when English was asked for or the user wrote English', () => {
    expect(driftedToEnglish('Bunu İngilizce yaz lütfen', english)).toBe(false);
    expect(driftedToEnglish('Şu metni çevir: toplantı cuma', english)).toBe(false);
    expect(driftedToEnglish('Can you summarise the meeting for me?', english)).toBe(false);
  });

  it('ignores code and short answers when judging language', () => {
    expect(driftedToEnglish('Bu kodu düzelt', 'Şöyle düzelttim:\n```js\n// the function returns the value for the user and it is fine\nfunction a(){return this.value}\n```')).toBe(false);
    expect(driftedToEnglish('Durum ne?', 'All good, it is done.')).toBe(false);
  });

  it('changes nothing in a streamed answer but still adds the note', () => {
    const broken = 'gÃ¼nÃ¼ ' + english;
    const result = checkTurkishAnswer('Toplantı ne zaman?', broken, true);
    expect(result.text).toBe(broken);
    expect(result.note).toBe(ENGLISH_DRIFT_NOTE);
    expect(result.flags).toEqual({ mojibake: 0, repeated: 0, englishDrift: true });
  });

  it('returns a clean Turkish answer untouched', () => {
    expect(checkTurkishAnswer('Toplantı ne zaman?', turkish, false)).toEqual({ text: turkish, note: '', flags: { mojibake: 0, repeated: 0, englishDrift: false } });
  });
});
