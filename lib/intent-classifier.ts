// Turkish intent classifier for one user message. Rule based and deterministic, so it costs no
// model call and no quota. It does not choose tools or change what the model is offered: the
// agent loop still decides. Its guess is recorded next to the tools the turn actually used, so
// /api/observability/summary shows how often the guess and the real work agree. The labelled
// examples in intent-classifier.test.ts are the offline measurement.

export const INTENTS = ['image', 'develop', 'memory', 'schedule', 'device', 'browse', 'email', 'weather', 'research', 'question', 'chat'] as const;
export type Intent = typeof INTENTS[number];
export type IntentGuess = { readonly intent: Intent; readonly confidence: number };
export type IntentAgreement = 'agree' | 'other_tools' | 'no_tools' | 'not_applicable';

type Rule = readonly [RegExp, number];
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const w = (body: string, weight: number): Rule => [new RegExp(B + '(?:' + body + ')', 'u'), weight];

const RULES: Readonly<Record<Exclude<Intent, 'question' | 'chat'>, readonly Rule[]>> = {
  image: [
    // Concept: a card, invitation or cover to prepare is a picture to make.
    w('(?:kart|davetiye|afiş|kapak|banner|poster)\\p{L}* .{0,20}(?:hazırla|yap|çiz|tasarla|oluştur)', 3),
    w('resim (?:patlat|yap|oluştur)', 1.5),
    w('(?:resim|resmi|görsel|görseli|görüntü|logo|logosu|illüstrasyon|afiş|poster|kapak görseli|duvar kağıdı)', 2),
    w('(?:çiz|çizer|çizebilir|tasarla)', 1.5),
    w('(?:diyagram|akış şeması|şema çiz)', 3)
  ],
  develop: [
    w('(?:github|gitlab|depo(?:ya|da|yu|nun)?|repo(?:ya|da|yu)?|pull request|pr(?:ı|i|u|ü|a|e|da|de|dan|den|lar|ler|ları|leri)?' + E + '|commit|merge|branch|dal(?:ı|a|da)' + E + '|push' + E + ')', 3),
    w('(?:kod(?:u|unu|da|a|lar)?|fonksiyon|typescript|javascript|python|derle|hata ayıkla|bug(?:ı|u|lar|ları)?' + E + '|test(?:leri)? çalıştır|birim test|npm|deploy)', 2.5),
    w('(?:localhost|sunucuyu başlat|terminal|komutu çalıştır)', 2.5),
    // Technical vocabulary: a request that names the stack is development work, even when it says "analiz et".
    w('(?:regex|docker|kotlin|react|cors|api' + E + '|vitest|jest|typescript|node\\.?js|sqlite|postgre(?:sql)?|migration|oauth|websocket|redis|rate limiter|heap|bileşen(?:i)?|endpoint|keepalive|bellek sızıntısı|index' + E + '|ci' + E + '|foreground service|token bucket|sorgu(?:su)?' + E + '|render(?:da|daki|a|ın|in)?' + E + '|açılış süresi|soğuk başlangıç|cold start|modül\\p{L}*|refactor\\p{L}*|kod taban\\p{L}*)', 3.5)
  ],
  memory: [
    // Concept: keeping something in mind or somewhere ("aklında dursun", "bi kenara yaz", "bir yerde tut").
    w('(?:akl|kafan)\\p{L}* (?:tut|dur|kal|ol)\\p{L}*', 3),
    w('(?:bir|bi) (?:yer|kenar)\\p{L}* (?:\\p{L}+ ){0,2}(?:yaz|geçir|kaydet|tut|not)\\p{L}*', 3),
    w('not\\p{L}* (?:ekle|yaz|al)\\p{L}*', 3),
    w('(?:hafıza|memory)\\p{L}*', 2.5),
    w('(?:hatırla' + E + '|hatırlıyor musun|aklında tut|unutma' + E + '|not al|kaydet|hafızan(?:a|da|dan)|hafızaya)', 3),
    w('(?:unut' + E + '|sil bunu hafızandan|hafızandan sil)', 3),
    w('(?:bir yere yaz|not et|aklımda kalmaz|aklında olsun|aklımda olsun)', 3)
  ],
  schedule: [
    // Concept: a nudge before or at a time ("yarım saat önce uyar", "aklıma getir", "unutursam söyle").
    w('(?:beni )?uyar(?:ır|sın|ırsın|ır mısın|abilir)?' + E, 2.5),
    w('(?:aklıma getir|aklıma gelsin|unutursam|unutabilirim|hatırlatıcı)', 3),
    w('(?:hatırlat|hatırlatıcı|hatırlatma)', 3.5),
    w('(?:her (?:gün|sabah|akşam|gece|hafta|ay|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar)|haftada bir|günde bir)', 2.5),
    w('(?:zamanla|planla|takvim(?:e|ime) ekle|randevu)', 2),
    // Indirect asks for a nudge at a time: "bir dürt beni", "unutmayayım", "kaçırmamam lazım".
    w('(?:dürt|unutmayayım|unutmamalıyım|kaçırmamam|kaçırmayayım|önce haber ver|haber ver)', 3)
  ],
  device: [
    // Concept: waking up ("6'da kalkmam lazım", "uyuyakalırsam", "beni 7 gibi kaldır") and screen comfort.
    w('(?:beni .{0,12}kaldır|kaldır.{0,4} beni|uyuyakal\\p{L}*|kalkmam (?:lazım|gerek)|erken kalk\\p{L}*)', 3.5),
    w('ekran\\p{L}* .{0,24}(?:göz|yak|parlak|kıs|karart|aydınlat|yorul)\\p{L}*', 3.5),
    w('(?:uyandır|kaldır beni|ekran(?:ı)? (?:çok )?parlak|telefon (?:et|aç)|alarm|zamanlayıcı|geri sayım|kronometre|el feneri|fener(?:i)?|bluetooth|wi-?fi|parlaklı[kğ]|ses(?:i|ini)? .{0,15}(?:aç|kıs|yükselt|azalt|artır))', 3.5),
    w('(?:ara' + E + '|arar mısın|telefon et|sms|mesaj (?:gönder|at|yolla))', 1.5),
    w('(?:uygulama(?:yı|sını)? aç|whatsapp(?:ı)? aç|kamera(?:yı)? aç|spotify(?:ı)? aç)', 3)
  ],
  browse: [
    w('(?:https?://|www\\.)', 4),
    w('(?:[a-z0-9-]+\\.(?:com\\.tr|com|org|net|gov\\.tr|edu\\.tr|io)(?:\\p{L}{1,4})?' + E + ')', 2.5),
    w('(?:siteye|sitesine|sayfaya|sayfasına|web sitesi|siteyi|sayfayı|sitesini|sayfasını) ?(?:gir|git|aç|bak)?', 2),
    w('(?:tıkla|formu doldur|butona bas|giriş yap)', 1.5),
    w('(?:(?:sayfasını|sitesini|adresini|linki|bağlantıyı) (?:aç|ziyaret et|görüntüle)|(?:sekme|sekmeyi|sekmede|sekmeleri|sekmelerde) (?:aç|göster|değiştir|kapat)|tarayıcıda aç)', 4)
  ],
  email: [
    w('(?:gmail|e-?posta\\p{L}*|mail\\p{L}*|gelen kutu|postalar)', 3.5)
  ],
  weather: [
    // Concept: how the weather will feel or allow ("üşür müyüm", "ayaz", "denize girilir mi", "piknik iptal mi").
    w('(?:üşü|terle|ayaz|zemheri|buzlan)\\p{L}*', 3.5),
    w('yağmur\\p{L}*', 3),
    w('denize gir\\p{L}*', 3),
    w('(?:piknik|kamp|yürüyüş|gezi|mangal|bisiklet|koşu)\\p{L}* .{0,40}(?:iptal|ertele|olur mu|uygun mu|yapılır mı)', 3),
    w('(?:hava durumu|hava nasıl|havalar nasıl|yağmur (?:yağ|var mı|bekleniyor)|kar yağ|(?:bugün|yarın|bu akşam|bu gece) .{0,40}kar var mı|kaç derece|sıcaklık|nem oranı|rüzgar|yağış|şemsiye|buz tut|don olur|kar yağar)', 4),
    w('(?:mont|ceket|kaban|şemsiye|kazak)(?:ımı|ı|ını)? .{0,12}(?:al|giy)', 3)
  ],
  research: [
    // Concept: prices, markets and which of two is better.
    w('(?:dolar|euro|avro|sterlin|altın|bitcoin|kripto|borsa|bist)\\p{L}*', 2.5),
    w('(?:fiyat|ücret)\\p{L}*|ne kadar tutuyor|ne tutar|kaç para', 2.5),
    w('hangi(?:si)? .{0,24}daha (?:iyi|uygun|ucuz|mantıklı|hızlı)', 3),
    // Searching the web is research, not a phone call ("internette ara").
    w('(?:internet|web|google|net)\\p{L}* (?:\\p{L}+ )?ara\\p{L}*', 3.5),
    w('(?:araştır|araştırma|derinlemesine|kaynak(?:larıyla|lı|ları|lar)|rapor hazırla|karşılaştır|literatür|analiz et)', 3),
    w('(?:son (?:gelişmeler|haberler|durum)|güncel|bugünkü|haberler|en yeni)', 2),
    w('(?:fiyatı ne kadar|kaç para|kur(?:u)? ne|ne alemde|kaç (?:lira|tl|dolar|euro)|(?:dolar|euro|altın|borsa)' + E + ')', 2.5)
  ]
};

