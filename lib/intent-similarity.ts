// Similarity of a request to known, labelled requests: the free fallback of request-understanding.ts
// when no rule finds a tool request. Each request becomes rough Turkish word roots (the same roots the
// memory search uses), weighted by how rare they are; the nearest known requests vote. Deterministic,
// no model call, no quota. The known requests come only from the training sets (lib/intent-prototypes.json).

import { searchTokens } from './memory-backend.ts';
import type { Intent } from './intent-classifier.ts';
import bank from './intent-prototypes.json' with { type: 'json' };

type Row = { readonly tokens: ReadonlySet<string>; readonly intent: Intent };
const rows: Row[] = (bank.rows as Array<[string, Intent]>).map(([text, intent]) => ({ tokens: new Set(rootTokens(text)), intent }));
const documentFrequency = new Map<string, number>();
for (const row of rows) for (const token of row.tokens) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
const idf = (token: string) => Math.log(1 + rows.length / (1 + (documentFrequency.get(token) ?? 0)));

function rootTokens(text: string): string[] {
  // Roots only: the 6-letter cuts and the r: roots; numbers carry no intent.
  return searchTokens(text).filter((token) => !/^\d+$/.test(token));
}

/** Weighted overlap of two token sets, 0..1. */
function similarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let shared = 0, total = 0;
  for (const token of new Set([...a, ...b])) { const weight = idf(token); total += weight; if (a.has(token) && b.has(token)) shared += weight; }
  return total ? shared / total : 0;
}

export const SIMILARITY_LIMITS = Object.freeze({ neighbours: 3, minimum: 0.3, margin: 0.08 });

/**
 * The intent most similar known requests share, or null when none is close enough or two intents are
 * about as close. Null is the common case: this only catches paraphrases of requests Hafize knows.
 */
export function similarIntent(text: string): { intent: Intent; score: number } | null {
  const tokens = new Set(rootTokens(text));
  if (tokens.size < 2) return null;
  const scored = rows.map((row) => ({ intent: row.intent, score: similarity(tokens, row.tokens) })).sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < SIMILARITY_LIMITS.minimum) return null;
  const votes = new Map<Intent, number>();
  for (const row of scored.slice(0, SIMILARITY_LIMITS.neighbours)) votes.set(row.intent, (votes.get(row.intent) ?? 0) + row.score);
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  const [winner, second] = ranked;
  if (!winner || (second && winner[1] - second[1] < SIMILARITY_LIMITS.margin)) return null;
  const rival = scored.find((row) => row.intent !== winner[0]);
  if (rival && best.intent !== winner[0]) return null;
  if (rival && best.score - rival.score < SIMILARITY_LIMITS.margin) return null;
  return { intent: winner[0], score: Math.round(best.score * 100) / 100 };
}
