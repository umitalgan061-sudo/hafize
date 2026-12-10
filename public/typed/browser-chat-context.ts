import { embeddedBrowserUrl } from './browser-panel-state.ts';

export type BrowserChatContext = Readonly<{ address: string; mode: 'embedded' | 'remote' | 'snapshot' }>;
type RequestRow = { role: string; content: string };

/** Address metadata only; never send URL secrets, browser history or page DOM.
 * Preserve only conventional public entry paths; other paths may contain tokens. */
export function browserChatContext(raw: unknown, origin: string, mode: BrowserChatContext['mode']): BrowserChatContext | null {
  const accepted = embeddedBrowserUrl(raw, origin);
  if (!accepted) return null;
  const url = new URL(accepted);
  const path = /^\/(?:index\.(?:html?|php)|default\.(?:html?|aspx))$/i.test(url.pathname) ? url.pathname : '/';
  return Object.freeze({ address: url.origin + path, mode });
}

/** Deliberately narrow: a page/layer reference, not an unrelated conversation
 * while the panel happens to be open. An explicit URL takes precedence. */
export function refersToBrowser(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 16000 || /https?:\/\/|^\s*[>"“`]|[`]{3}/iu.test(value)) return false;
  const t = value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g,'i');
  return /\b(?:tarayicinda|tarayicida|tarayicimdaki|tarayicindaki|aktif sekme\w*|acik sekme\w*|acik sayfa\w*|bu sayfa\w*|bu site\w*|bu harita\w*|ekrandaki harita\w*|haritadaki katman\w*|harita katman\w*|browser tab|current page|this page|current tab)\b/.test(t)
    || (/\bkatman\w*\b/.test(t) && /\b(?:ac|acilmayan\w*|acilmadig\w*|etkinlestir\w*|listele\w*|kontrol\w*|servis\w*|yuklen\w*)\b/.test(t));
}

/** Only amend the outgoing current user turn, not stored UI chat rows.
 * No screenshot, session id, pairing key, DOM or hidden page contents. */
export function withBrowserChatContext<T extends RequestRow>(rows: readonly T[], context: BrowserChatContext | null): T[] {
  const result = [...rows];
  const last = result.length - 1;
  const row = result[last];
  if (!context || !row || row.role !== 'user' || !refersToBrowser(row.content)) return result;
  const modes = {embedded:'Gömülü çerçeve',remote:'Etkileşimli tarayıcı görüntüsü',snapshot:'Etkileşimsiz anlık görüntü'};
  const note = '\n\n[Hafize arayüzünden bu istek için eklenen tarayıcı bağlamı]\n'
    + 'Seçili sekmenin kullanıcı tarafından girilmiş, hassas bölümleri çıkarılmış adresi: ' + context.address
    + '\nGörünüm: ' + modes[context.mode] + '. Bu adres yüklenme, DOM, ağ isteği veya katman durumunun doğrulaması değildir.'
    + '\nKullanıcı açık sekmeyi kastediyorsa bu adresi hedef olarak kullan; yeniden adres isteme. '
    + 'Mevcut araçların izin verdiği salt-okunur incelemeyi yap. Açık sekmeye tıklama, katman açma, ağ denetimi veya canlı ekran okuma yeteneği yoksa bunu açıkça söyle; ayrı sunucu incelemesini açık sekme kontrolü olarak sunma. '
    + 'Açılan, boş dönen veya hata veren katmanları kanıtsız listeleme.';
  result[last] = {...row,content:row.content + note};
  return result;
}
