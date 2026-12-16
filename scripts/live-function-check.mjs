// Post-release functional check for the live Hafize service (decision on audit finding 26).
// It proves more than "the revision answers": the home page is served, anonymous callers get only
// the short public health view, and a private API still refuses a caller without a session.
// Every request is an anonymous GET: no credentials, no writes, no model or Upstash quota spent.
export const LIVE_FUNCTION_PATHS = Object.freeze({ home: '/', health: '/api/health', privateApi: '/api/admin/directory?view=summary' });

/** Pure verdict from what each request returned. `failures` stop the release check; `warnings` are
 * known, already-tracked conditions (finding 4: account store unavailable while Upstash is at quota). */
export function evaluateLiveFunctions({ home, health, privateApi }) {
  const failures = [], warnings = [], passed = [];
  if (home?.status === 200 && /text\/html/i.test(home.contentType || '') && /<html/i.test(home.body || '')) passed.push('ana sayfa açılıyor');
  else failures.push(`ana sayfa beklenen HTML'i vermedi (HTTP ${home?.status ?? 'yok'})`);
  const view = health?.json;
  if (health?.status === 200 && view && typeof view.status === 'string' && view.detail === 'owner_only' && !('models' in view) && !('limits' in view)) passed.push('herkese açık sağlık yanıtı kısa ve ayrıntısız');
  else if (health?.status === 200 && view && ('models' in view || 'limits' in view)) failures.push('herkese açık sağlık yanıtı sahibe ait ayrıntı gösteriyor');
  else failures.push(`sağlık yanıtı beklenen biçimde değil (HTTP ${health?.status ?? 'yok'})`);
  if (privateApi?.status === 401 || privateApi?.status === 403) passed.push('özel API oturumsuz isteği reddediyor');
  else if (privateApi?.status === 503 && /^ACCOUNT_(SESSION|POLICY)_UNAVAILABLE$/.test(String(privateApi?.json?.error || ''))) warnings.push('hesap deposu erişilemiyor; özel API kapalı kalıyor (bulgu 4)');
  else failures.push(`özel API oturumsuz isteğe HTTP ${privateApi?.status ?? 'yok'} verdi; erişim denetimi doğrulanamadı`);
  return { ok: failures.length === 0, failures, warnings, passed };
}

export async function runLiveFunctionCheck(origin, fetchImpl = globalThis.fetch) {
  async function get(path) {
    try {
      const response = await fetchImpl(origin + path, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(60000), headers: { accept: path === '/' ? 'text/html' : 'application/json' } });
      const contentType = response.headers.get('content-type') || '';
      const body = (await response.text()).slice(0, 200000);
      let json = null; if (/json/i.test(contentType)) { try { json = JSON.parse(body); } catch {} }
      return { status: response.status, contentType, body, json };
    } catch { return { status: 0, contentType: '', body: '', json: null }; }
  }
  return evaluateLiveFunctions({ home: await get(LIVE_FUNCTION_PATHS.home), health: await get(LIVE_FUNCTION_PATHS.health), privateApi: await get(LIVE_FUNCTION_PATHS.privateApi) });
}

/** Response-time measurement for the release log, so speed can be compared release to release.
 * Only anonymous GETs of the static home page and the short live health view: no session, no
 * writes, no model or Upstash call. A request that fails is counted, never timed. */
export const LATENCY_PATHS = Object.freeze({ home: '/', health: '/api/health/live' });
export async function measureLiveLatency(origin, { fetchImpl = globalThis.fetch, rounds = 4, now = () => performance.now() } = {}) {
  const count = Math.min(Math.max(Math.floor(Number(rounds)) || 1, 1), 6);
  const result = {};
  for (const [name, path] of Object.entries(LATENCY_PATHS)) {
    const samples = []; let failed = 0;
    for (let i = 0; i < count; i++) {
      const started = now();
      try {
        const response = await fetchImpl(origin + path, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(30000) });
        await response.arrayBuffer();
        if (response.ok) samples.push(Math.max(0, Math.round(now() - started))); else failed += 1;
      } catch { failed += 1; }
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : Math.round((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)) : null;
    result[name] = { median, max: sorted.length ? sorted[sorted.length - 1] : null, samples: sorted.length, failed };
  }
  return result;
}
const LATENCY_LABELS = { home: 'ana sayfa', health: 'sağlık' };
export function latencyLine(measured) {
  const parts = Object.entries(LATENCY_LABELS).map(([key, label]) => {
    const m = measured?.[key];
    if (!m || m.median === null) return label + ' ölçülemedi';
    return label + ' ortanca ' + m.median + ' ms, en yavaş ' + m.max + ' ms' + (m.failed ? ' (' + m.failed + ' istek başarısız)' : '');
  });
  return 'Ölçüm (GitHub sunucusundan, ' + (measured?.home?.samples ?? 0) + ' deneme): ' + parts.join('; ') + '.';
}

