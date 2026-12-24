import { describe, expect, it } from 'vitest';
import { modelArenaLeaderboard } from './model-arena.ts';

const at = '2026-12-24T08:00:00.000Z';
const row = (model: string, values: Record<string, boolean>, extra: Record<string, unknown> = {}) => ({
  model, status: 'passed', testedAt: at, ...values, toolProbeStatus: 'passed', ...extra
});

describe('Model Arena ELO', () => {
  it('ranks paired completed probes per capability without mixing task dimensions', () => {
    const results = [
      row('nvidia/alpha', { chat: true, turkish: true, reasoning: true, coding: false, tools: true }),
      row('nvidia/beta', { chat: true, turkish: false, reasoning: false, coding: true, tools: false }),
      row('nvidia/gamma', { chat: false, turkish: false, reasoning: true, coding: true, tools: true })
    ];
    const arena = modelArenaLeaderboard(results);
    const byId = Object.fromEntries(arena.dimensions.map(d => [d.id, d]));
    expect(byId.chat?.ratings).toEqual([
      { model: 'nvidia/alpha', rating: 1000, matches: 2, wins: 1, losses: 1, draws: 0 },
      { model: 'nvidia/beta', rating: 1000, matches: 2, wins: 1, losses: 1, draws: 0 },
      { model: 'nvidia/gamma', rating: 1000, matches: 2, wins: 1, losses: 1, draws: 0 }
    ]);
    expect(byId.turkish?.ratings[0]).toMatchObject({ model: 'nvidia/alpha', rating: 1024, wins: 2, losses: 0 });
    expect(byId.coding?.ratings[0]).toMatchObject({ model: 'nvidia/beta', rating: 1012, wins: 1, losses: 0 });
    expect(byId.coding?.ratings[1]).toMatchObject({ model: 'nvidia/gamma', rating: 1012, wins: 1, losses: 0 });
    expect(arena.methodology).toContain('genel zekâ puanı değildir');
  });

  it('records draws and keeps all-tie ratings at the starting value', () => {
    const arena = modelArenaLeaderboard([
      row('nvidia/alpha', { chat: true }),
      row('nvidia/beta', { chat: true })
    ]);
    expect(arena.dimensions[0]).toMatchObject({
      id: 'chat', participants: 2, matches: 1,
      ratings: [
        { model: 'nvidia/alpha', rating: 1000, wins: 0, losses: 0, draws: 1 },
        { model: 'nvidia/beta', rating: 1000, wins: 0, losses: 0, draws: 1 }
      ]
    });
  });

  it('does not turn unavailable or invalid API calls into losses', () => {
    const arena = modelArenaLeaderboard([
      row('nvidia/alpha', { chat: true }),
      { ...row('nvidia/beta', { chat: false }), status: 'quota' },
      { ...row('nvidia/gamma', { chat: false }), status: 'timeout' }
    ]);
    expect(arena.dimensions).toEqual([]);
  });

  it('uses tool and follow-up results only when they were actually measured', () => {
    const results = [
      row('nvidia/alpha', { chat: true, tools: true }),
      row('nvidia/beta', { chat: true, tools: false }, { toolProbeStatus: 'not_run' })
    ];
    const deep = [
      { model: 'nvidia/alpha', status: 'passed', testedAt: at, language: true, reasoning: true, coding: true, toolFollowup: true },
      { model: 'nvidia/beta', status: 'passed', testedAt: at, language: false, reasoning: false, coding: false, toolFollowup: false }
    ];
    const arena = modelArenaLeaderboard(results, deep);
    expect(arena.dimensions.some(d => d.id === 'tools')).toBe(false);
    expect(arena.dimensions.find(d => d.id === 'tool-followup')).toMatchObject({ participants: 1 });
    expect(arena.dimensions.find(d => d.id === 'deep-language')?.ratings[0]).toMatchObject({ model: 'nvidia/alpha', rating: 1012 });
  });

  it('ignores malformed rows, duplicate model rows and unsupported model identifiers', () => {
    const arena = modelArenaLeaderboard([
      row('nvidia/alpha', { chat: true }),
      row('nvidia/alpha', { chat: false }),
      row('not a model id', { chat: false }),
      { model: 'nvidia/beta', status: 'passed', testedAt: 'bad', chat: false }
    ]);
    expect(arena.dimensions).toEqual([]);
  });

  it('does not create a leaderboard when fewer than two comparable models exist', () => {
    expect(modelArenaLeaderboard([row('nvidia/alpha', { chat: true })]).dimensions).toEqual([]);
  });
});
