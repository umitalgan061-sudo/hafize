// Instant spoken answers in voice chat. They are worked out on the phone itself, with no model, no
// network and no waiting: the hour, today's date and weekday, day counts to or since a date, exact
// arithmetic, and the few fixed replies a conversation needs ("beni duyuyor musun", "teşekkürler").
// Anything else goes to the model as before. Each answer is a fact the phone knows, never a guess.
import { calculationFor, dateDifferenceFor } from '../../lib/chat-calculation.ts';
import { voiceAcknowledgement } from './voice-turn-routing.ts';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

function clean(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[’'`]/g, '').replace(/[!?.,…]+/gu, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^(?:hey |alo |ey )?hafize /u, '').replace(/ hafize$/u, '').trim();
}
const two = (value: number) => String(value).padStart(2, '0');
const dayLine = (date: Date, withYear: boolean) => `${date.getDate()} ${MONTHS[date.getMonth()]}${withYear ? ' ' + date.getFullYear() : ''}, ${DAYS[date.getDay()]}`;

/** A spoken answer the phone can give at once, or null when the model should answer. */
export function instantVoiceAnswer(value: unknown, now: Date = new Date()): string | null {
  if (typeof value !== 'string' || !value.trim() || value.length > 160) return null;
  const vocative = voiceAcknowledgement(value);
  if (vocative) return vocative;
  const text = clean(value);
  if (!text) return null;
  if (/^(?:şu an |şimdi )?saat kaç(?: oldu)?(?: acaba)?$/u.test(text)) return `Saat ${two(now.getHours())}.${two(now.getMinutes())}.`;
  if (/^(?:bugün (?:ayın kaçı|günlerden ne|hangi gün|ne günü|ne)|bugünün tarihi (?:ne|nedir|kaç)|tarih ne|bugün tarih (?:ne|kaç)|hangi gündeyiz|günlerden ne)$/u.test(text)) return `Bugün ${dayLine(now, true)}.`;
  if (/^yarın (?:günlerden ne|hangi gün|ne günü|ayın kaçı)$/u.test(text)) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return `Yarın ${dayLine(tomorrow, tomorrow.getFullYear() !== now.getFullYear())}.`;
  }
  if (/^dün (?:günlerden ne|hangi gün|ne günü|ayın kaçıydı)$/u.test(text)) {
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return `Dün ${dayLine(yesterday, yesterday.getFullYear() !== now.getFullYear())}.`;
  }
  const days = dateDifferenceFor(value, now);
  if (days) {
    // "Bugün 20 Aralık 2026 Pazar; 29 Aralık 2026 Salı tarihine 9 gün var" → speak only the answer part.
    const answer = days.includes('; ') ? days.slice(days.indexOf('; ') + 2) : days;
    return answer.charAt(0).toLocaleUpperCase('tr-TR') + answer.slice(1) + '.';
  }
  const sum = calculationFor(value);
  if (sum) {
    const [expression, result] = sum.split(' ≈ ');
    const spoken = `${expression!.replace(/ \^ /g, ' üzeri ').replace(/ × /g, ' çarpı ').replace(/ \/ /g, ' bölü ').replace(/ \+ /g, ' artı ').replace(/ - /g, ' eksi ').replace(/√ ?/g, 'karekök ')}, ${result} eder.`;
    return spoken.charAt(0).toLocaleUpperCase('tr-TR') + spoken.slice(1);
  }
  if (/^(?:beni duyuyor musun|sesim geliyor mu|sesimi duyuyor musun|orada mısın|duyuyor musun)$/u.test(text)) return 'Evet, seni duyuyorum.';
  if (/^(?:teşekkürler|teşekkür ederim|çok teşekkür ederim|çok teşekkürler|sağ ol|sağol|çok sağ ol|eyvallah|eline sağlık)$/u.test(text)) return 'Rica ederim.';
  if (/^(?:görüşürüz|hoşça kal|şimdilik hoşça kal|bay bay|görüşmek üzere)$/u.test(text)) return 'Görüşürüz, kendine iyi bak.';
  if (/^iyi geceler$/u.test(text)) return 'İyi geceler.';
  return null;
}
