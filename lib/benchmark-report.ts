/**
 * Benchmark 2.0 for the admin center. Two kinds of evidence, never merged into one score:
 * - the release benchmark (evals/benchmark/results, written by scripts/intelligence-benchmark.mjs):
 *   deterministic, simulation and capped real-model tiers per ability area;
 * - real use: live telemetry of this server's own agent turns, per detected intent.
 * Nothing here is estimated: an area or tier without a measurement says so.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

/** A failure's kind from its message alone. Used to count error types, never to hide one. */
export function failureKind(message: unknown): 'timeout' | 'assertion' | 'exception' | 'no_result' {
  const text = String(message ?? '');
  if (!text) return 'no_result';
  if (/timed? ?out|Timeout|ETIMEDOUT/i.test(text)) return 'timeout';
  if (/AssertionError|expected .* to |toBe|toEqual|toMatch|toContain|toThrow/i.test(text)) return 'assertion';
  return 'exception';
}

type Json = Record<string, unknown>;
type TierView = { status: 'measured'; passed: number; failed: number; ms: number | null; modelCalls: number | null; errors: Record<string, number> } | { status: 'not_measured'; reason?: string };

function tier(value: unknown): TierView {
  if (!value || typeof value !== 'object') return { status: 'not_measured' };
  if (Array.isArray(value)) {
    const measured = value.filter((row: Json) => Number.isFinite(Number(row.total)));
    if (!measured.length) return { status: 'not_measured' };
    const passed = measured.reduce((sum, row: Json) => sum + Number(row.passed), 0);
    const total = measured.reduce((sum, row: Json) => sum + Number(row.total), 0);
    const ms = measured.every((row: Json) => Number.isFinite(Number(row.ms))) ? measured.reduce((sum, row: Json) => sum + Number(row.ms), 0) : null;
    return { status: 'measured', passed, failed: total - passed, ms, modelCalls: measured.reduce((sum, row: Json) => sum + Number(row.modelCases ?? row.total), 0), errors: {} };
  }
  const row = value as Json;
  if (!Number.isFinite(Number(row.passed))) return { status: 'not_measured', ...(typeof row.reason === 'string' ? { reason: row.reason } : {}) };
  return { status: 'measured', passed: Number(row.passed), failed: Number(row.failed ?? 0), ms: Number.isFinite(Number(row.ms)) ? Number(row.ms) : null, modelCalls: Number.isFinite(Number(row.modelCalls)) ? Number(row.modelCalls) : null, errors: (row.errors && typeof row.errors === 'object' ? row.errors : {}) as Record<string, number> };
}

/** The newest stored release benchmark, area by area, and the regressions it found against the one before. */
export function latestBenchmark(resultsDir: string) {
  if (!existsSync(resultsDir)) return { available: false as const };
  const files = readdirSync(resultsDir).filter(name => /^\d{4}-\d{2}-\d{2}-[0-9a-f]+\.json$/.test(name)).sort();
  const file = files.at(-1);
  if (!file) return { available: false as const };
  const result = JSON.parse(readFileSync(join(resultsDir, file), 'utf8')) as Json;
  const areas = (Array.isArray(result.areas) ? result.areas : []) as Json[];
  return {
    available: true as const,
    file, version: Number(result.version) || 1, commit: String(result.commit || ''), at: String(result.at || ''),
    history: files.length,
    realModelTier: result.tiers && typeof result.tiers === 'object' ? (result.tiers as Json).realModel ?? null : null,
    regressions: Array.isArray((result.comparedWith as Json | undefined)?.regressions) ? (result.comparedWith as Json).regressions as string[] : [],
    comparedWith: (result.comparedWith as Json | undefined)?.file ?? null,
    areas: areas.map(area => ({
      id: String(area.id), name: String(area.name),
      deterministic: tier(area.deterministic),
      simulation: tier(area.simulation),
      realModel: tier(area.realModel),
      acceptance: Array.isArray((area.acceptance as Json | undefined)?.items) ? ((area.acceptance as Json).items as string[]).length : 0
    }))
  };
}

const percentile = (sorted: readonly number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! : null;

/** Real use: this server's own agent turns per detected intent, from telemetry. No text, no owner. */
export function realUserStats(db: DatabaseSync, { windowMs = 7 * 24 * 60 * 60 * 1000, now = Date.now() }: { readonly windowMs?: number; readonly now?: number } = {}) {
  const rows = db.prepare("SELECT status, end_ms - start_ms AS duration, attributes FROM spans WHERE start_ms >= ? AND attributes LIKE '%\"intent.name\"%'").all(now - windowMs) as Array<{ status: string; duration: number; attributes: string }>;
  const groups = new Map<string, { turns: number; resolved: number; toolFailures: number; uncertain: number; budgetFull: number; durations: number[] }>();
  for (const row of rows) {
    let attrs: Json = {};
    try { attrs = JSON.parse(row.attributes) as Json; } catch { continue; }
    const intent = typeof attrs['intent.name'] === 'string' ? attrs['intent.name'] : 'unknown';
    const group = groups.get(intent) ?? { turns: 0, resolved: 0, toolFailures: 0, uncertain: 0, budgetFull: 0, durations: [] };
    group.turns++;
    if (row.status !== 'error' && attrs['answer.unresolved'] !== true) group.resolved++;
    if (attrs['tools.failed'] === true) group.toolFailures++;
    if (attrs['intent.uncertain'] === true) group.uncertain++;
    if (Number(attrs['intent.round_limit']) > 0 && Number(attrs['intent.rounds_used']) >= Number(attrs['intent.round_limit'])) group.budgetFull++;
    group.durations.push(Math.max(0, Number(row.duration) || 0));
    groups.set(intent, group);
  }
  const intents = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([intent, group]) => {
    const sorted = [...group.durations].sort((a, b) => a - b);
    return { intent, turns: group.turns, resolved: group.resolved, toolFailures: group.toolFailures, uncertain: group.uncertain, budgetFull: group.budgetFull, p50Ms: percentile(sorted, 0.5), p95Ms: percentile(sorted, 0.95) };
  });
  return { windowMs, turns: rows.length, intents };
}
