export const MAX_BROWSER_TABS = 3;
export const MAX_BROWSER_HISTORY = 30;
export type BrowserHistory = { entries: string[]; index: number };
/** An embedded document never receives Hafize's origin, credentials or privileges.
 * Restrict the initial address to public-looking HTTPS DNS names, not LAN/IP URLs. */
export function embeddedBrowserUrl(raw: unknown, appOrigin: string): string | null {
  if(typeof raw !== 'string' || raw.length > 2048 || /[\u0000-\u0020\u007f\u202a-\u202e\u2066-\u2069\\]/u.test(raw.trim())) return null;
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase();
    if(url.protocol !== 'https:' || url.username || url.password || url.port || url.origin === appOrigin || host.endsWith('.') || !host.includes('.') || /^\d+(?:\.\d+)*$/.test(host) || host.includes(':') || /\.(?:local|internal|localhost|lan|home|test|invalid|onion)$/.test(host)) return null;
    if(host === 'hafize-free.onrender.com' || host === 'hafize-ua.web.app' || host === 'hafize-ua.firebaseapp.com') return null;
    return url.href;
  } catch { return null; }
}
export function startBrowserHistory(url: string): BrowserHistory { return {entries:[url], index:0}; }
export function visitBrowserHistory(h: BrowserHistory, url: string): BrowserHistory {
  if(h.entries[h.index]===url) return h;
  const entries=[...h.entries.slice(0,h.index+1),url].slice(-MAX_BROWSER_HISTORY);
  return {entries,index:entries.length-1};
}
export function stepBrowserHistory(h: BrowserHistory, direction: -1|1): BrowserHistory {
  const index=Math.max(0,Math.min(h.entries.length-1,h.index+direction));
  return index===h.index?h:{entries:h.entries,index};
}
export function browserAddress(h: BrowserHistory): string { return h.entries[h.index] ?? ''; }
export function externalBrowserRequested(value: string): boolean {
  const text=value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').replace(/https?:\/\/\S+/gi,'');
  return /(?:yeni sekmede|ayri sekmede|harici tarayicida|in (?:a )?new tab)/.test(text);
}
