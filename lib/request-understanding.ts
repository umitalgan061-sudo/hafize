// Context-aware reading of one Turkish request. Builds on the rule scores of intent-classifier.ts
// and adds what a single-message classifier cannot see: several asks in one message, references to
// earlier turns, missing details, stated preferences, clashes with decisions the user already made,
// asks that need a tool this run does not have, and how much work the request needs.
// Deterministic: no model call, no quota. evals/intent/tr-acceptance.json is its offline measurement.

import { classifyIntent, foldTurkish, scoreIntents, type Intent } from './intent-classifier.ts';
import { normalizeTurkishRequest } from './turkish-normalize.ts';
import { similarIntent } from './intent-similarity.ts';

export type WorkMode = 'fast' | 'standard' | 'deep' | 'research' | 'multi_step';
export type Decision = { readonly id: string; readonly summary: string; readonly avoid: ReadonlyArray<ReadonlyArray<string>> };
export type RequestContext = {
  /** Earlier user messages of the conversation, oldest first. */
  readonly history?: readonly string[];
  /** Tool names this run can use. Leave out when unknown: nothing is then reported unavailable. */
  readonly availableTools?: readonly string[];
  /** Decisions the user recorded, e.g. "no paid plan". */
  readonly decisions?: readonly Decision[];
};
export type RequestUnderstanding = {
  readonly primary: Intent;
  readonly intents: readonly Intent[];
  readonly confidence: number;
  /** The request leans on an earlier turn ("bunu", "peki Ankara'da?", "devam et"). */
  readonly references: boolean;
  /** The intent came from the conversation, not from this message's own words. */
  readonly inherited: boolean;
  /** A detail the work needs is missing, so asking back beats guessing. */
  readonly clarify: boolean;
  /** The message states how the user wants things done from now on. */
  readonly preference: boolean;
  /** Recorded decisions this request would go against. */
  readonly conflicts: readonly string[];
  /** Intents whose tools are not available in this run. */
  readonly unavailable: readonly Intent[];
  readonly mode: WorkMode;
  /**
   * The reading is not sure: no rule matched with confidence and the intent came only from a fallback
   * (typo correction or similarity to known requests), or nothing matched at all. An unsure turn keeps
   * every tool and the full round budget, so the model decides; no extra model call is made.
   */
  readonly uncertain: boolean;
  /** Which layers produced the reading: rules, normalized, typo, concept, context, similarity. For logs and tests. */
  readonly signals: readonly string[];
};

const TOOL_INTENTS: ReadonlySet<Intent> = new Set(['image', 'develop', 'memory', 'schedule', 'device', 'browse', 'email', 'weather', 'research']);
// Tool families each intent needs. Device and schedule are served outside the agent tool loop.
const NEEDS: Readonly<Partial<Record<Intent, RegExp>>> = {
  image: /^(?:image_generate|diagram_render)$/,
  develop: /^(?:github_[a-z_]+|git_run|code_run|test_run|shell_run|workspace_[a-z]+|fs_read|project_health)$/,
  memory: /^memory_[a-z]+$/,
  browse: /^(?:web_page_[a-z]+|browser_[a-z_]+)$/,
  email: /^gmail_[a-z]+$/,
  weather: /^weather_forecast$/,
  research: /^(?:research_run|web_search|web_page_read|web_page_render)$/
};

/** Asks whose tool family is absent from this run's tool list. */
export function missingToolIntents(intents: readonly Intent[], toolNames: readonly string[]): Intent[] {
  return intents.filter((intent) => { const need = NEEDS[intent]; return need ? !toolNames.some((name) => need.test(name)) : false; });
}

const MISSING_LABELS: Readonly<Partial<Record<Intent, string>>> = {
  image: 'görsel üretme', develop: 'kod ve depo işlemleri', memory: 'kalıcı hafıza', browse: 'web sayfası açma',
  email: 'e-posta okuma', weather: 'hava durumu servisi', research: 'web araştırması'
};

