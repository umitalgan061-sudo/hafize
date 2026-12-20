// Turkish request normalization for intent reading. Deterministic and free: no model call, no quota.
// It undoes the usual ways a typed Turkish request drifts from dictionary spelling, so the rule and
// concept layers see one canonical form:
//   - missing Turkish letters (folded: ı→i, ş→s, ğ→g, ü→u, ö→o, ç→c),
//   - a question particle glued to the verb ("yağacakmı" → "yağacak mı"),
//   - spoken endings ("gidiyo" → "gidiyor", "olcak" → "olacak", "baksana" → "bak"),
//   - English words inside Turkish ("weather", "reminder kur", "check eder misin"),
//   - Turkish phonetic spellings of loanwords ("meyil" → "mail"),
//   - small typos in the words that carry the request ("yamur", "alram", "arştır"),
// and lists every change it made, so a reading can be explained.

export type Normalized = { readonly text: string; readonly changes: readonly string[] };

const FOLD: Readonly<Record<string, string>> = { 'ı': 'i', 'ş': 's', 'ğ': 'g', 'ç': 'c', 'ö': 'o', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
const fold = (text: string) => text.replace(/[ışğçöüâîû]/g, (letter) => FOLD[letter] ?? letter);

// Words that carry a request. Typos are corrected only toward these, and only for words of five
// letters or more, so short everyday words are never rewritten.
const LEXICON = [
  'yagmur', 'yagacak', 'yarin', 'alarm', 'hatirlat', 'hatirlatici', 'hatirla', 'arastir', 'karsilastir', 'resim',
  'gorsel', 'mesaj', 'gelen', 'calistir', 'duzelt', 'uyandir', 'kaydet', 'hafiza', 'toplanti', 'takvim',
  'sicaklik', 'derece', 'ruzgar', 'durumu', 'fonksiyon', 'randevu', 'fatura', 'fiyat', 'bitcoin', 'haber',
  'sayfa', 'tarayici', 'sekme', 'notlar', 'gonder', 'ozetle', 'internet', 'github', 'deploy', 'commit', 'branch',
  'test', 'kontrol', 'tasarla', 'logo', 'diyagram', 'sabah', 'aksam', 'pazartesi', 'carsamba', 'persembe',
  'cumartesi', 'hafta', 'kaynak', 'rapor', 'analiz', 'derle', 'hata', 'gelen kutu', 'posta'
].filter((word) => !word.includes(' '));
const LEXICON_SET = new Set(LEXICON);
// Common words a typo correction must never turn into a request word.
const PROTECTED_STEMS = ['hafize', 'hazir', 'gecen', 'gecti', 'yerine', 'sevme', 'calis', 'devlet', 'arasi', 'taslak', 'mesafe',
  'postgre', 'seker', 'yapaca', 'yapaci', 'tasarim', 'tasarli', 'gecir', 'kalkma', 'hazirla', 'yarid', 'yarim', 'yaris', 'dertles'];
const PROTECTED = new Set([
  'yarim', 'yazin', 'resmi', 'resmen', 'hatira', 'hatiralar', 'alarak', 'alirim', 'alarmi', 'derken', 'sabahki',
  'sayfam', 'mesaim', 'haberim', 'tasarim', 'gelin', 'gelecek', 'gelir', 'testi', 'derece', 'hafif', 'haftalik',
  'durum', 'duruma', 'kontrolu', 'fiyati', 'yarisi', 'yarinki', 'aksamki', 'yagli', 'yagmuru', 'kayit', 'kaydi',
  'raporu', 'hatali', 'hatalar', 'haberler', 'hatirladin', 'hatirliyor', 'hatirliyorum', 'notlari', 'notlarim'
]);

// English inside Turkish, matched at the start of a word so Turkish endings stay ("emailleri", "memoryne").
const ENGLISH: ReadonlyArray<readonly [string, string]> = [
  ['weather', 'hava durumu'], ['reminder', 'hatirlatici'], ['remind', 'hatirlat'], ['research', 'arastir'],
  ['search', 'ara'], ['check', 'kontrol'], ['memory', 'hafiza'], ['e-mail', 'mail'], ['email', 'mail'],
  ['draw', 'ciz'], ['design', 'tasarla'], ['fix', 'duzelt'], ['schedule', 'planla'], ['translate', 'cevir'],
  ['meeting', 'toplanti'], ['calendar', 'takvim'], ['browser', 'tarayici'], ['picture', 'resim'], ['photo', 'foto'],
  ['download', 'indir'], ['upload', 'yukle'], ['summarize', 'ozetle'], ['summary', 'ozet'], ['note', 'not']
];
// Turkish phonetic spellings of loanwords.
const PHONETIC: ReadonlyArray<readonly [string, string]> = [
  ['imeyl', 'mail'], ['imeil', 'mail'], ['meyil', 'mail'], ['meyl', 'mail'], ['meil', 'mail']
];
// English verbs used with a Turkish light verb: "alarm set et" → "alarm kur", "push et" stays develop vocabulary.
const LIGHT_VERB = /(?<![\p{L}\p{N}])set (?:et|eder|edermisin|eder misin|edin|edebilir)\p{L}*/gu;

/** Damerau–Levenshtein distance (adjacent swaps count once), cut off above two. */
export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const rows = a.length + 1, cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i += 1) for (let j = 1; j < cols; j += 1) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[rows - 1]![cols - 1]!;
}

