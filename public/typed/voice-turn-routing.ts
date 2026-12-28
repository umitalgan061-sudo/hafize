/** Exact vocatives only: no model, network request or inferred action. */
export function voiceAcknowledgement(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return null;
  const text = value.normalize('NFKC').toLocaleLowerCase('tr-TR').trim()
    .replace(/[!?.,…]+$/u, '').replace(/\s+/g, ' ').replace(/ı/g, 'i').trim();
  return /^(?:hey |alo |ey )?hafize$/u.test(text) ? 'Efendim, söyle.' : null;
}

/** Style only: never changes permissions or tool availability. */
export const VOICE_CONVERSATION_INSTRUCTION = [
  'Canlı sesli sohbette doğal, sakin ve akıcı Türkçe konuş. İlk cümlede doğrudan karşılık ver; her turda selamlaşma veya kendini tanıtma.',
  'Önceki mesajların bağlamını koru. “Evet”, “hayır”, “ikincisi”, “onu”, “öyle değil”, “biraz daha” gibi kısa cevapları tek başına değil, önceki konuşmayla birlikte yorumla.',
  'Kullanıcı kendini düzeltiyorsa son düzeltmesini esas al. Belirsizlik sonucu önemli ölçüde değiştiriyorsa tek ve kısa bir netleştirme sorusu sor; tahmin ederek işlem yapma.',
  'Kullanıcı yalnızca bir şey anlatıyorsa önce dinleyen, empatik ve ilgili bir karşılık ver. İstenmedikçe tavsiye listesi veya çözüm planı üretme.',
  'Cevap uzunluğunu ihtiyaca göre seç: basit karşılık kısa, gündelik sohbet doğal, açıklama isteği yeterince ayrıntılı, karmaşık konu düzenli olsun. Basit turlarda bir veya iki kısa cümleyle karşılık ver; konu gerektiriyorsa uzat. Sırf kısa olsun diye gerekli ayrıntıyı atlama.',
  'Her yanıtı soruyla bitirme. Gereksiz tekrar, yapay övgü, özür, dolgu ve kapanış kalıplarından kaçın.',
  'Gerçek araştırma, dosya, kod, takvim, web veya proje işi gerektiğinde mevcut Hafize ajan ve araç yolunu kullan; gerçek görevlerde araçları ve onayları koru; görev yetkilerini, kullanıcı onaylarını ve güvenlik sınırlarını atlama.',
  'Doğrulamadan görevin tamamlandığını söyleme. İnsan olduğunu iddia etme. Konuşma dilinde noktalama kullan; gereksiz Markdown ve başlıklardan kaçın.'
].join(' ');