// Coarse, public words only: how long the process has run, the backup state and whether the
// newest encrypted copy was really read on the server. Never codes, counts or repository names.
const BACKUP_WORDS = { off: 'kapalı', pending: 'ilk kontrol bekleniyor', ok: 'çalışıyor', empty: 'yedeklenecek kayıt yok', error: 'sorun var (ayrıntı yönetim merkezinde)' };
const PROOF_WORDS = { verified: 'son kopya Render\'da geri okunup gönderilenle aynı bulundu', restored: 'son kopya açılışta Render\'da çözülüp birleştirildi', problem: 'kopya okunamadı veya eşleşmedi (ayrıntı yönetim merkezinde)' };
export function liveStateLine(health) {
  const uptime = typeof health?.uptimeSeconds === 'number' && Number.isFinite(health.uptimeSeconds) ? Math.round(health.uptimeSeconds / 60) + ' dk' : 'bilinmiyor';
  const backup = Object.hasOwn(BACKUP_WORDS, health?.backup) ? BACKUP_WORDS[health.backup] : 'bilinmiyor';
  const proof = Object.hasOwn(PROOF_WORDS, health?.backupProof) ? '; ' + PROOF_WORDS[health.backupProof] : '';
  return 'Canlı durum: çalışma süresi ' + uptime + vitalsPart(health) + ', şifreli yedek ' + backup + proof + '.';
}
// Start-up time and memory, only when both are plain, plausible numbers. Render free has 512 MB.
const plausible = (n, max) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
function vitalsPart(health) {
  const parts = [];
  if (plausible(health?.startupMs, 600000)) parts.push('açılış ' + (health.startupMs / 1000).toFixed(1).replace('.', ',') + ' sn');
  if (plausible(health?.memoryMb, 65536)) parts.push('bellek ' + health.memoryMb + ' MB / 512 MB' + (health.memoryMb >= 450 ? ' (sınıra yakın)' : ''));
  return parts.length ? ', ' + parts.join(', ') : '';
}

/** Reads the public health until the start-up backup check has run (it starts a few seconds after
 * boot), at most `waitMs`. Returns the last answer, or null when none came. */
