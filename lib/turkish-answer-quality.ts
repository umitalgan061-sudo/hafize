/**
 * Deterministic Turkish answer checks that run after the model writes and
 * before the answer is stored. They never call a model, so they cost nothing:
 *  - double-encoded Turkish letters ("Ã¼", "Ä±", "ÅŸ") are repaired,
 *  - a paragraph the model accidentally repeated back to back is kept once,
 *  - an answer that drifted into English while the user wrote in Turkish is
 *    flagged with a short Turkish note (the text itself is not machine-translated).
 * Code blocks and inline code are never changed.
 */

const MOJIBAKE: ReadonlyArray<readonly [string, string]> = [
  ['Ã§', 'ç'], ['Ã‡', 'Ç'], ['Ã¶', 'ö'], ['Ã–', 'Ö'], ['Ã¼', 'ü'], ['Ãœ', 'Ü'],
  ['Ä±', 'ı'], ['Ä°', 'İ'], ['ÄŸ', 'ğ'], ['Äž', 'Ğ'], ['ÅŸ', 'ş'], ['Åž', 'Ş'],
  ['Ã¢', 'â'], ['Ã®', 'î'], ['Ã»', 'û'],
  ['â€™', '’'], ['â€˜', '‘'], ['â€œ', '“'], ['â€\u009d', '”'], ['â€“', '–'], ['â€”', '—'], ['â€¦', '…'],
];
const MOJIBAKE_PATTERN = new RegExp(MOJIBAKE.map(([bad]) => bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
const MOJIBAKE_MAP = new Map(MOJIBAKE);

/** Splits text into prose and code segments; only prose is ever edited. */
function segments(text: string): Array<{ code: boolean; text: string }> {
  const out: Array<{ code: boolean; text: string }> = [];
  const pattern = /```[\s\S]*?(?:```|$)|`[^`\n]+`/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index! > last) out.push({ code: false, text: text.slice(last, match.index) });
    out.push({ code: true, text: match[0] });
    last = match.index! + match[0].length;
  }
  if (last < text.length) out.push({ code: false, text: text.slice(last) });
  return out;
}

function mapProse(text: string, fn: (prose: string) => string): string {
  return segments(text).map((s) => (s.code ? s.text : fn(s.text))).join('');
}

function prose(text: string): string {
  return segments(text).filter((s) => !s.code).map((s) => s.text).join(' ');
}

function countMojibake(text: string): number {
  return (prose(text).match(MOJIBAKE_PATTERN) ?? []).length;
}

/**
 * Repairs double-encoded Turkish letters in prose. Needs two or more hits so a
 * single odd character is left alone, and is skipped when the user's own
 * message contains such sequences (they may be asking about them).
 */
export function repairMojibake(answer: string, userText = ''): { text: string; repaired: number } {
  const hits = countMojibake(answer);
  if (hits < 2 || countMojibake(userText) > 0) return { text: answer, repaired: 0 };
  return { text: mapProse(answer, (p) => p.replace(MOJIBAKE_PATTERN, (bad) => MOJIBAKE_MAP.get(bad) ?? bad)), repaired: hits };
}

/** Keeps one copy of a paragraph that the model repeated immediately after itself. */
export function collapseRepeatedParagraphs(answer: string): { text: string; removed: number } {
  if (/```/.test(answer)) return { text: answer, removed: 0 };
  const parts = answer.split(/(\n{2,})/);
  const kept: string[] = [];
  let removed = 0;
  let previous = '';
  for (let i = 0; i < parts.length; i += 2) {
    const paragraph = parts[i];
    const key = paragraph.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
    if (key.length >= 40 && key === previous) { removed++; continue; }
    if (kept.length) kept.push(parts[i - 1] ?? '\n\n');
    kept.push(paragraph);
    if (key) previous = key;
  }
  return removed ? { text: kept.join(''), removed } : { text: answer, removed: 0 };
}

