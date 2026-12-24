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

const LIVE_OR_TOOL_REQUEST = /\b(?:bugun|yarin|simdi|su an|anlik|guncel|son dakika|en son|haber|haberler|hava durumu(?: nasil)?|hava nasil|sicaklik|kac derece|doviz|kur|borsa|fiyat|ucret|indirim|stok|rezervasyon|sefer|trafik|ulasim|saat kac|nufus|istatistik|aktif|calisiyor mu|surum|proje|depo|github|dosya|ek dosya|mail|e posta|internetten|internet|web|arastir|kaynak|link|url|site|sayfa|indir|oku|ara|bul|goster|kontrol et|kontrol|ac|calistir|merge|commit|deploy|canliya al|guncelle|duzelt|olustur|gonder|sil|restoran|otel|kafe|eczane|hastane|market|avm|isletme|magaza|yakin|yakinda|yakindaki|mac|skor|puan|fikstur|lig|takim|oynuyor|canli|20\d{2})\b/u;
const APP_STATE_REFERENCE = /\b(?:hafize|retake)\b.{0,70}\b(?:model|ajan|api|surum|durum|calisiyor|aktif|canli|yayinda|bellek|hafiza)\b/u;
const CONTEXT_REFERENCE = /\b(?:bunu|sun(u|un)|onu|onun|bunlar|sunlar|onlar|onceki|az once|demin|yukaridaki|asagidaki|peki|devam|aynisi|ayni sekilde|burada|orada|bu resim|bu dosya)\b/u;
const QUESTION_WORD = /\b(?:ne|kim|neresi|nerede|hangi|hangisi|kac|nasil|neden|what|who|where|which|how|why)\b/u;
const QUESTION_END = /(?:\b(?:nedir|ne demek|ne anlama gelir|kimdir|neresi|nerede|hangisi|hangi|kac eder|kactir|nasil calisir|nasil olusur|neden olur|what is|who is|where is|which is|what does)\??)$/u;
const SIMPLE_MATH = /^\s*\d{1,7}\s*(?:\+|-|\*|÷|×|x)\s*\d{1,7}\s*(?:=\s*)?\?\s*$/u;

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

  // Accept common Turkish question forms even when the user omits the question mark.
  const bareCue = /\\b(?:kim|neresi|nerede|hangi|hangisi|kac|nasil|neden|nedir|kactir)\\b/u.test(text);
  if (/^(?:ne demek|ne anlama gelir|nasil calisir|nasil olusur|neden olur)\\??$/u.test(text)) return false;
  return (questionMarks === 1 && QUESTION_WORD.test(text)) || QUESTION_END.test(text) || (questionMarks === 0 && wordCount >= 3 && bareCue);
}

const SIMPLE_SMALLTALK = /^(?:(?:merhaba|selam|hey|gunaydin|iyi aksamlar|iyi geceler|iyi gunler|tesekkurler|tesekkur ederim|sag ol|cok sag ol|gorusuruz|hosca kal)(?: hafize)?|(?:merhaba nasilsin|selam nasilsin|nasilsin|sen kimsin|kimsin|adin ne|ismin ne)(?: hafize)?|(?:merhaba |selam )?kendini(?: turkce olarak)? (?:kisaca )?tanit(?: ve hangi konularda bana yardimci olabilecegini acikla)?|(?:hangi konularda bana yardimci olabilirsin|neler yapabilirsin|ne yapabilirsin))$/u;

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