/** Told to the model when the request needs a tool this run does not have, so it never acts as if it used one. */
export function missingToolInstruction(intents: readonly Intent[]): string {
  const labels = intents.map((intent) => MISSING_LABELS[intent]).filter((label): label is string => Boolean(label));
  if (!labels.length) return '';
  return 'Bu istek için gereken şu yetenekler bu oturumda kullanılamıyor: ' + labels.join(', ') +
    '. Bunları kullanmış, okumuş veya yapmış gibi davranma ve sonuç uydurma. Kullanıcıya hangi kısmın şu an yapılamadığını açıkça söyle; elindeki araçlarla yapılabilen kısmı yap.';
}

const B = '(?<![\\p{L}\\p{N}])', E = '(?![\\p{L}\\p{N}])';
const rx = (body: string) => new RegExp(B + '(?:' + body + ')' + E, 'u');
// Matched on text without Turkish letters, so typing style does not matter.
const REFERENCE = rx('bunu|onu|sunu|bunun|onun|ondan|buna|ona|orada|oradaki|oraya|aynisini|ayni sekilde|az once|demin|yukaridaki|onceki|ilkine|ilkini|ikincisine|sonuncusuna|bir daha|tekrar|devam et|devam edelim|kaldigimiz yerden|sira(?:daki)?|bir sonraki adim|dunku|su ana kadar|bulduklarini|peki|ya|yeni kaynaklari|(?:ilk|ikinci|ucuncu|son)(?:ini|une|ine)?|(?:ilk|ikinci|son) (?:baglanti|sonuc|link|madde)\\p{L}*');
// Wider reference cues: pronoun stems with any ending ("bunların", "orayı"), continuation words
// ("yine", "sonraki", "aynısı"), a leading "bir de / o zaman", and "X'i de ekle" after earlier work.
const REFERENCE_WIDE = rx('(?:bun|sun|on)lar\\p{L}*|ora(?:s|y|d)\\p{L}*|aynisi\\p{L}*|ayni|yine|gene|hala|sonraki|adim\\p{L}*|o zaman|\\p{L}+ (?:da|de) (?:ekle|yap|kur|bak|ac|yaz)\\p{L}*');
const LEADING_REFERENCE = /^(?:peki|ya|bir de|bi de|o zaman|tamam|hadi|bide|şimdi (?:de|da)|simdi (?:de|da))(?![\p{L}\p{N}])/u;
// A short change to the earlier result or task: "arka planı beyaz olsun", "yazısı daha büyük olsun",
// "iki saat ileri al", "bir saat sonrasına ertele". Only with a conversation to change.
const EDIT_EARLIER = rx('(?:\\p{L}+ ){0,3}olsun|(?:\\p{L}+ ){0,3}(?:ileri|geri|sonraya|sonrasına|öne|one|sonrasina) al\\p{L}*|(?:\\p{L}+ ){0,3}ertele\\p{L}*');
// "üçüncüsünü aç", "sonuncusuna gir": an ordinal standing for one of the earlier results.
const ORDINAL_PICK = rx('(?:ilk|birinci|ikinci|ucuncu|dorduncu|besinci|altinci|son|sonuncu)(?:s[iu]n[iuae]|s[iu]ne|i|u|une|ine)? (?:ac|gir|git|bak|oku)\\p{L}*');
// General-knowledge questions about weather itself ("yağmur nasıl oluşur") are not forecasts.
const HOW_IT_WORKS = rx('nasil olusur|neden olusur|nasil olur da|nasil calisir|ne demek|nedir|neden yagar|nasil yagar');
// Opening one of the results found earlier ("ilk sonucu aç", "ikinci bağlantıya git") is browsing.
const OPEN_RESULT = rx('(?:ilk|ikinci|ucuncu|son|diger|obur)\\p{L}* (?:sonuc|baglanti|link|madde|sayfa|site)\\p{L}* (?:ac|git|gir|bak)\\p{L}*');
// A bare pointer word with nothing earlier to point at: "şunu araştır", "kaydet şunu".
const BARE_POINTER = rx('bunu|sunu|onu|bunlari|sunlari|onlari');
const PREFERENCE = rx('bundan sonra|her zaman|hep|asla|hicbir zaman|sevmem|sevmiyorum|hoslanmiyorum|hoslanmam|tercih ederim|diye hitap et|olarak (?:ver|goster|yaz)|kullan,? .{0,30}degil|dikkat et|bir daha onerme|onerme');
const TIME = rx('\\d+[\\p{L}]*|sabah|aksam|ogle(?:n)?|gece|yarin|bugun|pazartesi|sali|carsamba|persembe|cuma|cumartesi|pazar|hafta(?:ya|lik|ki)?|ay(?:in|a)?|saat|dakika|once|sonra|bucuk');
const DEEP = rx('neden(?:ini)?|analiz|incele|profil\\p{L}*|sizinti\\p{L}*|guvenlik|yeniden yaz|optimiz\\p{L}*|kucult|kisalt|migration|acilis suresi|veri kayb\\p{L}*');
const COMPARE = rx('karsilastir\\p{L}*|kiyasla\\p{L}*|farki(?:ni)?|farklari(?:ni)?');
const WEB_RESEARCH = rx('arastir\\p{L}*|kaynak\\p{L}*|literatur\\p{L}*|internet\\p{L}*|web|guncel|haber\\p{L}*|dokumantasyon\\p{L}*');
const RESEARCH_DEPTH = rx('arastir\\p{L}*|rapor\\p{L}*|kaynak\\p{L}*|karsilastir\\p{L}*|literatur\\p{L}*|derinlemesine');
const ACTION = /(?<![\p{L}\p{N}])(?:düzelt|aç|merge et|birleştir|çalıştır|güncelle|yaz|ekle|sil|gönder|oluştur|kur|test et|yayınla|deploy et)(?![\p{L}\p{N}])/gu;
// Clause boundaries for several asks in one message.
const SPLIT = /\s*(?:[;\n]|,\s*(?:ve\s+)?(?:sonra|ardından|ayrıca|bir de|daha sonra)?\s*|\s(?:ve sonra|ve ardından|ardından|ayrıca|bir de|daha sonra|sonra|ve)\s)\s*/u;
const CLAUSE_MIN = 1.5;