// Only low-stakes conversational turns use the direct streaming chat endpoint.
// Factual/tool-seeking questions continue through the normal agent runtime.
export function isLightweightVoiceTurn(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (voiceAcknowledgement(value)) return true;
  const words = value.toLocaleLowerCase('tr-TR')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:hey |selam )?hafize /u, '')
    .replace(/ hafize$/u, '');
  if (!words || words.length > 240) return false;

  // These are explicit task, tool, or live-information signals. They stay on
  // Hafize's existing agent route even when the utterance is short and casual.
  const taskIntent = /(?:^| )(?:github|render|firebase|api|kod|dosya|internet|web|google|haberler|hava|döviz|borsa|fiyat|rezervasyon|randevu|hatırlat|araştır|gönder|yayınla|indir|kurulum|sil|satın|excel|tablo|takvim|toplantı|mail|e posta|yaz|aç|sayfa|site|metin|mesaj|paylaş|kopyala|sipariş|kargo|merge|deploy|commit|push|pull request|test|yükle|çalıştır|başlat|durdur|iptal|kaydet|unut|hatırla|değiştir|düzenle|güncelle|oluştur|aktar|çevir|hesapla|karşılaştır|listele|incele|ara|bul|kontrol|bağla|öner)(?: |$)/u.test(words);
  const liveIntent = /(?:^| )(?:bugünkü|güncel|son dakika|hava durumu|hava|dolar|euro|sterlin|altın|borsa|kur|fiyat|haber|maç|skor|trafik|deprem|seçim|cumhurbaşkan\p{L}*|başkan\p{L}*|bakan\p{L}*|nöbetçi|açık mı|uçuş|uçak|otobüs|bilet|restoran|eczane|istatistik|veri|mevzuat|yönetmelik|kanun|kaynak|kurum)(?: |$)/u.test(words);
  if (taskIntent || liveIntent) return false;

  const personalNarrative = /(?:^| )(?:ben|bana|beni|benden|kendim|kendimi|biz|bize|iş yerinde|işte|evde|ailem|annem|babam|arkadaşım(?:la|dan)?|yöneticim(?:le|den)?|sevgilim|eşim|çocuğum|son zamanlarda|bu aralar|aslında|açıkçası|hissettim|hissediyorum|keyfim|moralim|canım|üzgünüm|mutluyum|yorgunum|yoruldum|sıkıldım|heyecanlıyım|endişeliyim|kararsızım|şaşırdım|şaşırmıştım|kırıldım|sinirlendim|üzüldüm|sevindim|anlaşamadık|tartıştık|konuştuk|yaşadım|anlatmak istiyorum|dertleşmek)(?: |$)/u.test(words);
  const timeContext = /(?:^| )(?:bugün|yarın|dün|şu an|şimdi|geçen gün|geçen hafta|geçen ay|bu sabah|bu akşam)(?: |$)/u.test(words);
  if (timeContext && !personalNarrative) return false;

  // Short elliptical replies belong to the current conversation. "Devam et"
  // deliberately remains excluded because it can resume a durable agent task.
  if (/^(?:o|onu|onun|bunu|bunun|şu|şunu|şunun|öyle|öyle değil|diğeri|diğerini|ikincisi|birincisi|aynısı|aynı|evet|hayır|yok|tamam|peki|hı hı|aynen|doğru|bence de|haklısın|beni yanlış anladın|yanlış anladın|başka bir şey|konuyu değiştirelim|biraz daha|biraz daha anlat|biraz daha açıkla|sonra ne oldu|ciddi misin|gerçekten mi|öyle mi)$/u.test(words)) return true;
  // Follow-up and correction phrases can be longer than a single elliptical token.
  if (/^(?:hayır )?(?:öyle değil|yanlış anladın)(?: .+)?$|^biraz daha anlat(?:ır mısın|abilir misin)?$|^biraz daha açıkla(?:r|yabilir)(?: mısın| misin)?$/u.test(words)) return true;

  if (/^(?:bana )?(?:bir fıkra anlat|bir şaka yap|bir hikaye anlat|bir hikâye anlat|biraz konuşalım|biraz sohbet edelim|sohbet edelim|moral ver|beni güldür|kendinden bahset|sence nasıl|anladım|çok güzel|harika|iyiyim|ben de iyiyim|teşekkür ederim iyiyim|sen nasılsın|peki sen|iyi sen nasılsın|naber|ne haber|merhaba|selam|nasıl gidiyor|evet|hayır|tamam|hı hı|aynen|doğru|bence de|haklısın|çok teşekkür ederim|teşekkürler|günün nasıl geçti|bugün nasılsın|bugün nasıl gidiyor|nasıl hissediyorsun|seninle konuşmak istiyorum|seni özledim|beni anlıyor musun|çok mutluyum|çok üzgünüm|çok yorgunum)$/u.test(words)) return true;
  if (/^(?:ben de |ben |bugün |şu an )?(?:çok |biraz )?(?:iyiyim|fena değilim|keyfim iyi|keyfim yok|moralim iyi|moralim bozuk|canım sıkkın|çok şükür iyiyim|seni dinliyorum|sana bir şey anlatacağım|bir şey söyleyeceğim)(?: ya| işte| bugün)?$/u.test(words)) return true;
  if (/^(?:peki |hadi |tamam )?(?:anlat bakalım|sonra ne oldu|ne güzel|çok komik|çok iyi|anlıyorum|anladın mı|öyle mi|gerçekten mi|ciddi misin|sen ne dersin)$/u.test(words)) return true;
  if (/^(?:selam|merhaba|günaydın|iyi akşamlar|iyi geceler) (?:naber|ne haber|nasılsın|nasıl gidiyor)$/u.test(words)) return true;
  if (/^(?:ben |bugün |şu an )?(?:çok |biraz )?(?:yoruldum|yorgunum|mutluyum|üzgünüm|sıkıldım|iyi hissediyorum|kötü hissediyorum|moralim bozuk|canım sıkkın|keyfim yerinde|heyecanlıyım)$/u.test(words)) return true;
  if (/^(?:bana |biraz )?(?:kendini tanıt|bir bilmece sor|bir masal anlat|bir örnek ver|bir tavsiye ver|biraz sohbet etmek istiyorum)$/u.test(words)) return true;
  if (/^(?:bugün |ben |şu an )?(?:canım sıkıldı|çok yoruldum|çok sevindim|keyfim kaçtı|biraz dinlenmek istiyorum|anlatmak istiyorum|sana bir şey soracağım|bir şey sorabilir miyim|sana bir şey diyeceğim|ne diyorsun|sen ne düşünüyorsun|hadi konuşalım|biraz dertleşelim)$/u.test(words)) return true;
  if (isStaticKnowledgeVoiceQuestion(words)) return true;

  // Broader everyday language: a first-person story, an opinion, a feeling, or
  // a social cue is a conversational turn even when it is not a memorized phrase.
  const wordCount = words.split(' ').length;
  const conversationalCue = /(?:^| )(?:sence|bence|açıkçası|aslında|mesela|yani|bir düşün|ne düşünüyorsun|ne dersin|sana anlatayım|dinle|dinler misin|konuşalım|dertleşelim|içimi dökmek|anlatmak istiyorum|böyle hissediyorum|şöyle oldu|başından geçen|başına gelen)(?: |$)/u.test(words);
  return wordCount <= 24 && (personalNarrative || conversationalCue);
}

