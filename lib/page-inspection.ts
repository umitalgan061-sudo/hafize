// Read-only page inspection for web_page_render (audit finding 32, phase 3).
// The page runs only the fixed expressions below; nothing from the user or the
// page is ever evaluated. Everything the page returns is untrusted, so the
// sanitizers here do the security work: URLs lose their fragment and every
// query value except plain map-service parameters (where tokens and session
// ids live), form fields never carry a
// value, text is redacted for credentials and every list is capped.
import { redactPlaintextCredentials } from './plaintext-credential-policy.ts';

const MAX_TEXT = 120;
const LIMITS = Object.freeze({ headings: 30, links: 60, buttons: 30, forms: 8, fields: 20, requests: 60, hosts: 20 });

/** Collects the page's structure. Field values are never read. */
export const DOM_SNAPSHOT_EXPRESSION = `(() => {
  const text = (node) => String((node && (node.innerText || node.textContent)) || '').replace(/\\s+/g, ' ').trim().slice(0, 200);
  const label = (field) => {
    const byFor = field.id ? document.querySelector('label[for="' + CSS.escape(field.id) + '"]') : null;
    return text(byFor || field.closest('label')) || field.getAttribute('aria-label') || field.getAttribute('placeholder') || (field.tagName === 'BUTTON' ? text(field) : '');
  };
  const visible = (node) => { const box = node.getBoundingClientRect(); return box.width > 0 && box.height > 0; };
  return {
    lang: document.documentElement.lang || '',
    headings: [...document.querySelectorAll('h1,h2,h3')].slice(0, 60).map((node) => ({ level: Number(node.tagName.slice(1)), text: text(node) })),
    links: [...document.querySelectorAll('a[href]')].filter(visible).slice(0, 200).map((node) => ({ text: text(node) || node.getAttribute('aria-label') || '', href: node.href })),
    buttons: [...document.querySelectorAll('button,[role="button"],input[type="submit"],input[type="button"]')].filter(visible).slice(0, 60).map((node) => ({ text: text(node) || node.getAttribute('aria-label') || node.getAttribute('value') || '' })),
    forms: [...document.forms].slice(0, 16).map((form) => ({
      action: form.action || '',
      method: (form.getAttribute('method') || 'get').toLowerCase(),
      fields: [...form.elements].slice(0, 40).filter((field) => field.tagName !== 'FIELDSET').map((field) => ({ tag: field.tagName.toLowerCase(), type: (field.getAttribute('type') || '').toLowerCase(), name: field.getAttribute('name') || '', label: label(field), required: Boolean(field.required) }))
    }))
  };
})()`;

/** Resources the page loaded, as the browser's own timing API reports them. No headers or cookies exist here. */
export const NETWORK_ENTRIES_EXPRESSION = `(() => performance.getEntriesByType('resource').slice(0, 400).map((entry) => ({
  url: entry.name, type: entry.initiatorType, status: Number(entry.responseStatus || 0), bytes: Math.round(entry.transferSize || 0), ms: Math.round(entry.duration || 0)
})))()`;

function clip(value: unknown, max = MAX_TEXT): string {
  return redactPlaintextCredentials(String(value ?? '').replace(/\s+/g, ' ').trim()).slice(0, max);
}

/** Keeps only scheme, host and path. Query strings and fragments can carry tokens. */
export function safeUrl(value: unknown): string {
  try {
    const url = new URL(String(value ?? ''));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return clip(url.origin + url.pathname, 300);
  } catch {
    return '';
  }
}