function normal(text: string): string {
  return String(text ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200);
}
const words = (text: string) => text.split(/\s+/).filter(Boolean);

function topToolIntent(text: string): { intent: Intent; score: number } | null {
  const top = scoreIntents(text)[0];
  return top && TOOL_INTENTS.has(top.intent) ? { intent: top.intent, score: top.score } : null;
}

/** The latest earlier user message that clearly asked for a tool, newest first. */
function conversationIntent(history: readonly string[]): Intent | null {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const hit = topToolIntent(history[index]);
    if (hit) return hit.intent;
  }
  return null;
}

function stems(text: string): string[] {
  return words(foldTurkish(normal(text)).replace(/[^\p{L}\p{N}\s]/gu, ' '));
}
// Turkish negative forms after a verb stem: yükseltmeden, geçmeyelim, değiştirmeden, kapatmayın.
const NEGATED = /m[ae](?:d[ae]n|y[ae]l[ıi]m|y[ıi]n|y[ae]c|z|s[ıi]n)/;
function conflicts(text: string, decisions: readonly Decision[]): string[] {
  const tokens = stems(text);
  return decisions.filter((decision) => decision.avoid.some((parts) => {
    let negated = false;
    const found = parts.every((part) => tokens.some((token) => {
      if (!token.startsWith(part)) return false;
      if (part === parts[parts.length - 1] && parts.length > 1 && NEGATED.test(token.slice(part.length))) negated = true;
      return true;
    }));
    return found && !negated;
  })).map((decision) => decision.id);
}

function needsDetail(intent: Intent, value: string, folded: string): boolean {
  const count = words(value).length;
  switch (intent) {
    case 'device': return /(?:alarm|uyandır)/u.test(value) ? !TIME.test(folded) : count <= 1;
    case 'schedule': return !TIME.test(folded);
    case 'email': return count <= 2;
    case 'image': return count <= 2 || /(?:bir şey|bişey|birşey) çiz/u.test(value);
    case 'memory': return count <= 1;
    case 'develop': return count <= 3;
    default: return false;
  }
}

