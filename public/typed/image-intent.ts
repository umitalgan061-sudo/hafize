/** Explicit standalone text-to-image commands, not analysis or code requests. */
export function explicitImageIntent(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const s = text.trim().toLocaleLowerCase('tr-TR').normalize('NFC');
  if (!s || s.length > 1500 || /[\n\r]|https?:\/\/|\/api\/|`|[?]|(?:animasyon|kod|github|uygulama|entegrasyon|fonksiyon|hata|nasıl|neden|üretme|oluşturma|yapma|çizme)\b/u.test(s)) return false;
  return /(?:^|\s)(?:görsel(?:i|ini)?|resim(?:i)?|fotoğraf(?:ı|ını)?|illüstrasyon(?:u)?|image)(?:\s+(?:bana|benim için))?\s+(?:üret|oluştur|çiz|yap|tasarla|generate|create)(?:ir misin|abilir misin| lütfen)?[.!]?$/.test(s)
    || /^(?:lütfen\s+)?(?:görsel|resim|fotoğraf)\s+(?:üret|oluştur|çiz)\s*[:—-]\s*\S/.test(s)
    || /^(?:please\s+)?(?:generate|create)\s+(?:an?\s+)?(?:image|picture|photo)\s+of\s+\S/.test(s);
}
