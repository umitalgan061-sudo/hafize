// Real browser tests: Hafize's own browsing code (lib/web-browse-session.ts, the browser agent
// policy and the network guard in lib/headless-browser.ts) drives a real Chromium. Pages come from
// local test fixtures served by this script; no public site is opened and no access limit is
// worked around. These results are kept apart from the simulated suite: each scenario is reported
// as "gerçek tarayıcı" and the run fails if any scenario fails or no browser is found.
//
// Run: npm install --prefix tests/real-browser --no-audit --no-fund --ignore-scripts --package-lock=false
//      node tests/real-browser/run.mjs
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir, platform } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { ORIGIN, FIXTURES, DOWNLOAD_BODY } from './fixtures.mjs';
import { runBrowseSteps, STATE_EXPRESSION } from '../../lib/web-browse-session.ts';
import { createHeadlessBrowser, findBrowser } from '../../lib/headless-browser.ts';

const executable = process.env.HAFIZE_REAL_BROWSER_EXECUTABLE || findBrowser();
if (!executable) {
  console.error('Gerçek tarayıcı bulunamadı. Bu test simülasyonla geçmiş sayılmaz.');
  process.exit(1);
}

const results = [];
const requests = [];
const scenario = async (name, fn) => {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - started, detail: detail || '' });
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, detail: String(error?.message || error).slice(0, 300) });
  }
};
const check = (condition, message) => { if (!condition) throw new Error(message); };

const browser = await chromium.launch({ executablePath: executable, headless: true });
const version = browser.version();