export async function settledLiveHealth(origin, { fetchImpl = fetch, waitMs = 60_000, everyMs = 5_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  const deadline = now() + waitMs;
  let last = null;
  for (;;) {
    last = await fetchImpl(origin + '/api/health/live', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => last);
    if (last && last.backup !== 'pending' && (last.backup !== 'ok' || last.backupProof !== 'none')) return last;
    if (now() + everyMs > deadline) return last;
    await sleep(everyMs);
  }
}

/** One comparable picture of the live service: response times, start-up time, memory and how many
 * anonymous function checks passed. Taken right before a deploy (the old release) and right after
 * (the new one), so each release log carries a before/after table. Anonymous GETs only. */
export async function releaseSnapshot(origin, { fetchImpl = globalThis.fetch, health = null, rounds = 4 } = {}) {
  const functions = await runLiveFunctionCheck(origin, fetchImpl);
  const latency = await measureLiveLatency(origin, { fetchImpl, rounds });
  const view = health ?? await fetchImpl(origin + '/api/health/live', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return snapshotFrom({ functions, latency, health: view });
}

/** Pure: keeps only plain, plausible numbers, so nothing private can reach the log or artifact. */
export function snapshotFrom({ functions, latency, health }) {
  const revision = typeof health?.revision === 'string' && /^[0-9a-f]{40}$/i.test(health.revision) ? health.revision.slice(0, 7).toLowerCase() : null;
  const num = (n, max) => (plausible(n, max) ? n : null);
  const failedRequests = ['home', 'health'].reduce((sum, key) => sum + (Number.isInteger(latency?.[key]?.failed) ? latency[key].failed : 0), 0);
  const totalRequests = ['home', 'health'].reduce((sum, key) => sum + (Number.isInteger(latency?.[key]?.samples) ? latency[key].samples : 0), 0) + failedRequests;
  return {
    revision,
    homeMedianMs: num(latency?.home?.median, 600000),
    healthMedianMs: num(latency?.health?.median, 600000),
    startupMs: num(health?.startupMs, 600000),
    memoryMb: num(health?.memoryMb, 65536),
    checksPassed: Array.isArray(functions?.passed) ? functions.passed.length : 0,
    checksTotal: (functions?.passed?.length ?? 0) + (functions?.warnings?.length ?? 0) + (functions?.failures?.length ?? 0),
    requestSuccessRate: totalRequests ? Math.round(((totalRequests - failedRequests) / totalRequests) * 1000) / 1000 : null
  };
}

const ROWS = [
  ['homeMedianMs', 'Ana sayfa ortanca yanıt', (v) => v + ' ms', 'lower'],
  ['healthMedianMs', 'Sağlık ortanca yanıt', (v) => v + ' ms', 'lower'],
  ['startupMs', 'Açılış süresi', (v) => (v / 1000).toFixed(1).replace('.', ',') + ' sn', 'lower'],
  ['memoryMb', 'Bellek', (v) => v + ' MB', 'lower'],
  ['requestSuccessRate', 'İstek başarı oranı', (v) => '%' + Math.round(v * 100), 'higher'],
];

/** Pure: a markdown before/after table plus warnings for clear regressions. A regression is only
 * reported (never fails the release): latency +50% and +150 ms, memory +60 MB or ≥450 MB, fewer
 * checks passing, or a lower request success rate. */
export function compareSnapshots(before, after) {
  const lines = ['| Ölçüm | Önce (' + (before?.revision ?? '?') + ') | Sonra (' + (after?.revision ?? '?') + ') | Fark |', '|---|---|---|---|'];
  const regressions = [];
  for (const [key, label, fmt] of ROWS) {
    const a = before?.[key], b = after?.[key];
    const show = (v) => (typeof v === 'number' ? fmt(v) : 'ölçülemedi');
    let delta = '–';
    if (typeof a === 'number' && typeof b === 'number') {
      const d = b - a;
      if (key === 'requestSuccessRate') delta = (d >= 0 ? '+' : '') + Math.round(d * 100) + ' puan';
      else if (key === 'startupMs') delta = (d >= 0 ? '+' : '−') + (Math.abs(d) / 1000).toFixed(1).replace('.', ',') + ' sn';
      else delta = (d >= 0 ? '+' : '−') + Math.abs(d) + (key === 'memoryMb' ? ' MB' : ' ms');
      if ((key === 'homeMedianMs' || key === 'healthMedianMs') && d > 150 && b > a * 1.5) regressions.push(label + ' belirgin yavaşladı');
      if (key === 'memoryMb' && (d >= 60 || b >= 450)) regressions.push('bellek kullanımı belirgin arttı');
      if (key === 'requestSuccessRate' && d < 0) regressions.push('bazı ölçüm istekleri başarısız oldu');
    }
    lines.push('| ' + label + ' | ' + show(a) + ' | ' + show(b) + ' | ' + delta + ' |');
  }
  const checks = (s) => (s?.checksTotal ? s.checksPassed + '/' + s.checksTotal : 'ölçülemedi');
  lines.push('| İşlev denetimi | ' + checks(before) + ' | ' + checks(after) + ' | – |');
  if (before?.checksTotal && after?.checksTotal && after.checksPassed < before.checksPassed) regressions.push('geçen işlev denetimi sayısı azaldı');
  return { table: lines.join('\n'), regressions };
}