/** Tool intents of one reading: each clause scored on its own, confident ones kept in message order. */
function readClauses(value: string, correctTypos: boolean, clauseValue = value): { found: Intent[]; guess: ReturnType<typeof classifyIntent>; text: string; changed: boolean } {
  const whole = normalizeTurkishRequest(value, { correctTypos });
  const guess = classifyIntent(whole.text);
  const found: Intent[] = [];
  for (const clause of clauseValue.split(SPLIT)) {
    const hit = clause && scoreIntents(normalizeTurkishRequest(clause, { correctTypos }).text)[0];
    if (hit && TOOL_INTENTS.has(hit.intent) && hit.score >= CLAUSE_MIN && !found.includes(hit.intent)) found.push(hit.intent);
  }
  if (TOOL_INTENTS.has(guess.intent) && !found.includes(guess.intent)) found.unshift(guess.intent);
  return { found, guess, text: whole.text, changed: whole.changes.length > 0 };
}

export function understandRequest(text: string, context: RequestContext = {}): RequestUnderstanding {
  const value = normal(text);
  // Keep line breaks for the clause reader: normal() intentionally flattens
  // whitespace for whole-message matching, which otherwise hides separate asks.
  const clauseValue = String(text ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR')
    .replace(/[’'`]/g, '').replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ').replace(/ *\n+ */g, '\n').trim().slice(0, 1200);
  const history = (context.history ?? []).filter((item) => typeof item === 'string' && item.trim()).slice(-12);
  const count = words(value).length;
  const signals: string[] = [];

  // 1. Rules on the normalized text (Turkish letters, spoken endings, English words, glued particles).
  let reading = readClauses(value, false, clauseValue);
  if (reading.found.length) signals.push(reading.changed ? 'normalized' : 'rules');
  // 2. Only when that finds no tool request: the same with typo correction toward request words.
  if (!reading.found.length) {
    const corrected = readClauses(value, true, clauseValue);
    if (corrected.found.length) { reading = corrected; signals.push('typo'); }
  }
  const guess = reading.guess;
  const found = reading.found;
  const folded = reading.text;
  // "Yağmur nasıl oluşur" asks how weather works, not for a forecast: no place, no time, no tool.
  const generalKnowledge = !history.length && HOW_IT_WORKS.test(folded) && !TIME.test(folded) && !/tahmin|durumu/.test(folded) && found.length === 1 && found[0] === 'weather';
  if (generalKnowledge) { found.splice(0, 1); signals.push('knowledge'); }
  // In development work "analiz et" means looking at the code, not a web search (see intent-classifier).
  if (guess.intent === 'develop' && found.includes('research') && !WEB_RESEARCH.test(folded)) found.splice(found.indexOf('research'), 1);

  const edit = history.length > 0 && count <= 6 && (EDIT_EARLIER.test(folded) || ORDINAL_PICK.test(folded));
  const references = history.length > 0 && (REFERENCE.test(folded) || REFERENCE_WIDE.test(folded) || LEADING_REFERENCE.test(folded) || edit
    || (count <= 3 && !found.length && !/[!.]$/.test(value)));
  const fromConversation = history.length ? conversationIntent(history) : null;
  if (references) signals.push('context');
  // A follow-up whose own words point only weakly at another tool keeps the earlier work's tool.
  if (references && fromConversation && found.length && !found.includes(fromConversation)) {
    const top = scoreIntents(folded)[0];
    if (!top || top.score < 2.5) found.unshift(fromConversation);
  }
  // Opening a result of the earlier search is browsing, whatever the verb "aç" alone suggests.
  if (references && (fromConversation === 'research' || fromConversation === 'browse') && (OPEN_RESULT.test(folded) || ORDINAL_PICK.test(folded))) {
    const at = found.indexOf('browse'); if (at >= 0) found.splice(at, 1); found.unshift('browse');
    for (const other of ['device', 'research'] as const) { const index = found.indexOf(other); if (index >= 0) found.splice(index, 1); }
  }
  // "bunu rüzgarla karşılaştır" after a research request compares within that research; the
  // compared word alone ("rüzgar") must not turn the follow-up into a different tool.
  if (references && fromConversation && COMPARE.test(folded) && !found.includes(fromConversation)) found.unshift(fromConversation);
  let inherited = false;
  if (!found.length && fromConversation && (references || count <= 8)) { found.push(fromConversation); inherited = true; }
  // 3. Last resort, still free: similarity to known requests. Only for a request-like message of
  // three words or more; a greeting or a short chat line never reaches this.
  let fromSimilarity = false;
  if (!found.length && !inherited && !generalKnowledge && count >= 3 && guess.intent !== 'chat') {
    const similar = similarIntent(folded);
    if (similar && TOOL_INTENTS.has(similar.intent)) { found.push(similar.intent); fromSimilarity = true; signals.push('similarity'); }
  }

  const preference = PREFERENCE.test(folded) && !/\?\s*$/.test(value);
  if (preference) { const at = found.indexOf('memory'); if (at >= 0) found.splice(at, 1); found.unshift('memory'); }

  const fallback: Intent = generalKnowledge ? 'question' : guess.intent;
  const primary: Intent = found[0] ?? fallback;
  const intents: Intent[] = found.length ? found : [fallback];
  const pointerWithoutReferent = !history.length && count <= 3 && BARE_POINTER.test(folded);
  const clarify = !preference && !inherited && (found.length
    ? needsDetail(primary, value, folded) || pointerWithoutReferent
    : !history.length && count <= 3 && guess.intent === 'chat' && guess.confidence < 0.8);

  const tools = context.availableTools;
  const unavailable = tools ? missingToolIntents(intents, tools) : [];

  const toolIntents = intents.filter((intent) => TOOL_INTENTS.has(intent));
  const actions = value.match(ACTION)?.length ?? 0;
  let mode: WorkMode = 'standard';
  if (primary === 'chat' && toolIntents.length === 0 && count <= 8) mode = 'fast';
  else if (toolIntents.length >= 2 || (primary === 'develop' && actions >= 3)) mode = 'multi_step';
  else if (primary === 'research' && RESEARCH_DEPTH.test(folded) && (count >= 4 || /kaynak|rapor/u.test(folded))) mode = 'research';
  else if (primary === 'develop' && (DEEP.test(folded) || value.length > 140 || (references && history.length >= 2))) mode = 'deep';

  const typo = signals.includes('typo');
  const confidence = inherited ? 0.5 : fromSimilarity ? 0.4 : typo ? Math.min(guess.confidence, 0.6) : guess.confidence;
  // A chat or question reading that is not a plain greeting may be an indirect ask the rules missed
  // ("ekranı okuyamıyorum"); it keeps tools and the full budget so the model can still act on it.
  const unsureChat = !found.length && count >= 3 && confidence < 0.8;
  const uncertain = fromSimilarity || unsureChat || (typo && confidence < 0.5);
  return {
    primary, intents, confidence, references, inherited, clarify, preference,
    conflicts: context.decisions?.length ? conflicts(value, context.decisions) : [], unavailable, mode, uncertain, signals
  };
}

/**
 * Most tool rounds a turn of this mode may start. A short chat or a single lookup never needs a long
 * tool loop, so it gets a small budget; deep, research and multi-step work keep the server ceiling.
 * Development, continued work and follow-ups that lean on earlier turns also keep the ceiling, since a
 * short message there can stand for long work. When the budget runs out the server still writes one
 * final answer without tools, so the user never gets a blank reply.
 */
export const MODE_TOOL_ROUNDS: Readonly<Record<WorkMode, number | null>> = { fast: 3, standard: 8, deep: null, research: null, multi_step: null };

export function modeRoundBudget(understood: RequestUnderstanding, ceiling: number): number {
  const cap = MODE_TOOL_ROUNDS[understood.mode];
  if (cap === null || understood.uncertain || understood.intents.includes('develop') || understood.references || understood.inherited) return ceiling;
  return Math.min(ceiling, cap);
}

/**
 * Whether the model needs the tool list for this turn. Only a confident greeting or thank-you that
 * leans on nothing earlier goes without it: the request is far smaller and no tool round can start.
 * Anything else, including every unsure reading, keeps the tools.
 */
export function needsTools(understood: RequestUnderstanding): boolean {
  return !(understood.mode === 'fast' && !understood.uncertain && understood.primary === 'chat' && understood.intents.length === 1
    && understood.confidence >= 0.8 && !understood.references && !understood.inherited && !understood.preference);
}