const CHAT = new RegExp(B + '(?:merhaba|selam|selamlar|günaydın|iyi geceler|iyi akşamlar|nasılsın|naber|teşekkür|teşekkürler|sağ ol|sağol|eyvallah|harika|süper|tamam|peki|görüşürüz|hoşça kal|kolay gelsin)' + E, 'u');
const QUESTION = new RegExp(B + '(?:fikir lazım|öner(?:ir misin|i)|tavsiye|ne|nedir|neden|niçin|nasıl|kaç|kim|kimdir|hangi|nerede|nereye|ne zaman|mı|mi|mu|mü|mısın|misin|musun|müsün)' + E + '|\\?\\s*$', 'u');

const FOLD: Readonly<Record<string, string>> = { 'ı': 'i', 'ş': 's', 'ğ': 'g', 'ç': 'c', 'ö': 'o', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
/** Turkish letters without their marks, so "hatirlat" and "hatırlat" match the same rule. */
export function foldTurkish(text: string): string {
  return text.replace(/[ışğçöüâîû]/g, (letter) => FOLD[letter] ?? letter);
}
// Each rule is also kept folded, for messages typed without Turkish letters.
const FOLDED_RULES = Object.fromEntries(Object.entries(RULES).map(([intent, rules]) => [intent, rules.map(([pattern, weight]) => [new RegExp(foldTurkish(pattern.source), pattern.flags), weight] as Rule)])) as unknown as typeof RULES;
const CHAT_FOLDED = new RegExp(foldTurkish(CHAT.source), CHAT.flags);
const QUESTION_FOLDED = new RegExp(foldTurkish(QUESTION.source), QUESTION.flags);
// Common chat shorthand, expanded before matching.
const SHORTHAND: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![\p{L}\p{N}])slm(?![\p{L}\p{N}])/gu, 'selam'], [/(?<![\p{L}\p{N}])nbr(?![\p{L}\p{N}])/gu, 'naber'],
  [/(?<![\p{L}\p{N}])(?:tşk|tsk|tsk ederim|tşk ederim)(?![\p{L}\p{N}])/gu, 'teşekkür'], [/(?<![\p{L}\p{N}])bi(?![\p{L}\p{N}])/gu, 'bir'],
  [/(?<![\p{L}\p{N}])(?:misn|msn)(?![\p{L}\p{N}])/gu, 'misin'], [/(?<![\p{L}\p{N}])olcak(?![\p{L}\p{N}])/gu, 'olacak']
];

