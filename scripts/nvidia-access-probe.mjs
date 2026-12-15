// Checks which of Hafize's routed NVIDIA models the configured key can call, within the free quota:
// one model list request and at most eight one-shot chat calls, two seconds apart.
// The key comes only from the environment and is never printed; model output is not printed either.
import { appendFileSync } from 'node:fs';
import { DEFAULT_MODEL_CHAIN } from '../lib/model-router.ts';
import { GAP_MS, classify, probeBody, probeTargets, table } from './nvidia-access-probe-plan.mjs';

const key = process.env.NVIDIA_API_KEY || '';
const keyName = process.env.NVIDIA_KEY_NAME || 'NVIDIA_API_KEY';
const base = (process.env.NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
const out = (line) => { console.log(line); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n'); };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

if (!key) { out(`::notice::${keyName} tanımlı değil; ölçüm yapılmadı.`); process.exit(0); }
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

let listed = new Set();
try {
  const response = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(30_000) });
  if (response.ok) listed = new Set(((await response.json()).data || []).map((model) => model.id));
  else out(`::warning::Model listesi alınamadı: HTTP ${response.status}.`);
} catch { out('::warning::Model listesi alınamadı: ağ hatası.'); }

const extra = String(process.env.HAFIZE_MODEL_CHAIN || '').split(',');
const rows = [];
for (const model of probeTargets(DEFAULT_MODEL_CHAIN, extra)) {
  const started = Date.now();
  let status = 0;
  let body = null;
  try {
    const response = await fetch(`${base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(probeBody(model)), signal: AbortSignal.timeout(45_000) });
    status = response.status;
    body = response.ok ? await response.json().catch(() => null) : (await response.body?.cancel().catch(() => {}), null);
  } catch { status = 0; }
  rows.push([model, classify(status, body, Date.now() - started, listed.has(model))]);
  await sleep(GAP_MS);
}

const reachable = rows.filter(([, row]) => row.verdict === 'erişilebilir').length;
out(`## NVIDIA model erişimi (${new Date().toISOString().slice(0, 16)} UTC, anahtar: ${keyName})`);
out(`Listede ${listed.size} model var. Hafize'nin yönlendirdiği ${rows.length} modelden ${reachable} tanesi bu anahtarla yanıt verdi.`);
out('');
out(table(rows));
