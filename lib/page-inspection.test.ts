import { describe, expect, it } from 'vitest';
import { createHeadlessBrowser, findBrowser } from './headless-browser.ts';
import { createMediaTools } from './media-tools.ts';
import { DOM_SNAPSHOT_EXPRESSION, NETWORK_ENTRIES_EXPRESSION, mapServiceKind, safeRequestQuery, safeUrl, sanitizeDomSnapshot, summarizeNetwork } from './page-inspection.ts';

describe('page inspection sanitizers', () => {
  it('drops query strings, fragments and non-web schemes from URLs', () => {
    expect(safeUrl('https://ornek.gov.tr/giris?token=abc123&session=xyz#kod')).toBe('https://ornek.gov.tr/giris');
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('data:text/html,hi')).toBe('');
    expect(safeUrl('not a url')).toBe('');
  });

  it('keeps structure but never field values, and caps untrusted lists', () => {
    const raw = {
      lang: 'tr',
      headings: [{ level: 1, text: 'Başvuru' }, { level: 9, text: 'Alt' }, { level: 2, text: '' }],
      links: [
        { text: 'İletişim', href: 'https://ornek.gov.tr/iletisim?ref=1' },
        { text: 'İletişim', href: 'https://ornek.gov.tr/iletisim?ref=2' },
        { text: 'Dış', href: 'https://baska.example.com/x' },
        { text: 'Kötü', href: 'javascript:void(0)' },
        ...Array.from({ length: 200 }, (_, i) => ({ text: 'L' + i, href: 'https://ornek.gov.tr/s' + i }))
      ],
      buttons: [{ text: 'Gönder' }, { text: '' }],
      forms: [{ action: 'https://ornek.gov.tr/giris?next=/panel', method: 'POST', fields: [
        { tag: 'input', type: 'email', name: 'eposta', label: 'E-posta', required: true, value: 'kisi@example.com' },
        { tag: 'input', type: 'password', name: 'parola', label: 'Parola', required: true, value: 'cok-gizli' }
      ] }]
    };
    const snapshot = sanitizeDomSnapshot(raw, 'https://ornek.gov.tr/giris');
    expect(snapshot.headings).toEqual([{ level: 1, text: 'Başvuru' }, { level: 3, text: 'Alt' }]);
    expect(snapshot.links[0]).toEqual({ text: 'İletişim', href: 'https://ornek.gov.tr/iletisim', external: false });
    expect(snapshot.links.filter((link) => link.text === 'İletişim')).toHaveLength(1);
    expect(snapshot.links.find((link) => link.text === 'Dış')?.external).toBe(true);
    expect(snapshot.links.some((link) => link.text === 'Kötü')).toBe(false);
    expect(snapshot.links.length).toBeLessThanOrEqual(60);
    expect(snapshot.counts.links).toBe(204);
    expect(snapshot.buttons).toEqual(['Gönder']);
    expect(snapshot.forms[0]).toEqual({ action: 'https://ornek.gov.tr/giris', method: 'post', fields: [
      { kind: 'email', name: 'eposta', label: 'E-posta', required: true },
      { kind: 'password', name: 'parola', label: 'Parola', required: true }
    ] });
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain('cok-gizli');
    expect(serialized).not.toContain('kisi@example.com');
    expect(serialized).not.toContain('next=');
  });

  it('tolerates garbage from the page', () => {
    expect(sanitizeDomSnapshot(null, 'x').links).toEqual([]);
    expect(sanitizeDomSnapshot({ links: 'x', forms: [null] }, 'https://a.example').forms[0]?.fields).toEqual([]);
    expect(summarizeNetwork('x').total).toBe(0);
  });

  it('summarizes requests by host with failures first and no query strings', () => {
    const summary = summarizeNetwork([
      { url: 'https://cdn.example.com/app.js?v=1&key=SECRET', type: 'script', status: 200, bytes: 5000, ms: 40 },
      { url: 'https://api.example.com/v1/data?access_token=SECRET', type: 'fetch', status: 401, bytes: 100, ms: 20 },
      { url: 'https://cdn.example.com/app.css', type: 'link', status: 200, bytes: 900, ms: 10 },
      { url: 'chrome-extension://abc/x.js', type: 'script', status: 200, bytes: 1, ms: 1 }
    ], 2);
    expect(summary).toMatchObject({ total: 3, failed: 1, blocked: 2, bytes: 6000 });
    expect(summary.hosts[0]).toEqual({ host: 'cdn.example.com', requests: 2, bytes: 5900 });
    expect(summary.requests[0]).toMatchObject({ url: 'https://api.example.com/v1/data', status: 401 });
    expect(JSON.stringify(summary)).not.toContain('SECRET');
  });
});

