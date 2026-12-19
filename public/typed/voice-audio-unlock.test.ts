import { afterEach, describe, expect, it, vi } from 'vitest';

class FakeAudio {
  static made: FakeAudio[] = [];
  src = ''; muted = true; volume = 0.2; playbackRate = 1; currentTime = 0; duration = 1;
  plays: string[] = [];
  onended: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor() { FakeAudio.made.push(this); }
  setAttribute() {}
  play() { this.plays.push(this.src); return Promise.resolve(); }
  pause() {}
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); FakeAudio.made = []; });

const load = async () => {
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (() => { let n = 0; return () => `blob:${++n}`; })(), revokeObjectURL() {} }));
  return import('./voice-library.ts');
};

describe('the shared audio element stays usable on iPhone after the microphone was used', () => {
  it('primes the idle element again on every touch, at full volume and unmuted', async () => {
    const { unlockAudio } = await load();
    unlockAudio(); unlockAudio();
    const audio = FakeAudio.made[0]!;
    expect(FakeAudio.made).toHaveLength(1);
    expect(audio.plays).toHaveLength(2);
    expect(audio.muted).toBe(false);
    expect(audio.volume).toBe(1);
  });
  it('does not touch the element while a reply is playing, and primes it again afterwards', async () => {
    const { unlockAudio, playWavChunk } = await load();
    unlockAudio();
    const audio = FakeAudio.made[0]!;
    audio.muted = true;
    const ended = vi.fn();
    const handle = playWavChunk(async () => new Uint8Array(64), 'Merhaba', { onend: ended });
    await vi.waitFor(() => expect(audio.plays).toHaveLength(2));
    expect(audio.muted).toBe(false);
    const playing = audio.src;
    unlockAudio();
    expect(audio.src).toBe(playing);
    expect(audio.plays).toHaveLength(2);
    audio.onended?.();
    expect(ended).toHaveBeenCalledOnce();
    unlockAudio();
    expect(audio.plays).toHaveLength(3);
    handle.stop();
  });
});