/** Every intent with its rule score, highest first. Deterministic and free. */
export function scoreIntents(text: string): ReadonlyArray<{ readonly intent: Intent; readonly score: number }> {
  const value = normalize(text);
  if (!value) return [];
  const folded = foldTurkish(value);
  return (Object.keys(RULES) as Array<keyof typeof RULES>).map((intent) => ({
    intent: intent as Intent,
    score: RULES[intent].reduce((sum, [pattern, weight], index) => sum + (pattern.test(value) || FOLDED_RULES[intent][index][0].test(folded) ? weight : 0), 0)
  })).filter((row) => row.score > 0).sort((a, b) => b.score - a.score || INTENTS.indexOf(a.intent) - INTENTS.indexOf(b.intent));
}

function normalize(text: string): string {
  let value = String(text ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  for (const [pattern, replacement] of SHORTHAND) value = value.replace(pattern, replacement);
  return value;
}

export function classifyIntent(text: string): IntentGuess {
  const value = normalize(text);
  if (!value) return { intent: 'chat', confidence: 0 };
  const folded = foldTurkish(value);
  const scores = scoreIntents(value);
  const top = scores[0], second = scores[1];
  if (top) {
    const confidence = Math.min(0.95, top.score / (top.score + (second?.score ?? 0) + 1));
    return { intent: top.intent, confidence: Math.round(confidence * 100) / 100 };
  }
  const words = value.split(' ').length;
  if ((CHAT.test(value) || CHAT_FOLDED.test(folded)) && words <= 6) return { intent: 'chat', confidence: 0.8 };
  if (QUESTION.test(value) || QUESTION_FOLDED.test(folded)) return { intent: 'question', confidence: 0.6 };
  return { intent: 'chat', confidence: words <= 4 ? 0.5 : 0.3 };
}

const FAMILIES: Readonly<Partial<Record<Intent, RegExp>>> = {
  image: /^(?:image_generate|diagram_render|vision_analyze)$/,
  develop: /^(?:github_[a-z_]+|git_run|code_run|test_run|test_read_result|shell_run|localhost_[a-z]+|workspace_[a-z]+|fs_read|project_health)$/,
  memory: /^memory_[a-z]+$/,
  browse: /^web_page_[a-z]+$/,
  email: /^gmail_[a-z]+$/,
  weather: /^weather_forecast$/,
  research: /^(?:research_run|web_search|web_page_read|web_page_render)$/
};

/** Compares the guess with the tools the turn used. Intents served outside the tool loop are not judged. */
export function intentAgreement(intent: Intent, toolsUsed: readonly string[]): IntentAgreement {
  const used = toolsUsed.filter((name) => typeof name === 'string' && name);
  if (intent === 'chat') return used.length ? 'other_tools' : 'agree';
  const family = FAMILIES[intent];
  if (!family) return 'not_applicable';
  if (!used.length) return 'no_tools';
  return used.some((name) => family.test(name)) ? 'agree' : 'other_tools';
}