describe('map-service aware network view', () => {
  it('keeps plain map parameters and hides every other value', () => {
    expect(safeRequestQuery('https://geo.example.gov.tr/geoserver/wms?SERVICE=WMS&REQUEST=GetMap&LAYERS=ankara:yollar&BBOX=32.5,39.8,32.9,40.0&token=abc123&email=a@b.com&q=evim'))
      .toBe('SERVICE=WMS&REQUEST=GetMap&LAYERS=ankara:yollar&BBOX=32.5,39.8,32.9,40.0&token=[gizlendi]&email=[gizlendi]&q=[gizlendi]');
    // A long opaque value is hidden even under a map parameter name, and odd characters are never echoed.
    expect(safeRequestQuery('https://x.example/wms?layers=' + 'A'.repeat(40) + '&styles=<script>')).toBe('layers=[gizlendi]&styles=[gizlendi]');
    expect(safeRequestQuery('https://x.example/arcgis/rest/services/A/MapServer/0/query?where=1%3D1&outFields=*&f=json')).toBe('where=[gizlendi]&outFields=*&f=json');
    expect(safeRequestQuery('not a url')).toBe('');
  });

  it('recognizes OGC, ArcGIS REST and tile requests', () => {
    expect(mapServiceKind('https://a.example/ows?service=wfs&request=GetFeature')).toBe('WFS');
    expect(mapServiceKind('https://a.example/arcgis/rest/services/Imar/MapServer/export?f=image')).toBe('ArcGIS REST');
    expect(mapServiceKind('https://a.example/server/rest/services/Hosted/Parsel/FeatureServer/0/query')).toBe('ArcGIS REST');
    expect(mapServiceKind('https://tiles.example/12/2400/1530.png')).toBe('Tile');
    expect(mapServiceKind('https://a.example/geoserver/gwc/service/wmts/rest/x')).toBe('WMTS');
    expect(mapServiceKind('https://a.example/app.js')).toBeNull();
  });

  it('counts map requests and failures, puts failed map requests first and leaks no secrets', () => {
    const summary = summarizeNetwork([
      { url: 'https://cdn.example.com/app.js?v=1&key=SECRET', type: 'script', status: 200, bytes: 50000, ms: 40 },
      { url: 'https://geo.example/geoserver/wms?service=WMS&request=GetMap&layers=binalar&authkey=SECRET', type: 'img', status: 500, bytes: 10, ms: 900 },
      { url: 'https://geo.example/geoserver/wms?service=WMS&request=GetMap&layers=yollar', type: 'img', status: 200, bytes: 9000, ms: 120 },
      { url: 'https://portal.example/arcgis/rest/services/Imar/MapServer/export?f=image&token=SECRET', type: 'img', status: 498, bytes: 10, ms: 50 }
    ]);
    expect(summary.mapServices).toEqual([{ kind: 'WMS', requests: 2, failed: 1 }, { kind: 'ArcGIS REST', requests: 1, failed: 1 }]);
    expect(summary.requests[0]?.map).not.toBeNull();
    expect(summary.requests.find((r) => r.query.includes('binalar'))).toMatchObject({ status: 500, query: 'service=WMS&request=GetMap&layers=binalar&authkey=[gizlendi]' });
    expect(JSON.stringify(summary)).not.toContain('SECRET');
  });
});

