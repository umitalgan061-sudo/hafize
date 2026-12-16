// Builds lib/intent-prototypes.json from the TRAINING sets in evals/intent/splits.json only, so the
// similarity fallback never sees a development or test case. Run after a training set changes;
// lib/intent-similarity.test.ts fails when the file is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../evals/intent/', import.meta.url);
const splits = JSON.parse(readFileSync(new URL('splits.json', dir), 'utf8'));
const TOOL = new Set(['image', 'develop', 'memory', 'schedule', 'device', 'browse', 'email', 'weather', 'research']);
export function prototypes() {
  const rows = [];
  for (const name of splits.train) for (const c of JSON.parse(readFileSync(new URL(name + '.json', dir), 'utf8')).cases) {
    const intents = c.expect?.intents;
    if (!Array.isArray(intents) || intents.length !== 1 || !TOOL.has(intents[0]) || c.history?.length || c.expect.preference) continue;
    rows.push([c.text, intents[0]]);
  }
  return { description: 'Eğitim kümelerinden üretilir (scripts/build-intent-prototypes.mjs). Elle düzenlenmez.', sources: splits.train, rows };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL('../lib/intent-prototypes.json', import.meta.url), JSON.stringify(prototypes(), null, 1) + '\n');
  console.log('rows', prototypes().rows.length);
}