// Map-service parameters (OGC WMS/WFS/WMTS, ArcGIS REST, tile caches) that only describe the map
// request. Every other parameter keeps its name but loses its value, so a token, session id, e-mail
// or search text never leaves the browser worker. Values must also be short and plain.
const MAP_PARAMS = new Set(['service', 'request', 'version', 'layers', 'layer', 'query_layers', 'styles', 'style', 'format', 'info_format', 'transparent', 'crs', 'srs', 'bbox', 'width', 'height', 'i', 'j', 'x', 'y', 'z', 'tilematrix', 'tilematrixset', 'tilerow', 'tilecol', 'typename', 'typenames', 'outputformat', 'count', 'maxfeatures', 'startindex', 'srsname', 'f', 'outfields', 'returngeometry', 'geometrytype', 'spatialrel', 'insr', 'outsr', 'bboxsr', 'imagesr', 'size', 'dpi', 'resultoffset', 'resultrecordcount', 'returncountonly', 'returnidsonly', 'tolerance', 'mapextent', 'imagedisplay', 'level', 'row', 'col']);
const PLAIN_VALUE = /^[A-Za-z0-9 ._:,\-/*]{0,80}$/;
const LOOKS_SECRET = /^(?:[A-Za-z0-9_-]{32,}|[A-Za-z0-9+/=]{32,}|ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)/;

/** The query string of a page request, rebuilt from map-service parameters only; others become [gizlendi]. */
export function safeRequestQuery(value: unknown): string {
  let url: URL;
  try { url = new URL(String(value ?? '')); } catch { return ''; }
  const parts: string[] = [];
  for (const [name, raw] of [...url.searchParams.entries()].slice(0, 30)) {
    const key = name.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
    if (!key) continue;
    const keep = MAP_PARAMS.has(key.toLowerCase()) && PLAIN_VALUE.test(raw) && !LOOKS_SECRET.test(raw);
    parts.push(key + '=' + (keep ? raw : '[gizlendi]'));
  }
  return parts.join('&').slice(0, 400);
}

export type MapServiceKind = 'WMS' | 'WFS' | 'WMTS' | 'WCS' | 'ArcGIS REST' | 'Tile';
/** Recognizes map-service traffic so the inspector can say which map layer request failed. */
export function mapServiceKind(value: unknown): MapServiceKind | null {
  let url: URL;
  try { url = new URL(String(value ?? '')); } catch { return null; }
  const service = [...url.searchParams.entries()].find(([name]) => name.toLowerCase() === 'service')?.[1]?.toUpperCase();
  if (service === 'WMS' || service === 'WFS' || service === 'WMTS' || service === 'WCS') return service;
  const path = url.pathname.toLowerCase();
  if (/\/rest\/services\/.+\/(?:mapserver|featureserver|imageserver|vectortileserver)\b/.test(path)) return 'ArcGIS REST';
  if (/\/wmts(?:\/|$)/.test(path)) return 'WMTS';
  if (/\/wms(?:\/|$)/.test(path)) return 'WMS';
  if (/\/\d{1,2}\/\d{1,7}\/\d{1,7}(?:@\dx)?\.(?:png|jpe?g|webp|pbf|mvt)$/.test(path)) return 'Tile';
  return null;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export interface DomSnapshot {
  readonly lang: string;
  readonly headings: readonly { level: number; text: string }[];
  readonly links: readonly { text: string; href: string; external: boolean }[];
  readonly buttons: readonly string[];
  readonly forms: readonly { action: string; method: string; fields: readonly { kind: string; name: string; label: string; required: boolean }[] }[];
  readonly counts: { readonly links: number; readonly buttons: number; readonly forms: number };
}

export function sanitizeDomSnapshot(raw: unknown, pageUrl: string): DomSnapshot {
  const data = record(raw);
  let origin = '';
  try { origin = new URL(pageUrl).origin; } catch {}
  const allLinks = list(data.links).map(record);
  const seen = new Set<string>();
  const links = allLinks.map((link) => ({ text: clip(link.text), href: safeUrl(link.href) }))
    .filter((link) => link.href && !seen.has(link.href + link.text) && seen.add(link.href + link.text))
    .slice(0, LIMITS.links)
    .map((link) => ({ ...link, external: Boolean(origin) && !link.href.startsWith(origin + '/') && link.href !== origin }));
  const allButtons = list(data.buttons).map(record);
  const allForms = list(data.forms).map(record);
  return {
    lang: clip(data.lang, 20),
    headings: list(data.headings).map(record).map((heading) => ({ level: Math.min(3, Math.max(1, Math.trunc(Number(heading.level)) || 1)), text: clip(heading.text) })).filter((heading) => heading.text).slice(0, LIMITS.headings),
    links,
    buttons: allButtons.map((button) => clip(button.text, 60)).filter(Boolean).slice(0, LIMITS.buttons),
    forms: allForms.slice(0, LIMITS.forms).map((form) => ({
      action: safeUrl(form.action),
      method: String(form.method).toLowerCase() === 'post' ? 'post' : 'get',
      fields: list(form.fields).map(record).slice(0, LIMITS.fields).map((field) => {
        const tag = clip(field.tag, 12).toLowerCase();
        const type = clip(field.type, 20).toLowerCase();
        return { kind: tag === 'input' ? (type || 'text') : tag, name: clip(field.name, 60), label: clip(field.label, 80), required: field.required === true };
      })
    })),
    counts: { links: allLinks.length, buttons: allButtons.length, forms: allForms.length }
  };
}

export interface NetworkSummary {
  readonly total: number;
  readonly failed: number;
  readonly blocked: number;
  readonly bytes: number;
  readonly hosts: readonly { host: string; requests: number; bytes: number }[];
  readonly requests: readonly { url: string; query: string; map: MapServiceKind | null; type: string; status: number; bytes: number; ms: number }[];
  /** Map-service requests by kind, with how many failed: the quick answer to "which layers broke?". */
  readonly mapServices: readonly { kind: MapServiceKind; requests: number; failed: number }[];
}

/** `blocked` is the count of requests Hafize's network guard refused; they never reach the page's timing list. */
export function summarizeNetwork(raw: unknown, blocked = 0): NetworkSummary {
  const entries = list(raw).map(record).map((entry) => ({
    url: safeUrl(entry.url),
    query: safeUrl(entry.url) ? safeRequestQuery(entry.url) : '',
    map: safeUrl(entry.url) ? mapServiceKind(entry.url) : null,
    type: clip(entry.type, 20) || 'other',
    status: Math.max(0, Math.min(999, Math.trunc(Number(entry.status)) || 0)),
    bytes: Math.max(0, Math.trunc(Number(entry.bytes)) || 0),
    ms: Math.max(0, Math.trunc(Number(entry.ms)) || 0)
  })).filter((entry) => entry.url);
  const byHost = new Map<string, { host: string; requests: number; bytes: number }>();
  for (const entry of entries) {
    const host = new URL(entry.url).host;
    const row = byHost.get(host) ?? { host, requests: 0, bytes: 0 };
    row.requests += 1; row.bytes += entry.bytes;
    byHost.set(host, row);
  }
  return {
    total: entries.length,
    failed: entries.filter((entry) => entry.status >= 400).length,
    blocked: Math.max(0, Math.trunc(blocked) || 0),
    bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
    hosts: [...byHost.values()].sort((a, b) => b.requests - a.requests || a.host.localeCompare(b.host)).slice(0, LIMITS.hosts),
    requests: [...entries].sort((a, b) => Number(b.status >= 400) - Number(a.status >= 400) || Number(Boolean(b.map)) - Number(Boolean(a.map)) || b.bytes - a.bytes).slice(0, LIMITS.requests),
    mapServices: [...entries.reduce((map, entry) => {
      if (!entry.map) return map;
      const row = map.get(entry.map) ?? { kind: entry.map, requests: 0, failed: 0 };
      row.requests += 1; if (entry.status >= 400) row.failed += 1;
      return map.set(entry.map, row);
    }, new Map<MapServiceKind, { kind: MapServiceKind; requests: number; failed: number }>()).values()].sort((a, b) => b.requests - a.requests)
  };
}