describe('web_page_render inspection wiring', () => {
  it('runs only the fixed expressions and returns sanitized dom and network data when asked', async () => {
    const evaluated: string[] = [];
    const page = {
      send: async () => ({}),
      waitForLoad: async () => true,
      blockedRequests: () => 3,
      close: async () => {},
      evaluate: async (expression: string) => {
        evaluated.push(expression);
        if (expression === DOM_SNAPSHOT_EXPRESSION) return { headings: [{ level: 1, text: 'Merhaba' }], links: [{ text: 'Giriş', href: 'https://ornek.org/giris?sid=1' }], buttons: [], forms: [] };
        if (expression === NETWORK_ENTRIES_EXPRESSION) return [{ url: 'https://ornek.org/a.js?k=1', type: 'script', status: 200, bytes: 10, ms: 1 }];
        return { title: 'Örnek', text: 'Sayfa metni', url: 'https://ornek.org/' };
      }
    };
    const media = createMediaTools({ models: {} as never, images: {} as never, browser: { openPage: async () => page } as never });
    const plain = await media.renderPage({ ownerId: 'u', url: 'https://ornek.org/' });
    expect(plain).not.toHaveProperty('dom');
    expect(plain).not.toHaveProperty('network');
    const inspected = await media.renderPage({ ownerId: 'u', url: 'https://ornek.org/', dom: true, network: true }) as Record<string, any>;
    expect(inspected.dom.links).toEqual([{ text: 'Giriş', href: 'https://ornek.org/giris', external: false }]);
    expect(inspected.network).toMatchObject({ total: 1, blocked: 3 });
    expect(inspected.network.requests[0].url).toBe('https://ornek.org/a.js');
    expect(evaluated.filter((expression) => expression === DOM_SNAPSHOT_EXPRESSION)).toHaveLength(1);
  }, 10_000);
});

it.skipIf(!findBrowser())('reads a real page structure and its resources in Chromium without field values', async () => {
  const browser = createHeadlessBrowser({ idleMs: 1000 });
  const page = await browser.openPage({ guardNetwork: true });
  try {
    const { frameTree } = await page.send('Page.getFrameTree') as { frameTree: { frame: { id: string } } };
    await page.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: '<html lang="tr"><body><h1>Başvuru</h1><a href="https://ornek.gov.tr/yardim?t=1">Yardım</a><form action="https://ornek.gov.tr/gonder?x=1" method="post"><label for="e">E-posta</label><input id="e" name="eposta" type="email" value="kisi@example.com" required><input name="parola" type="password" value="gizli-deger" aria-label="Parola"><button>Gönder</button></form><img src="http://127.0.0.1:9/iç.png"></body></html>' });
    const snapshot = sanitizeDomSnapshot(await page.evaluate(DOM_SNAPSHOT_EXPRESSION), 'https://ornek.gov.tr/');
    expect(snapshot.headings[0]).toEqual({ level: 1, text: 'Başvuru' });
    expect(snapshot.links[0]?.href).toBe('https://ornek.gov.tr/yardim');
    expect(snapshot.forms[0]?.fields.map((field) => [field.kind, field.label])).toEqual([['email', 'E-posta'], ['password', 'Parola'], ['button', 'Gönder']]);
    expect(JSON.stringify(snapshot)).not.toMatch(/kisi@example\.com|gizli-deger/);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const network = summarizeNetwork(await page.evaluate(NETWORK_ENTRIES_EXPRESSION), page.blockedRequests?.() ?? 0);
    expect(network.blocked).toBeGreaterThanOrEqual(1);
  } finally {
    await page.close();
    browser.shutdown();
  }
// Chromium start-up waits at most 15 s for its DevTools endpoint; on a busy CI runner the first
// launch can miss that, so the real-browser check gets two more tries before it counts as failed.
}, { timeout: 60_000, retry: 2 });
