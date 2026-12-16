// Scores the Turkish intent sets offline: deterministic, no model call, no quota.
// Usage: node scripts/intent-score.mjs [set ...]   (default: every set in evals/intent/splits.json)
import { readFileSync } from 'node:fs';
import { understandRequest } from '../lib/request-understanding.ts';

const dir = new URL('../evals/intent/', import.meta.url);
const splits = JSON.parse(readFileSync(new URL('splits.json', dir), 'utf8'));
const names = process.argv.slice(2).length ? process.argv.slice(2) : [...new Set([...splits.train, ...splits.dev, ...splits.test])];

export function check(c) {
  const r = understandRequest(c.text, { history: c.history, availableTools: c.tools, decisions: c.decisions }); const e = c.expect; const bad = [];
  if (e.intents) {
    const single = e.intents.length === 1 && !e.exact;
    if (single ? r.primary !== e.intents[0] : !e.intents.every((i) => r.intents.includes(i))) bad.push('intents ' + r.intents.join(','));
    if (e.exact && r.intents.length !== e.intents.length) bad.push('extra ' + r.intents.join(','));
  }
  for (const key of ['references', 'clarify', 'preference', 'mode']) if (key in e && r[key] !== e[key]) bad.push(key + '=' + String(r[key]));
  if ('conflict' in e && JSON.stringify(r.conflicts) !== JSON.stringify(e.conflict ? [e.conflict] : [])) bad.push('conflicts=' + r.conflicts.join(','));
  if ('unavailable' in e && JSON.stringify([...r.unavailable].sort()) !== JSON.stringify([...e.unavailable].sort())) bad.push('unavailable=' + r.unavailable.join(','));
  return bad;
}

let total = 0, passed = 0;
for (const name of names) {
  const set = JSON.parse(readFileSync(new URL(name + '.json', dir), 'utf8')).cases;
  const per = new Map(); const misses = [];
  for (const c of set) { const bad = check(c); const row = per.get(c.category) ?? { n: 0, ok: 0 }; row.n++; if (bad.length) misses.push(`  ${c.id}: "${c.text}" -> ${bad.join('; ')}`); else row.ok++; per.set(c.category, row); }
  const ok = set.length - misses.length; total += set.length; passed += ok;
  const role = Object.entries(splits).filter(([k, v]) => Array.isArray(v) && v.includes(name) && k !== 'regression').map(([k]) => k).join('/');
  console.log(`${name} [${role}] ${ok}/${set.length} (${(100 * ok / set.length).toFixed(1)} %)  ` + [...per].map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(', '));
  if (process.env.SHOW_MISSES !== '0') for (const m of misses) console.log(m);
}
console.log(`total ${passed}/${total}`);
