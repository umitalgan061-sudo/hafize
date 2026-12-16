import { describe, expect, it } from 'vitest';
import { VOICE_LOOKS, VOICE_LOOK_KEY, buildBust, normalizeVoiceLook, readVoiceLook } from './voice-figure.ts';

describe('voice chat look preference', () => {
  it('defaults to the orb (Görünüm 1) for missing, unknown or unreadable values', () => {
    expect(normalizeVoiceLook(null)).toBe('orb');
    expect(normalizeVoiceLook('sphere')).toBe('orb');
    expect(readVoiceLook(null)).toBe('orb');
    expect(readVoiceLook({ getItem: () => { throw new Error('private mode'); } })).toBe('orb');
  });
  it('reads the figure (Görünüm 2) from its own storage key', () => {
    const storage = { getItem: (key: string) => (key === VOICE_LOOK_KEY ? 'figure' : null) };
    expect(readVoiceLook(storage)).toBe('figure');
  });
  it('lists the orb first as Görünüm 1 and the figure as Görünüm 2', () => {
    expect(VOICE_LOOKS.map((look) => look.id)).toEqual(['orb', 'figure']);
    expect(VOICE_LOOKS[0]?.label).toMatch(/^Görünüm 1/);
    expect(VOICE_LOOKS[1]?.label).toMatch(/^Görünüm 2/);
  });
});

describe('particle bust', () => {
  it('places every grain inside the figure with a unit normal, the same way every time', () => {
    const a = buildBust(500);
    const b = buildBust(500);
    expect(a.pos).toEqual(b.pos);
    for (let i = 0; i < 500; i += 1) {
      const y = a.pos[i * 3 + 1] ?? NaN;
      expect(y).toBeGreaterThan(-1.1);
      expect(y).toBeLessThan(1.1);
      expect(Math.abs(a.pos[i * 3] ?? NaN)).toBeLessThanOrEqual(1.05);
      const length = Math.hypot(a.nor[i * 3] ?? 0, a.nor[i * 3 + 1] ?? 0, a.nor[i * 3 + 2] ?? 0);
      expect(length).toBeCloseTo(1, 3);
    }
  });
});
