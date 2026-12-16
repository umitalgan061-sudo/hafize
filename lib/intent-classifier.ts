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
    w('(?:resim|resmi|görsel|görseli|görüntü|logo|logosu|illüstrasyon|afiş|poster|kapak görseli|duvar kağıdı)', 2),
    w('(?:çiz|çizer|çizebilir|tasarla)', 1.5),
    w('(?:diyagram|akış şeması|şema çiz)', 3)
  ],
  develop: [
    w('(?:github|gitlab|depo(?:ya|da|yu|nun)?|repo(?:ya|da|yu)?|pull request|pr' + E + '|commit|merge|branch|dal(?:ı|a|da)' + E + ')', 3),
    w('(?:kod(?:u|unu|da|a|lar)?|fonksiyon|typescript|javascript|python|derle|hata ayıkla|bug(?:ı|u|lar|ları)?' + E + '|test(?:leri)? çalıştır|birim test|npm|deploy)', 2.5),
    w('(?:localhost|sunucuyu başlat|terminal|komutu çalıştır)', 2.5)
  ],
  memory: [
    w('(?:hatırla' + E + '|hatırlıyor musun|aklında tut|unutma' + E + '|not al|kaydet|hafızan(?:a|da|dan)|hafızaya)', 3),
    w('(?:unut' + E + '|sil bunu hafızandan|hafızandan sil)', 3)
  ],
  schedule: [
    w('(?:hatırlat|hatırlatıcı|hatırlatma)', 3.5),
    w('(?:her (?:gün|sabah|akşam|gece|hafta|ay|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar)|haftada bir|günde bir)', 2.5),
    w('(?:zamanla|planla|takvim(?:e|ime) ekle|randevu)', 2)
  ],
  device: [
    w('(?:alarm|zamanlayıcı|geri sayım|kronometre|el feneri|fener(?:i)?|bluetooth|wi-?fi|parlaklı[kğ]|ses(?:i|ini)? .{0,15}(?:aç|kıs|yükselt|azalt|artır))', 3.5),
    w('(?:ara' + E + '|arar mısın|telefon et|sms|mesaj (?:gönder|at|yolla))', 1.5),
    w('(?:uygulama(?:yı|sını)? aç|whatsapp(?:ı)? aç|kamera(?:yı)? aç|spotify(?:ı)? aç)', 3)
  ],
  browse: [
    w('(?:https?://|www\\.)', 4),
    w('(?:[a-z0-9-]+\\.(?:com|com\\.tr|org|net|gov\\.tr|edu\\.tr|io)' + E + ')', 2.5),
    w('(?:siteye|sitesine|sayfaya|sayfasına|web sitesi|siteyi|sayfayı|sitesini|sayfasını) ?(?:gir|git|aç|bak)?', 2),
    w('(?:tıkla|formu doldur|butona bas|giriş yap)', 1.5),
    w('(?:(?:sayfasını|sitesini|adresini|linki|bağlantıyı) (?:aç|ziyaret et|görüntüle)|(?:sekme|sekmeyi|sekmede|sekmeleri|sekmelerde) (?:aç|göster|değiştir|kapat)|tarayıcıda aç)', 4)
  ],
  email: [
    w('(?:gmail|e-?posta|mail(?:i|e|de|den|im|imi|ler|leri|lerim|lerimi)?' + E + '|gelen kutu|maile|postalar)', 3.5)
  ],
  weather: [
    w('(?:hava durumu|hava nasıl|havalar nasıl|yağmur (?:yağ|var mı|bekleniyor)|kar yağ|(?:bugün|yarın|bu akşam|bu gece) .{0,40}kar var mı|kaç derece|sıcaklık|nem oranı|rüzgar)', 4)
  ],
  research: [
    w('(?:araştır|araştırma|derinlemesine|kaynak(?:larıyla|lı|ları|lar)|rapor hazırla|karşılaştır|literatür|analiz et)', 3),
    w('(?:son (?:gelişmeler|haberler|durum)|güncel|bugünkü|haberler|en yeni)', 2),
    w('(?:fiyatı ne kadar|kaç para|kur(?:u)? ne)', 1.5)
  ]
};

const CHAT = new RegExp(B + '(?:merhaba|selam|selamlar|günaydın|iyi geceler|iyi akşamlar|nasılsın|naber|teşekkür|teşekkürler|sağ ol|sağol|eyvallah|harika|süper|tamam|peki|görüşürüz|hoşça kal|kolay gelsin)' + E, 'u');
const QUESTION = new RegExp(B + '(?:ne|nedir|neden|niçin|nasıl|kaç|kim|kimdir|hangi|nerede|nereye|ne zaman|mı|mi|mu|mü|mısın|misin|musun|müsün)' + E + '|\\?\\s*$', 'u');

function normalize(text: string): string {
  return String(text ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200);
}

export function classifyIntent(text: string): IntentGuess {
  const value = normalize(text);
  if (!value) return { intent: 'chat', confidence: 0 };
  const scores = (Object.keys(RULES) as Array<keyof typeof RULES>).map((intent) => ({
    intent: intent as Intent,
    score: RULES[intent].reduce((sum, [pattern, weight]) => sum + (pattern.test(value) ? weight : 0), 0)
  })).filter((row) => row.score > 0).sort((a, b) => b.score - a.score || INTENTS.indexOf(a.intent) - INTENTS.indexOf(b.intent));
  const top = scores[0], second = scores[1];
  if (top) {
    const confidence = Math.min(0.95, top.score / (top.score + (second?.score ?? 0) + 1));
    return { intent: top.intent, confidence: Math.round(confidence * 100) / 100 };
  }
  const words = value.split(' ').length;
  if (CHAT.test(value) && words <= 6) return { intent: 'chat', confidence: 0.8 };
  if (QUESTION.test(value)) return { intent: 'question', confidence: 0.6 };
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
