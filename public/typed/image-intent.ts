/** Conservative standalone text-to-image routing shared by the server and UI. */
export function extractImagePrompt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFC').trim();
  if (!text || text.length > 1500 || /[\r\n]|https?:\/\/|\/api\/|`|[«»“”]/u.test(text)) return null;
  const normalized = text.toLocaleLowerCase('tr-TR');
  // Do not reinterpret development, troubleshooting, existing-image edits or quoted commands.
  if (/(?:^|\s)(?:github|merge|deploy|entegrasyon|kaynak kod|animasyonunu|animasyonu|görsel üretme|görsel oluşturma|nasıl|neden|önceki|ekli|bunu|şunu|aynısını|bu görseli|bu fotoğrafı|bu resmi)(?=\s|[?!.,:]|$)/u.test(normalized)) return null;
  const tr = /^(?:lütfen\s+)?(?:bana\s+|benim için\s+)?(?:bir\s+)?(.+?)\s+(?:bir\s+)?(?:görsel(?:i|ini)?|resim(?:i)?|fotoğraf(?:ı|ını)?|illüstrasyon(?:u)?)(?:\s+(?:bana|benim için))?\s+(?:üret|oluştur|çiz|yap|tasarla)(?:ir misin|abilir misin|ebilir misin|er misin|ar mısın|abilir misin|abilir misin| lütfen)?[.!?]*$/iu;
  const prefix = /^(?:lütfen\s+)?(?:görsel|resim|fotoğraf|illüstrasyon)\s+(?:üret|oluştur|çiz)\s*[:—-]\s*(.+)$/iu;
  const en = /^(?:please\s+)?(?:generate|create|draw)\s+(?:an?\s+)?(?:image|picture|photo|illustration)\s+of\s+(.+)$/i;
  const match = text.match(prefix) || text.match(tr) || text.match(en);
  const prompt = match?.[1]?.trim().replace(/[.!?]+$/u, '').trim() || '';
  if (/^(?:(?:bana|benim için|bir|lütfen)\s*)+$/iu.test(prompt)) return null;
  if (prompt.length < 3 || /(?:^|\s)(?:üretme|oluşturma|çizme|yapma)(?:\s|$)/u.test(prompt.toLocaleLowerCase('tr-TR'))) return null;
  return prompt;
}
export function explicitImageIntent(text: unknown): boolean { return extractImagePrompt(text) !== null; }
