/** Exact vocatives only: no model, network request or inferred action. */
export function voiceAcknowledgement(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return null;
  const text = value.normalize('NFKC').toLocaleLowerCase('tr-TR').trim()
    .replace(/[!?.,…]+$/u, '').replace(/\s+/g, ' ').replace(/ı/g, 'i').trim();
  return /^(?:hey |alo |ey )?hafize$/u.test(text) ? 'Efendim, söyle.' : null;
}

/** Style only: never changes permissions or tool availability. */
export const VOICE_CONVERSATION_INSTRUCTION = 'Canlı sesli sohbet: karşılıklı doğal Türkçe konuş. İlk cümlede doğrudan karşılık ver. Basit seslenmeye kısa karşılık ver; tanıtım veya yetenek listesi yapma. Olağan sohbette bir veya iki kısa cümle, yaklaşık 25 kelime yeterli. Her cevapta soru sorma, tekrar selamlaşma, yapay övgü ve dolgu kullanma. Kullanıcı ayrıntı isterse veya önemli bir konu gerektirirse yeterli açıklamayı yap. Gerçek görevlerde araçları ve onayları koru; sonucu doğrulamadan tamamlandı deme. İnsan olduğunu iddia etme. Konuşma dilinde noktalama kullan, gereksiz Markdown ve başlıklardan kaçın.';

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
  if (!words || words.length > 240 || /\b(?:github|render|firebase|api|kod|dosya|internet|web|google|haberler|hava|döviz|borsa|fiyat|rezervasyon|randevu|hatırlat|araştır|gönder|yayınla|indir|kurulum|sil|satın|bugünkü|güncel|son dakika)\b/u.test(words)) return false;
  if (/^(?:bana )?(?:bir fıkra anlat|bir şaka yap|bir hikaye anlat|bir hikâye anlat|biraz konuşalım|sohbet edelim|moral ver|beni güldür|kendinden bahset|sence nasıl|anladım|çok güzel|harika|iyiyim|ben de iyiyim|teşekkür ederim iyiyim|sen nasılsın|peki sen|iyi sen nasılsın|evet|hayır|tamam|hı hı|aynen|doğru|bence de|haklısın|çok teşekkür ederim|günün nasıl geçti|bugün nasılsın|bugün nasıl gidiyor|nasıl hissediyorsun|seninle konuşmak istiyorum|seni özledim|beni anlıyor musun|çok mutluyum|çok üzgünüm|çok yorgunum)$/u.test(words)) return true;
  if (/^(?:ben de |ben |bugün |şu an )?(?:çok |biraz )?(?:iyiyim|fena değilim|keyfim iyi|keyfim yok|moralim iyi|moralim bozuk|canım sıkkın|çok şükür iyiyim|seni dinliyorum|sana bir şey anlatacağım|bir şey söyleyeceğim)(?: ya| işte| bugün)?$/u.test(words)) return true;
  if (/^(?:peki |hadi |tamam )?(?:anlat bakalım|sonra ne oldu|ne güzel|çok komik|çok iyi|anlıyorum|anladın mı|öyle mi|gerçekten mi|ciddi misin|sen ne dersin)$/u.test(words)) return true;
  if (/^(?:selam|merhaba|günaydın|iyi akşamlar|iyi geceler) (?:naber|ne haber|nasılsın|nasıl gidiyor)$/u.test(words)) return true;
  if (/^(?:ben |bugün |şu sıralar |kendimi )?(?:çok |biraz )?(?:yoruldum|yorgunum|mutluyum|üzgünüm|sıkıldım|iyi hissediyorum|kötü hissediyorum|moralim bozuk|canım sıkkın|keyfim yerinde|heyecanlıyım)$/u.test(words))return true;
  if (/^(?:bana |biraz )?(?:kendini tanıt|bir bilmece sor|bir masal anlat|bir örnek ver|bir tavsiye ver|biraz sohbet etmek istiyorum)$/u.test(words))return true;
  if (/^(?:bugün |ben |şu an )?(?:canım sıkıldı|çok yoruldum|çok sevindim|keyfim kaçtı|biraz dinlenmek istiyorum|anlatmak istiyorum|sana bir şey soracağım|bir şey sorabilir miyim|sana bir şey diyeceğim|ne diyorsun|sen ne düşünüyorsun|hadi konuşalım|biraz dertleşelim)$/u.test(words)) return true;
  if (isStaticKnowledgeVoiceQuestion(words)) return true;
  return /^(?:selam|merhaba|hey|günaydın|iyi sabahlar|iyi akşamlar|iyi geceler|naber|ne haber|nasılsın|nasılsınız|nasıl gidiyor|nasıl gidiyor her şey|beni duyuyor musun|sesim geliyor mu|orada mısın|ne yapıyorsun|ne yapıyorsun şu an|teşekkür ederim|teşekkürler|sağ ol|çok sağ ol|görüşürüz|hoşça kal|biraz sohbet edelim)$/u.test(words);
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