const TURKISH_WORDS = new Set(['ve', 'bir', 'bu', 'şu', 'için', 'ile', 'de', 'da', 'mi', 'mı', 'mu', 'mü', 'ne', 'nasıl', 'neden', 'ben', 'sen', 'biz', 'değil', 'var', 'yok', 'çok', 'gibi', 'ama', 'ancak', 'daha', 'olarak', 'olan', 'kadar', 'sonra', 'önce', 'şimdi', 'lütfen', 'bana', 'beni', 'benim', 'senin', 'yap', 'yaz', 'göster', 'nedir', 'misin', 'musun', 'mısın', 'müsün', 'evet', 'hayır', 'tamam', 'merhaba']);
const ENGLISH_WORDS = new Set(['the', 'and', 'is', 'are', 'was', 'were', 'you', 'your', 'to', 'of', 'for', 'with', 'that', 'this', 'it', 'in', 'on', 'can', 'will', 'would', 'should', 'have', 'has', 'be', 'not', 'or', 'as', 'at', 'by', 'from', 'here', 'there', 'which', 'what', 'how', 'if', 'they', 'we', 'i', 'an', 'a']);
const ENGLISH_WANTED = /(?:^|[^\p{L}])(?:ingilizce|english|translat|çevir|tercüme)/u;

function words(text: string): string[] {
  return prose(text)
    .replace(/https?:\/\/\S+/g, ' ')
    .toLocaleLowerCase('tr-TR')
    .split(/[^\p{L}']+/u)
    .filter(Boolean);
}

export interface LanguageProfile { words: number; turkish: number; english: number; turkishLetters: number }

export function languageProfile(text: string): LanguageProfile {
  const list = words(text);
  return {
    words: list.length,
    turkish: list.filter((w) => TURKISH_WORDS.has(w)).length,
    english: list.filter((w) => ENGLISH_WORDS.has(w)).length,
    turkishLetters: (prose(text).match(/[çğışöüÇĞİŞÖÜ]/g) ?? []).length,
  };
}

/** The user wrote in Turkish, did not ask for English, and the answer is mostly English prose. */
export function driftedToEnglish(userText: string, answer: string): boolean {
  if (!userText || ENGLISH_WANTED.test(userText.toLocaleLowerCase('tr-TR'))) return false;
  const user = languageProfile(userText);
  const userTurkish = user.turkish + user.turkishLetters > 0 && user.english <= user.turkish + Math.ceil(user.turkishLetters / 2);
  if (!userTurkish) return false;
  const reply = languageProfile(answer);
  if (reply.words < 25) return false;
  const englishShare = reply.english / reply.words;
  const turkishShare = (reply.turkish + reply.turkishLetters / 3) / reply.words;
  return englishShare >= 0.15 && turkishShare < 0.04;
}

export const ENGLISH_DRIFT_NOTE = 'Not: Bu yanıt yanlışlıkla İngilizce yazıldı. Türkçesini istersen "Türkçe yaz" demen yeterli.';

export interface QualityResult {
  text: string;
  /** Note to add after the answer; empty when nothing needs saying. */
  note: string;
  flags: { mojibake: number; repeated: number; englishDrift: boolean };
}

/**
 * [streamed] answers are already on screen, so only the note can be added;
 * otherwise the repaired text replaces the answer.
 */
export function checkTurkishAnswer(userText: string, answer: string, streamed: boolean): QualityResult {
  let text = answer;
  let mojibake = 0;
  let repeated = 0;
  if (!streamed) {
    const fixed = repairMojibake(text, userText);
    text = fixed.text; mojibake = fixed.repaired;
    const collapsed = collapseRepeatedParagraphs(text);
    text = collapsed.text; repeated = collapsed.removed;
  }
  const englishDrift = driftedToEnglish(userText, text);
  return { text, note: englishDrift ? ENGLISH_DRIFT_NOTE : '', flags: { mojibake, repeated, englishDrift } };
}
