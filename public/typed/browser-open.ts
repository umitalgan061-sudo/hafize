/** Only standalone, explicit user instructions may trigger navigation. */
export function explicitBrowserOpen(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return null;
  const matches = [...value.matchAll(/https?:\/\/[^\s<>"\x60]+/giu)];
  if (matches.length !== 1) return null;
  const raw = matches[0][0];
  const command = value.replace(raw, ' ').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/[?!.,;:'’]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/^(?:lutfen )?(?:sadece |yalnizca )?(?:(?:bu (?:linki|baglantiyi|adresi|siteyi|sayfayi) )?(?:tarayicida|tarayicinda|tarayicini|kendi tarayicinda|tarayicimda|yeni sekmede|ayri sekmede|harici tarayicida|hafize icinde|hafize nin icinde|hafize nin icerisinde|kendi icinde|kendi icerisinde|browserda) (?:ac|acar misin|acabilir misin|ac lutfen)|(?:bu (?:linki|baglantiyi|adresi|siteyi|sayfayi) )?(?:ac|acar misin|acabilir misin) (?:tarayicida|tarayicinda|yeni sekmede|ayri sekmede|hafize icinde|kendi icinde)|(?:tarayicida|tarayicinda|kendi tarayicinda|tarayicimda|hafize icinde|hafize nin icinde|hafize nin icerisinde|kendi icinde|kendi icerisinde|browserda|yeni sekmede|ayri sekmede|harici tarayicida) (?:bu )?(?:linki|baglantiyi|adresi|siteyi|sayfayi|url yi) (?:ac|acar misin|acabilir misin|ac lutfen)|open (?:this (?:link|url|page) )?(?:in (?:the |a |your )?browser|in (?:a )?new tab))$/.test(command)) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}
type VisibleTab = { opener: unknown; location: { replace(url: string): void }; close(): void };
export type BrowserOpenResult = 'requested' | 'blocked' | 'failed';
/** Must execute within the send gesture. Detach opener before navigation. */
export function openVisibleBrowser(url: string, open: () => VisibleTab | null = () => window.open('about:blank', '_blank')): BrowserOpenResult {
  let tab: VisibleTab | null = null;
  try {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol) || !target.hostname || target.username || target.password) return 'failed';
    tab = open();
    if (!tab) return 'blocked';
    tab.opener = null;
    tab.location.replace(target.href);
    return 'requested';
  } catch {
    try { tab?.close(); } catch { /* already closed */ }
    return 'failed';
  }
}
export function browserOpenAnswer(url: string, result: BrowserOpenResult): string {
  const link = url.replace(/[()[\]]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const target = '[Bağlantıyı tarayıcıda aç](' + link + ')';
  if (result === 'requested') return 'Bağlantı cihazındaki görünür tarayıcı sekmesine gönderildi. Sayfanın gerçekten yüklendiğini buradan doğrulayamıyorum.\n\n' + target;
  if (result === 'blocked') return 'Tarayıcı yeni sekmeyi otomatik açmayı engelledi. Aşağıdaki bağlantıya dokunarak açabilirsin.\n\n' + target;
  return 'Tarayıcı sekmesi açılamadı. Aşağıdaki bağlantıyı kullanarak yeniden deneyebilirsin.\n\n' + target;
}