/** The request word a typo most likely stands for, keeping the typed ending ("yamurlu" → "yagmurlu"). */
export function correctWord(token: string): string | null {
  if (token.length < 4 || PROTECTED.has(token) || LEXICON_SET.has(token) || /\d/.test(token)) return null;
  if (PROTECTED_STEMS.some((stem) => token.startsWith(stem))) return null;
  if (LEXICON.some((word) => token.startsWith(word))) return null;
  let best: { word: string; rest: string; distance: number } | null = null;
  for (const word of LEXICON) {
    if (word.length < 5 || word[0] !== token[0]) continue;
    const allowed = word.length >= 7 ? 2 : 1;
    for (const shift of [0, -1, 1]) {
      const cut = word.length + shift;
      if (cut < 4 || cut > token.length) continue;
      const head = token.slice(0, cut);
      const distance = editDistance(head, word);
      if (distance === 0 || distance > allowed) continue;
      // An ending is kept only when it is short, so a different long word is not taken for a typo.
      const rest = token.slice(cut);
      if (rest.length > 5) continue;
      if (!best || distance < best.distance || (distance === best.distance && word.length > best.word.length)) best = { word, rest, distance };
    }
  }
  return best ? best.word + best.rest : null;
}

// A question particle written together with the verb: "yağacakmı", "bakarmısın", "okurmusun".
const GLUED_QUESTION = /^(\p{L}{3,}?(?:r|k|yor|cak|cek|dir|tir|lar|ler|ir|ur|ar|er))(mi|mu|misin|musun|miyim|miyiz|misiniz|musunuz)$/u;
// Spoken imperative "-sana / -sene": "baksana" → "bak", "hatırlatsana" → "hatırlat".
const SPOKEN_IMPERATIVE = /^(\p{L}{2,}?)(?:sana|sene|saniza|senize)$/u;

/**
 * Canonical form of a request. Typo correction is off by default: request-understanding.ts asks for
 * it only when the plain reading finds no tool request, so a correctly spelled message is never
 * rewritten toward a different word.
 */
export function normalizeTurkishRequest(input: string, options: { readonly correctTypos?: boolean } = {}): Normalized {
  const changes: string[] = [];
  let text = fold(String(input ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200));
  text = text.replace(LIGHT_VERB, (match) => { changes.push(match + '→kur'); return 'kur'; });
  const out: string[] = [];
  for (const raw of text.split(' ')) {
    const match = /^([^\p{L}\p{N}]*)([\p{L}\p{N}.:/@-]*?)([^\p{L}\p{N}]*)$/u.exec(raw);
    if (!match) { out.push(raw); continue; }
    const [, lead, body, trail] = match;
    let word = body ?? '';
    if (!/^[\p{L}-]+$/u.test(word)) { out.push(raw); continue; }
    const before = word;
    for (const [english, turkish] of ENGLISH) if (word.startsWith(english) && word.length - english.length <= 6) { word = turkish + word.slice(english.length); break; }
    for (const [spoken, loan] of PHONETIC) if (word.startsWith(spoken) && word.length - spoken.length <= 6) { word = loan + word.slice(spoken.length); break; }
    word = word.replace(/(\p{L}{2,}[iu]yo)$/u, '$1r').replace(/^olcak/u, 'olacak').replace(/^gelcek/u, 'gelecek');
    const imperative = SPOKEN_IMPERATIVE.exec(word);
    if (imperative && imperative[1]!.length >= 2) word = imperative[1]!;
    let particle = '';
    const glued = GLUED_QUESTION.exec(word);
    if (glued && !LEXICON_SET.has(word)) { word = glued[1]!; particle = glued[2]!; }
    const corrected = options.correctTypos ? correctWord(word) : null;
    if (corrected) word = corrected;
    if (word !== before || particle) changes.push(before + '→' + word + (particle ? ' ' + particle : ''));
    out.push((lead ?? '') + word + (particle ? ' ' + particle : '') + (trail ?? ''));
  }
  return { text: out.join(' ').replace(/\s+/g, ' ').trim(), changes };
}
