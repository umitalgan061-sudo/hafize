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

const LIVE_OR_TOOL_REQUEST = /\\b(?:bugun|yarin|simdi|su an|anlik|guncel|current|today|tonight|now|latest|live|son dakika|en son|haber\\w*|weather|hava|sicaklik\\w*|kac derece|doviz\\w*|dolar\\w*|euro\\w*|lira\\w*|usd|eur|btc|bitcoin|kripto\\w*|altin\\w*|borsa\\w*|fiyat\\w*|ucret\\w*|indirim\\w*|stok\\w*|rezervasyon\\w*|sefer\\w*|trafik\\w*|ulasim\\w*|saat kac|time now|what time|nufus\\w*|istatistik\\w*|aktif|calisiyor mu|surum\\w*|proje\\w*|depo\\w*|github|dosya\\w*|ek dosya|mail|e posta|internetten|internet|web|arastir\\w*|kaynak\\w*|link|url|site\\w*|sayfa\\w*|indir\\w*|oku\\w*|ara\\w*|bul\\w*|goster\\w*|kontrol et|kontrol\\w*|ac\\w*|calistir\\w*|merge|commit|deploy|canliya al|guncelle\\w*|duzelt\\w*|olustur\\w*|gonder\\w*|sil\\w*|restoran\\w*|otel\\w*|kafe\\w*|eczane\\w*|hastane\\w*|market\\w*|avm|isletme\\w*|magaza\\w*|yakin\\w*|yakinda|yakindaki|mac\\w*|skor\\w*|puan\\w*|fikstur\\w*|lig\\w*|takim\\w*|oynuyor\\w*|canli\\w*|20\\d{2})\\b/u;
const APP_STATE_REFERENCE = /\\b(?:hafize|retake)\\b.{0,70}\\b(?:model\\w*|ajan\\w*|api\\w*|surum\\w*|durum\\w*|calisiyor|aktif|canli\\w*|yayinda\\w*|bellek\\w*|hafiza\\w*)\\b/u;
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
