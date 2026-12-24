/**
 * Deterministic gate for tiny, self-contained chat turns.
 *
 * This is deliberately conservative: a short question is not automatically simple.
 * Anything that needs live facts, browsing, project state, a previous turn, an attachment,
 * or an action must stay on the normal assistant route.
 */
function folded(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').toLocaleLowerCase('tr-TR').trim();
}

const LIVE_OR_TOOL_REQUEST = /\b(?:bugun|yarin|simdi|su an|anlik|guncel|son dakika|en son|haber|haberler|hava durumu|hava nasil|sicaklik|kac derece|doviz|kur|borsa|fiyat|ucret|indirim|stok|rezervasyon|sefer|trafik|ulasim|saat kac|nufus|istatistik|aktif|calisiyor mu|surum|api|ajan|proje|depo|github|dosya|ek dosya|mail|e posta|internetten|internet|web|arastir|kaynak|link|url|site|sayfa|indir|oku|ara|bul|goster|kontrol et|kontrol|ac|calistir|merge|commit|deploy|canliya al|guncelle|duzelt|olustur|gonder|sil|rezervasyon|restoran|otel|kafe|isletme|magaza|yakin|yakinda|yakindaki)\b/u;
const CONTEXT_REFERENCE = /\b(?:bunu|sun(u|un)|onu|onun|bunlar|sunlar|onlar|onceki|az once|demin|yukaridaki|asagidaki|peki|devam|aynisi|ayni sekilde|burada|orada|bu resim|bu dosya)\b/u;
const QUESTION_WORD = /\b(?:ne|kim|neresi|nerede|hangi|hangisi|kac|nasil|neden|what|who|where|which|how|why)\b/u;
const QUESTION_END = /(?:\b(?:nedir|ne demek|ne anlama gelir|kimdir|neresi|nerede|hangisi|hangi|kac eder|kactir|nasil calisir|nasil olusur|neden olur|what is|who is|where is|which is|what does)\??)$/u;
const SIMPLE_MATH = /^\s*\d{1,7}\s*[+\-*/×x]\s*\d{1,7}\s*(?:=\s*)?\?\s*$/u;

export function isFastStandaloneQuestion(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const source = value.normalize('NFKC').trim();
  if (!source || source.length > 180 || /[\r\n;,]/u.test(source) || /https?:\/\//iu.test(source)) return false;
  const text = folded(source);
  if (LIVE_OR_TOOL_REQUEST.test(text) || CONTEXT_REFERENCE.test(text) || /\b(?:ve|ayrica|bir de|sonra)\b/u.test(text)) return false;

  const wordCount = text.split(/\s+/u).filter(Boolean).length;
  if (wordCount < 2 || wordCount > 18) return false;
  const questionMarks = (text.match(/\?/gu) || []).length;
  if (questionMarks > 1) return false;
  if (SIMPLE_MATH.test(text)) return true;

  return (questionMarks === 1 && QUESTION_WORD.test(text)) || QUESTION_END.test(text);
}

const SIMPLE_SMALLTALK = /^(?:(?:merhaba|selam|hey|gunaydin|iyi aksamlar|iyi geceler)(?: hafize)?|(?:merhaba nasilsin|selam nasilsin|nasilsin|sen kimsin|kimsin|adin ne|ismin ne)(?: hafize)?|(?:merhaba |selam )?kendini(?: turkce olarak)? (?:kisaca )?tanit(?: ve hangi konularda bana yardimci olabilecegini acikla)?|(?:hangi konularda bana yardimci olabilirsin|neler yapabilirsin|ne yapabilirsin))$/u;

export function isFastStandaloneChat(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 240) return false;
  return SIMPLE_SMALLTALK.test(folded(value).replace(/[!?.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim())
    || isFastStandaloneQuestion(value);
}

/** Short, factual answers should be direct, not a mini agent task. */
export const FAST_CHAT_SYSTEM_PROMPT =
  'Sen Hafize’sin. Kullanıcının kısa ve bağımsız sorusuna Türkçe, doğrudan ve sade cevap ver. ' +
  'Bu hızlı sohbette araç çağırma, plan üretme veya çok adımlı analiz yapma. ' +
  'Gereksiz giriş yapma; mümkünse 1–3 cümleyle yanıtla. ' +
  'Bilgin yeterli değilse uydurmak yerine emin olmadığını açıkça söyle. ' +
  'Güncel bilgi ya da dış kaynak gerektiren bir soruyu tahmin etme.';

import { describe, expect, it } from 'vitest';
import { isFastStandaloneChat, isFastStandaloneQuestion } from './fast-chat-routing.ts';

describe('fast standalone chat routing', () => {
  it('recognizes short, independent knowledge questions and arithmetic', () => {
    for (const prompt of [
      "Türkiye'nin başkenti neresi?",
      'HTML nedir?',
      'Su kaç derecede donar?',
      'Gökyüzü neden mavi?',
      '5 + 7 kaç eder?',
      'What is a variable?'
    ]) expect(isFastStandaloneQuestion(prompt), prompt).toBe(true);
  });

  it('recognizes greetings and simple identity questions', () => {
    for (const prompt of ['Merhaba', 'İyi akşamlar!', 'Nasılsın?', 'Sen kimsin?']) {
      expect(isFastStandaloneChat(prompt), prompt).toBe(true);
    }
  });

  it('keeps live data, tools, local discovery and context-dependent requests out', () => {
    for (const prompt of [
      'Bugün Ankara hava nasıl?',
      'Güncel dolar kuru kaç?',
      'Bana en yakın nöbetçi eczane nerede?',
      'Bunu neden yaptın?',
      'İnternetten araştır: Türkiye nüfusu kaç?',
      'Hafize şu an hangi modeli kullanıyor?',
      "Türkiye'nin başkenti neresi ve nüfusu kaç?",
      'Birinci sonucu aç'
    ]) expect(isFastStandaloneChat(prompt), prompt).toBe(false);
  });
});
