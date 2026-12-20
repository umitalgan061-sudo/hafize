import { describe, expect, it } from 'vitest';
import { instantVoiceAnswer } from './voice-instant-answer.ts';

const now = new Date(2026, 11, 20, 20, 5);
describe('instant spoken answers worked out on the phone', () => {
  it('tells the hour and the date without a model', () => {
    expect(instantVoiceAnswer('Saat kaç?', now)).toBe('Saat 20.05.');
    expect(instantVoiceAnswer('Hafize şu an saat kaç', now)).toBe('Saat 20.05.');
    expect(instantVoiceAnswer('Bugün ayın kaçı', now)).toBe('Bugün 20 Aralık 2026, Pazar.');
    expect(instantVoiceAnswer('bugün günlerden ne', now)).toBe('Bugün 20 Aralık 2026, Pazar.');
    expect(instantVoiceAnswer('Yarın günlerden ne?', now)).toBe('Yarın 21 Aralık, Pazartesi.');
    expect(instantVoiceAnswer('Dün hangi gün', now)).toBe('Dün 19 Aralık, Cumartesi.');
    expect(instantVoiceAnswer('yarın ayın kaçı', new Date(2026, 11, 31, 9, 0))).toBe('Yarın 1 Ocak 2027, Cuma.');
  });
  it('counts days and does exact arithmetic, read out in words', () => {
    expect(instantVoiceAnswer("29 Aralık'a kaç gün var", now)).toBe('29 Aralık 2026 Salı tarihine 9 gün var.');
    expect(instantVoiceAnswer('2 üzeri 10 kaçtır', now)).toBe('2 üzeri 10, 1.024 eder.');
    expect(instantVoiceAnswer('12 × 7', now)).toBe('12 çarpı 7, 84 eder.');
    expect(instantVoiceAnswer("144'ün karekökü kaçtır", now)).toBe('Karekök 144, 12 eder.');
  });
  it('gives the fixed conversational replies', () => {
    expect(instantVoiceAnswer('Hafize', now)).toBe('Efendim, söyle.');
    expect(instantVoiceAnswer('Beni duyuyor musun?', now)).toBe('Evet, seni duyuyorum.');
    expect(instantVoiceAnswer('Teşekkür ederim', now)).toBe('Rica ederim.');
    expect(instantVoiceAnswer('görüşürüz', now)).toBe('Görüşürüz, kendine iyi bak.');
  });
  it('leaves everything else to the model', () => {
    for (const text of ['Saat kaçta toplantım var', 'Bugün hava nasıl', 'Türkiye\'nin başkenti neresi', 'Merhaba nasılsın', 'Bir fıkra anlat', 'Teşekkürler ama bir şey daha soracağım', '']) expect(instantVoiceAnswer(text, now), text).toBeNull();
  });
});
