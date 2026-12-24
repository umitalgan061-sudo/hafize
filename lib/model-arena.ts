/**
 * LLM Colosseum-inspired model arena for Hafize's existing synthetic Model Lab.
 *
 * Ratings are computed only from comparable, completed synthetic probes. They
 * are task-specific snapshots, not general intelligence scores and never feed
 * production model routing. Pairwise updates are applied as one simultaneous
 * round to avoid iteration-order bias.
 */
export type ArenaDimensionId =
  | 'chat' | 'turkish' | 'reasoning' | 'coding' | 'tools'
  | 'deep-language' | 'deep-reasoning' | 'deep-coding' | 'tool-followup';

export interface ArenaRating {
  readonly model: string;
  readonly rating: number;
  readonly matches: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
}

export interface ArenaDimension {
  readonly id: ArenaDimensionId;
  readonly label: string;
  readonly participants: number;
  readonly matches: number;
  readonly ratings: readonly ArenaRating[];
}

type RecordValue = Record<string, unknown>;
type Observation = { model: string; value: boolean; testedAt: number };

const START_RATING = 1000;
const K_FACTOR = 24;
const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,150}$/;

const BASE_DIMENSIONS = [
  ['chat', 'Sohbet', 'chat'],
  ['turkish', 'Türkçe', 'turkish'],
  ['reasoning', 'Akıl yürütme', 'reasoning'],
  ['coding', 'Kodlama', 'coding']
] as const;

function record(value: unknown): RecordValue | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : null;
}

function observationsFor(
  rows: readonly unknown[],
  field: string,
  requireToolEvidence = false
): Observation[] {
  const out: Observation[] = [];
  const seen = new Set<string>();
  for (const input of rows.slice(0, 30)) {
    const row = record(input);
    if (!row || typeof row.model !== 'string' || !MODEL_ID.test(row.model) ||
        seen.has(row.model) || row.status !== 'passed' ||
        typeof row[field] !== 'boolean' ||
        typeof row.testedAt !== 'string' || !Number.isFinite(Date.parse(row.testedAt))) continue;
    if (requireToolEvidence && row.toolProbeStatus !== 'passed' && row.toolProbeStatus !== 'invalid_response') continue;
    seen.add(row.model);
    out.push({ model: row.model, value: row[field] as boolean, testedAt: Date.parse(row.testedAt) });
  }
  return out.sort((a, b) => a.model.localeCompare(b.model));
}

function deepObservationsFor(
  rows: readonly unknown[],
  field: string,
  base: readonly unknown[],
  requireTools = false
): Observation[] {
  const baseTools = new Set(observationsFor(base, 'tools', true).filter(row => row.value).map(row => row.model));
  const out: Observation[] = [];
  const seen = new Set<string>();
  for (const input of rows.slice(0, 30)) {
    const row = record(input);
    if (!row || typeof row.model !== 'string' || !MODEL_ID.test(row.model) ||
        seen.has(row.model) || row.status !== 'passed' ||
        typeof row[field] !== 'boolean' ||
        typeof row.testedAt !== 'string' || !Number.isFinite(Date.parse(row.testedAt)) ||
        (requireTools && !baseTools.has(row.model))) continue;
    seen.add(row.model);
    out.push({ model: row.model, value: row[field] as boolean, testedAt: Date.parse(row.testedAt) });
  }
  return out.sort((a, b) => a.model.localeCompare(b.model));
}

/** Build per-capability ELO snapshots from the latest measured Model Lab rows. */
export function modelArenaLeaderboard(
  results: readonly unknown[],
  deepResults: readonly unknown[] = []
): { readonly methodology: string; readonly dimensions: readonly ArenaDimension[] } {
  const base = Array.isArray(results) ? results : [];
  const deep = Array.isArray(deepResults) ? deepResults : [];
  const dimensions: Array<{ id: ArenaDimensionId; label: string; observations: Observation[] }> = [];

  for (const [id, label, field] of BASE_DIMENSIONS) {
    dimensions.push({ id, label, observations: observationsFor(base, field) });
  }
  dimensions.push({ id: 'tools', label: 'Araç çağırma', observations: observationsFor(base, 'tools', true) });

  for (const [id, label, field, needsTools] of [
    ['deep-language', 'Derin Türkçe', 'language', false],
    ['deep-reasoning', 'Derin akıl yürütme', 'reasoning', false],
    ['deep-coding', 'Derin kodlama', 'coding', false],
    ['tool-followup', 'Araç sonrası takip', 'toolFollowup', true]
  ] as const) {
    dimensions.push({ id, label, observations: deepObservationsFor(deep, field, base, needsTools) });
  }

  const measured = dimensions.flatMap(dimension => {
    const rows = dimension.observations;
    if (rows.length < 2) return [];
    const totals = new Map(rows.map(row => [row.model, {
      rating: START_RATING, matches: 0, wins: 0, losses: 0, draws: 0, delta: 0
    }]));

    // One simultaneous round: use the same pre-round rating for all expected scores.
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const left = rows[i]!;
        const right = rows[j]!;
        const a = totals.get(left.model)!;
        const b = totals.get(right.model)!;
        const expectedA = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
        const scoreA = left.value === right.value ? 0.5 : left.value ? 1 : 0;
        const delta = K_FACTOR * (scoreA - expectedA);
        a.delta += delta;
        b.delta -= delta;
        a.matches++;
        b.matches++;
        if (scoreA === 1) { a.wins++; b.losses++; }
        else if (scoreA === 0) { a.losses++; b.wins++; }
        else { a.draws++; b.draws++; }
      }
    }

    const ratings = [...totals].map(([model, value]) => ({
      model,
      rating: Math.round((value.rating + value.delta) * 10) / 10,
      matches: value.matches,
      wins: value.wins,
      losses: value.losses,
      draws: value.draws
    })).sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.model.localeCompare(b.model));

    return [{
      id: dimension.id,
      label: dimension.label,
      participants: rows.length,
      matches: rows.length * (rows.length - 1) / 2,
      ratings
    }];
  });

  return {
    methodology: 'ELO 1000 başlangıç / K=24; yalnız aynı sentetik testte ölçülmüş ve başarılı probe kayıtları karşılaştırılır. Bu tablo genel zekâ puanı değildir; model yönlendirmesini değiştirmez.',
    dimensions: measured
  };
}