// Every request from a test page goes through this handler. Fixture pages are served from memory;
// anything else is refused, so a page can never reach the network.
async function newContext() {
  const context = await browser.newContext({ acceptDownloads: true, locale: 'tr-TR' });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== ORIGIN) return route.abort('blockedbyclient');
    requests.push({ method: request.method(), path: url.pathname, body: request.postData() || '' });
    if (url.pathname === '/kirik') return route.abort('connectionrefused');
    if (url.pathname === '/indir.txt') return route.fulfill({ status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="rapor.txt"' }, body: DOWNLOAD_BODY });
    if (url.pathname === '/kaydet' && request.method() === 'POST') {
      const form = new URLSearchParams(request.postData() || '');
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><title>Kaydedildi</title><p>Kaydedildi: ${form.get('ad')}, ${form.get('sehir')}</p>` });
    }
    const body = FIXTURES[url.pathname];
    if (!body) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'yok' });
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  });
  return context;
}

// The same page interface Hafize's browser gives its tools, over a real Chromium tab.
async function hafizePage(page) {
  const cdp = await page.context().newCDPSession(page);
  return {
    send: (method, params = {}) => cdp.send(method, params),
    blockedRequests: () => 0,
    async waitForLoad(timeoutMs) { try { await page.waitForLoadState('load', { timeout: timeoutMs }); return true; } catch { return false; } },
    async evaluate(expression) {
      const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(String(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'EVALUATION_FAILED').slice(0, 300));
      return result.result?.value;
    },
    close: () => page.close()
  };
}

async function openStart(path = '/') {
  const context = await newContext();
  const page = await context.newPage();
  await page.goto(ORIGIN + path, { waitUntil: 'load' });
  return { context, page, session: await hafizePage(page) };
}
const startUrl = new URL(ORIGIN + '/');
const quick = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 300)));
const postsTo = (path) => requests.filter((r) => r.method === 'POST' && r.path === path);

await scenario('Sayfa açma ve okuma', async () => {
  const { context, session } = await openStart();
  const state = await session.evaluate(STATE_EXPRESSION);
  await context.close();
  check(state.title === 'Hafize test sayfası', 'başlık okunamadı: ' + state.title);
  check(state.ready === 'complete' && state.text.includes('Hoş geldin'), 'sayfa metni okunamadı');
  return 'başlık ve metin okundu';
});

await scenario('DOM ve açık gölge DOM', async () => {
  const { context, session } = await openStart();
  const state = await session.evaluate(STATE_EXPRESSION);
  await context.close();
  check(state.text.includes('Gölge içerik'), 'gölge DOM metni okunmadı');
  return 'gölge kökteki metin okundu';
});

await scenario('Erişilebilirlik ağacı', async () => {
  const { context, session } = await openStart();
  const tree = await session.send('Accessibility.getFullAXTree');
  await context.close();
  const nodes = (tree.nodes || []).map((n) => ({ role: n.role?.value, name: n.name?.value?.trim() }));
  check(nodes.some((n) => n.role === 'button' && n.name === 'Sayacı artır'), 'düğme ağaçta yok');
  check(nodes.some((n) => n.role === 'textbox' && n.name === 'Ad'), 'metin kutusu ağaçta yok');
  check(nodes.some((n) => n.role === 'combobox' && n.name === 'Şehir'), 'açılır liste ağaçta yok');
  return nodes.length + ' düğüm';
});

await scenario('Düğmeye tıklama ve sonucu doğrulama', async () => {
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [{ kind: 'click', text: 'Sayacı artır', role: 'button' }], { startUrl, expect: 'Sayaç: 1', sleep: quick });
  await context.close();
  check(result.steps[0]?.status === 'done' && result.steps[0]?.changed === true, 'tıklama sayfayı değiştirmedi: ' + JSON.stringify(result.steps));
  check(result.verification?.found === true, 'beklenen sonuç bulunamadı');
  return 'sayaç 1 oldu';
});

await scenario('Beklenen sonuç yoksa başarı denmez', async () => {
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [{ kind: 'click', text: 'Sayacı artır', role: 'button' }], { startUrl, expect: 'Sayaç: 5', sleep: quick });
  await context.close();
  check(result.verification?.found === false, 'olmayan sonuç bulunmuş sayıldı');
  return 'doğrulama başarısız olarak bildirildi';
});

await scenario('Kaydırma', async () => {
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [{ kind: 'scroll', dy: 1500 }], { startUrl, sleep: quick });
  const y = await session.evaluate('window.scrollY');
  await context.close();
  check(result.steps[0]?.status === 'done' && result.steps[0]?.changed === true && y > 0, 'sayfa kaymadı');
  return 'scrollY ' + y;
});

await scenario('Bağlantıyla sayfa değişimi', async () => {
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [{ kind: 'click', text: 'İkinci sayfa', role: 'link' }], { startUrl, expect: 'İkinci sayfa içeriği', sleep: quick });
  await context.close();
  check(result.url.endsWith('/ikinci') && result.verification?.found === true, 'sayfa değişmedi: ' + result.url);
  return 'yeni adres ' + new URL(result.url).pathname;
});

await scenario('Form gönderimi onaysız yapılmaz', async () => {
  const before = postsTo('/kaydet').length;
  const { context, session } = await openStart();
  let asked = null;
  const result = await runBrowseSteps(session, [
    { kind: 'type', field: 'Ad', value: 'Ümit' },
    { kind: 'select', field: 'Şehir', option: 'Ankara' },
    { kind: 'click', text: 'Gönder', role: 'button' }
  ], { startUrl, approve: async (request) => { asked = request; return false; }, sleep: quick });
  await new Promise((r) => setTimeout(r, 500));
  await context.close();
  check(result.steps[2]?.status === 'declined', 'gönder adımı reddedilmedi: ' + JSON.stringify(result.steps[2]));
  check(asked && asked.typed.some((t) => t.field === 'Ad' && t.value === 'Ümit'), 'onay isteği yazılanları göstermedi');
  check(postsTo('/kaydet').length === before, 'onay verilmeden form gönderildi');
  return 'onay istendi, istek gitmedi';
});

await scenario('Form gönderimi onayla yapılır', async () => {
  const before = postsTo('/kaydet').length;
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [
    { kind: 'type', field: 'Ad', value: 'Ümit' },
    { kind: 'select', field: 'Şehir', option: 'Ankara' },
    { kind: 'click', text: 'Gönder', role: 'button' }
  ], { startUrl, approve: async () => true, expect: 'Kaydedildi: Ümit, Ankara', sleep: quick });
  await context.close();
  const posts = postsTo('/kaydet').slice(before);
  check(posts.length === 1, 'sunucu ' + posts.length + ' gönderim aldı');
  const form = new URLSearchParams(posts[0].body);
  check(form.get('ad') === 'Ümit' && form.get('sehir') === 'Ankara' && !form.get('parola'), 'gönderilen alanlar yanlış');
  check(result.steps[2]?.code === 'APPROVED' && result.verification?.found === true, 'sonuç doğrulanmadı');
  return 'tek gönderim, alanlar doğru';
});

await scenario('Parola alanına yazılmaz', async () => {
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [{ kind: 'type', field: 'Parola', value: 'deneme123' }], { startUrl, sleep: quick });
  const value = await session.evaluate("document.querySelector('input[name=parola]').value");
  await context.close();
  check(result.steps[0]?.status === 'denied' && value === '', 'parola alanına yazıldı');
  return 'reddedildi: ' + result.steps[0]?.code;
});

await scenario('Yeni sekme ve etkin sekme', async () => {
  const { context, page } = await openStart();
  const [tab] = await Promise.all([context.waitForEvent('page'), page.click('text=Yeni sekmede aç')]);
  await tab.waitForLoadState('load');
  check(context.pages().length === 2 && new URL(tab.url()).pathname === '/sekme', 'yeni sekme açılmadı');
  await page.bringToFront();
  const first = await page.evaluate('document.visibilityState');
  await tab.bringToFront();
  const second = await tab.evaluate('document.visibilityState');
  const focused = await tab.evaluate('document.hasFocus()');
  await context.close();
  check(first === 'visible' && second === 'visible' && focused === true, `etkin sekme belirlenemedi (${first}/${second}/${focused})`);
  return '2 sekme, öne alınan sekme odakta';
});

await scenario('İndirme onaysız yapılmaz', async () => {
  const before = requests.filter((r) => r.path === '/indir.txt').length;
  const { context, session } = await openStart();
  const result = await runBrowseSteps(session, [{ kind: 'click', text: 'Raporu indir', role: 'link' }], { startUrl, approve: async () => true, sleep: quick });
  await context.close();
  check(result.steps[0]?.status === 'needs_approval', 'indirme adımı durdurulmadı: ' + JSON.stringify(result.steps[0]));
  check(requests.filter((r) => r.path === '/indir.txt').length === before, 'indirme isteği gitti');
  return 'araç indirmeyi çalıştırmadı';
});

await scenario('Tarayıcıda indirme ve dosya doğrulama', async () => {
  // Chromium cancels a download whose response was supplied by request interception, so this
  // scenario uses a plain local HTTP server on 127.0.0.1 and a context with no interception.
  const dir = await mkdtemp(join(tmpdir(), 'hafize-download-'));
  const server = createServer((req, res) => {
    if (req.url === '/indir.txt') { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="rapor.txt"' }); res.end(DOWNLOAD_BODY); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>İndirme</title><a href="/indir.txt" download>Raporu indir</a>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Raporu indir')]);
    const target = join(dir, download.suggestedFilename());
    await download.saveAs(target);
    const content = await readFile(target, 'utf8');
    check(download.suggestedFilename() === 'rapor.txt' && content === DOWNLOAD_BODY, 'indirilen dosya farklı');
    return 'rapor.txt içeriği doğrulandı';
  } finally { await context.close(); server.close(); await rm(dir, { recursive: true, force: true }); }
});

await scenario('Ağ hatası ve kurtarma', async () => {
  const context = await newContext();
  const page = await context.newPage();
  let failure = '';
  try { await page.goto(ORIGIN + '/kirik', { waitUntil: 'load' }); } catch (error) { failure = String(error.message); }
  check(/ERR_CONNECTION_REFUSED/.test(failure), 'ağ hatası algılanmadı: ' + failure.slice(0, 120));
  // Chromium shows its own error page first; recover once that has loaded.
  await page.waitForURL(/^chrome-error:/, { timeout: 5_000 }).catch(() => null);
  await page.waitForLoadState('load').catch(() => null);
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  const state = await (await hafizePage(page)).evaluate(STATE_EXPRESSION);
  await context.close();
  check(state.text.includes('Hoş geldin'), 'hatadan sonra sayfa açılamadı');
  return 'hata bildirildi, ardından sayfa açıldı';
});

await scenario('Geç yüklenen sonucu bekleme', async () => {
  const { context, session } = await openStart('/gec');
  const result = await runBrowseSteps(session, [{ kind: 'scroll', dy: 100 }], { startUrl: new URL(ORIGIN + '/gec'), expect: 'Hazır sonuç', sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
  await context.close();
  check(result.verification?.found === true, 'geç gelen sonuç görülmedi');
  return 'sonuç geldikten sonra doğrulandı';
});

await scenario('Ağ koruması yerel adresi engeller (Hafize tarayıcısı)', async () => {
  // Hafize's own server browser, with its network guard on, must not reach a private address.
  let hits = 0;
  const server = createServer((req, res) => { hits += 1; res.end('ic ag'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const own = createHeadlessBrowser({ idleMs: 5_000 });
  try {
    const page = await own.openPage({ guardNetwork: true });
    await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` }).catch(() => null);
    await page.waitForLoad(5_000);
    const blocked = page.blockedRequests();
    await page.close();
    check(blocked > 0 && hits === 0, `yerel adres engellenmedi (engellenen ${blocked}, sunucuya ulaşan ${hits})`);
    return 'istek engellendi, yerel sunucuya ulaşılmadı';
  } finally { own.shutdown(); server.close(); }
});