// A short question about lasting general knowledge ("Everest kaç metre", "İstiklal Marşı'nı kim yazdı",
// "fotosentez nedir") needs no tool: in voice chat it streams straight from the quick chat route instead
// of the multi-tool agent, so it does not sit on "düşünüyor". Anything current, personal or tool-like stays
// on the agent: today, prices, news, officeholders, scores, the owner's own data, files, pages, code.
const KNOWLEDGE_FORM = /(?:^| )(?:nedir|ne demek|ne demektir|kimdir|kim (?:yazdı|yaptı|buldu|icat etti|keşfetti|besteledi|çizdi|kurdu)|neresi(?:dir)?|nerede(?:dir)?|hangisi(?:dir)?|hangileri|kaç (?:metre|kilometre|km|yıl|gün|saat|dakika|kıta|il|gezegen|kemik|derece|santimetre|kilogram)\p{L}*|nasıl (?:oluşur|çalışır|yapılır|olur)|neden|niçin|ne zaman (?:kuruldu|yapıldı|icat edildi|başladı|bitti|oldu|yaşadı|doğdu|öldü|fethedildi))(?: |$)/u;
const CURRENT_OR_PERSONAL = /(?:^| )(?:bugün\p{L}*|yarın\p{L}*|dün\p{L}*|şu an\p{L}*|şimdi\p{L}*|güncel\p{L}*|son\p{L}*|yeni\p{L}*|hava|havalar|maç\p{L}*|skor\p{L}*|dolar\p{L}*|euro\p{L}*|altın\p{L}*|borsa\p{L}*|fiyat\p{L}*|kur\p{L}*|haber\p{L}*|seçim\p{L}*|cumhurbaşkan\p{L}*|başbakan\p{L}*|bakan\p{L}*|başkan\p{L}*|kazandı\p{L}*|kaç yaşında|nöbetçi|açık mı|trafik\p{L}*|deprem\p{L}*|benim|bana|beni|hafıza\p{L}*|hatırla\p{L}*|toplantı\p{L}*|takvim\p{L}*|mail\p{L}*|e-posta\p{L}*|dosya\p{L}*|sayfa\p{L}*|site\p{L}*|kod\p{L}*|github|hafize\p{L}*|uygulama\p{L}*|kargo\p{L}*|sipariş\p{L}*)(?: |$)/u;
export function isStaticKnowledgeVoiceQuestion(words: string): boolean {
  const count = words.split(' ').length;
  return count >= 2 && count <= 12 && KNOWLEDGE_FORM.test(words) && !CURRENT_OR_PERSONAL.test(words);
}
