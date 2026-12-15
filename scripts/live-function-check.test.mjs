import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLiveFunctions, runLiveFunctionCheck } from './live-function-check.mjs';

const home = { status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="tr">' };
const health = { status: 200, json: { status: 'ok', readiness: { state: 'ready' }, detail: 'owner_only' } };

test('passes when home, public health and the auth wall all behave', () => {
  const v = evaluateLiveFunctions({ home, health, privateApi: { status: 401, json: { error: 'AUTH_REQUIRED' } } });
  assert.equal(v.ok, true); assert.equal(v.passed.length, 3); assert.deepEqual(v.warnings, []);
});
test('fails if a private API answers an anonymous caller', () => {
  const v = evaluateLiveFunctions({ home, health, privateApi: { status: 200, json: {} } });
  assert.equal(v.ok, false); assert.match(v.failures[0], /erişim denetimi/);
});
test('fails if the public health view leaks owner detail', () => {
  const v = evaluateLiveFunctions({ home, health: { status: 200, json: { status: 'ok', models: ['x'] } }, privateApi: { status: 401 } });
  assert.equal(v.ok, false); assert.match(v.failures[0], /sahibe ait/);
});
test('treats a known account-store outage as a warning, never as open access', () => {
  const v = evaluateLiveFunctions({ home, health, privateApi: { status: 503, json: { error: 'ACCOUNT_SESSION_UNAVAILABLE' } } });
  assert.equal(v.ok, true); assert.equal(v.warnings.length, 1);
  assert.equal(evaluateLiveFunctions({ home, health, privateApi: { status: 503, json: { error: 'OTHER' } } }).ok, false);
});
test('fails when the home page is not HTML or the network is down', () => {
  assert.equal(evaluateLiveFunctions({ home: { status: 200, contentType: 'application/json', body: '{}' }, health, privateApi: { status: 401 } }).ok, false);
  assert.equal(evaluateLiveFunctions({ home: { status: 0 }, health: { status: 0 }, privateApi: { status: 0 } }).failures.length, 3);
});
test('only sends anonymous GETs with no credentials', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, init }); const path = new URL(url).pathname;
    if (path === '/') return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
    if (path === '/api/health') return Response.json(health.json);
    return Response.json({ error: 'AUTH_REQUIRED' }, { status: 401 }); };
  const v = await runLiveFunctionCheck('https://example.invalid', fetchImpl);
  assert.equal(v.ok, true); assert.equal(seen.length, 3);
  for (const { init } of seen) { assert.equal(init.method, undefined); assert.equal(init.body, undefined); assert.equal(init.headers.cookie, undefined); assert.equal(init.headers.authorization, undefined); }
});

test('measures response time with anonymous GETs and reports failures without timing them', async () => {
  const { measureLiveLatency, latencyLine } = await import('./live-function-check.mjs');
  let clock = 0; const seen = [];
  const delays = { '/': [300, 120, 100, 140], '/api/health/live': [50, 40, 0, 60] };
  const fetchImpl = async (url, init) => { seen.push(init); const path = new URL(url).pathname; clock += delays[path].shift();
    if (path === '/api/health/live' && delays[path].length === 1) throw new Error('reset');
    return new Response('ok'); };
  const m = await measureLiveLatency('https://example.invalid', { fetchImpl, now: () => clock });
  assert.deepEqual(m.home, { median: 130, max: 300, samples: 4, failed: 0 });
  assert.deepEqual(m.health, { median: 50, max: 60, samples: 3, failed: 1 });
  for (const init of seen) { assert.equal(init.method, undefined); assert.equal(init.body, undefined); assert.equal(init.headers, undefined); }
  assert.equal(latencyLine(m), 'Ölçüm (GitHub sunucusundan, 4 deneme): ana sayfa ortanca 130 ms, en yavaş 300 ms; sağlık ortanca 50 ms, en yavaş 60 ms (1 istek başarısız).');
  assert.match(latencyLine({ home: { median: null, samples: 0 }, health: null }), /ana sayfa ölçülemedi; sağlık ölçülemedi/);
});

test('live state line names whether the encrypted copy was really read on the server', async () => {
  const { liveStateLine, settledLiveHealth } = await import('./live-function-check.mjs');
  assert.equal(liveStateLine({ uptimeSeconds: 90, backup: 'ok', backupProof: 'restored' }), "Canlı durum: çalışma süresi 2 dk, şifreli yedek çalışıyor; son kopya açılışta Render'da çözülüp birleştirildi.");
  assert.equal(liveStateLine({ uptimeSeconds: 0, backup: 'pending', backupProof: 'none' }), 'Canlı durum: çalışma süresi 0 dk, şifreli yedek ilk kontrol bekleniyor.');
  assert.match(liveStateLine({ backup: 'ok', backupProof: 'verified' }), /geri okunup gönderilenle aynı/);
  assert.match(liveStateLine({ backup: 'error', backupProof: 'problem' }), /okunamadı veya eşleşmedi/);
  assert.equal(liveStateLine({ backup: 'ok', backupProof: '<script>' }), 'Canlı durum: çalışma süresi bilinmiyor, şifreli yedek çalışıyor.');
  assert.equal(liveStateLine({ uptimeSeconds: 60, startupMs: 4200, memoryMb: 182, backup: 'ok' }), 'Canlı durum: çalışma süresi 1 dk, açılış 4,2 sn, bellek 182 MB / 512 MB, şifreli yedek çalışıyor.');
  assert.equal(liveStateLine({ uptimeSeconds: 60, startupMs: null, memoryMb: 470, backup: 'ok' }), 'Canlı durum: çalışma süresi 1 dk, bellek 470 MB / 512 MB (sınıra yakın), şifreli yedek çalışıyor.');
  assert.equal(liveStateLine({ uptimeSeconds: 60, startupMs: '9', memoryMb: 1.5, backup: 'ok' }), 'Canlı durum: çalışma süresi 1 dk, şifreli yedek çalışıyor.');
  const answers = [{ backup: 'pending', backupProof: 'none' }, { backup: 'ok', backupProof: 'none' }, { backup: 'ok', backupProof: 'restored' }];
  let clock = 0;
  const fetchImpl = async () => ({ ok: true, json: async () => answers.shift() });
  const settled = await settledLiveHealth('https://x', { fetchImpl, sleep: async (ms) => { clock += ms; }, now: () => clock });
  assert.equal(settled.backupProof, 'restored');
  clock = 0;
  const stuck = await settledLiveHealth('https://x', { fetchImpl: async () => ({ ok: true, json: async () => ({ backup: 'pending' }) }), waitMs: 20_000, sleep: async (ms) => { clock += ms; }, now: () => clock });
  assert.equal(stuck.backup, 'pending');
});