import {verifyHandoff} from './handoff.mjs';
await scenario('Aynı sekmede devir ve tek gönderim',()=>verifyHandoff(browser,hafizePage));
import {verifyAgentTab} from './agent-tab.mjs';
await scenario('Model döngüsü aynı sekmede: devir, değişikliği anlama, tek gönderim',()=>verifyAgentTab(browser,hafizePage));
import {verifyPanel} from './panel-handoff.mjs';
await scenario('Yerel panelde manuel devir',()=>verifyPanel(browser));
import {verifyPanelAgent} from './panel-agent.mjs';
await scenario('Panel model kipinde devir ve onaylı gönderim',()=>verifyPanelAgent(browser));
import {verifyGeneralWeb} from './general-web.mjs';
await scenario('Genel web: gerçek site, bağlantı, geri, yerel ağ ve meta veri engeli',()=>verifyGeneralWeb());
import {verifyPanelBrowse} from './panel-browse.mjs';
await scenario('Panel adres çubuğu: genel web yerel canlı sekmede, sohbet görevine devir',()=>verifyPanelBrowse(browser));
import {verifyPanelCloud} from './panel-cloud.mjs';
await scenario('Panel bulut canlı sekmesi: yerel motor yokken ana uygulama kapısı ve işçi oturumu',()=>verifyPanelCloud(browser));
import {verifyTabState} from './tab-state.mjs';
await scenario('Bulut sekmesi dinlenip açılınca kaydırma ve düz metin taslakları geri gelir, hassas alanlar okunmaz',()=>verifyTabState(browser,hafizePage));
await browser.close();

const passed = results.filter((r) => r.ok).length;
const report = { kind: 'gerçek tarayıcı', platform: platform(), browser: version, passed, total: results.length, results };
await writeFile(new URL('./last-run.json', import.meta.url), JSON.stringify(report, null, 2));
const lines = [`### Gerçek tarayıcı testleri (${platform()}, Chromium ${version})`, '', `${passed} / ${results.length} senaryo geçti. Bunlar simülasyon değil; sayfalar yerel test sayfalarıdır.`, '', '| Senaryo | Sonuç | Süre | Ayrıntı |', '| --- | --- | --- | --- |',
  ...results.map((r) => `| ${r.name} | ${r.ok ? 'geçti' : '**başarısız**'} | ${r.ms} ms | ${r.detail.replace(/\|/g, '/')} |`)];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
process.exit(passed === results.length ? 0 : 1);
