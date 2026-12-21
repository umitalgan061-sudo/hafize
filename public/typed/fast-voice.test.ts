import { describe, expect, it, vi } from 'vitest';
import { FAST_VOICE_ID, FAST_VOICE_KEY, createFastVoice, isSlowVoice, readFastVoice, voiceForChunk, writeFastVoice } from './fast-voice.ts';
import { NIM_TTS_VOICE } from './nim-voice.ts';

const memoryStorage = () => { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } }; };
const piper = 'piper:tr_TR-fettah-medium';

describe('quick voice for voice chat', () => {
  it('is on until the person turns it off', () => {
    const storage = memoryStorage();
    expect(readFastVoice(storage)).toBe(true);
    writeFastVoice(storage, false);
    expect(storage.getItem(FAST_VOICE_KEY)).toBe('0');
    expect(readFastVoice(storage)).toBe(false);
    expect(readFastVoice(null)).toBe(true);
  });

  it('treats the server voice and large downloaded voices as slow, never the device voice or Zerre itself', () => {
    expect(isSlowVoice(NIM_TTS_VOICE)).toBe(true);
    expect(isSlowVoice(piper)).toBe(true);
    expect(isSlowVoice(FAST_VOICE_ID)).toBe(false);
    expect(isSlowVoice(null)).toBe(false);
    expect(isSlowVoice('com.apple.voice.compact.tr-TR.Yelda')).toBe(false);
  });

  it('switches only voice chat replies, and only once Zerre is on the device', () => {
    const base = { chosen: piper, origin: 'voice-mode', explicit: false, enabled: true, ready: true };
    expect(voiceForChunk(base)).toBe(FAST_VOICE_ID);
    expect(voiceForChunk({ ...base, chosen: NIM_TTS_VOICE })).toBe(FAST_VOICE_ID);
    expect(voiceForChunk({ ...base, ready: false })).toBe(piper);
    expect(voiceForChunk({ ...base, enabled: false })).toBe(piper);
    expect(voiceForChunk({ ...base, origin: 'request' })).toBe(piper);
    expect(voiceForChunk({ ...base, origin: 'auto' })).toBe(piper);
    // A preview in Settings asks for one voice by name; it must play that voice.
    expect(voiceForChunk({ ...base, explicit: true })).toBe(piper);
    expect(voiceForChunk({ ...base, chosen: null })).toBe(null);
  });

  it('downloads Zerre once, in the background, when a slow voice is chosen', async () => {
    const download = vi.fn(async (progress: (value: number) => void) => { progress(0.5); });
    const states: string[] = [];
    const fast = createFastVoice({ isReady: async () => false, download, canStore: () => true }, (state) => states.push(state));
    expect(await fast.ensure(true, null)).toBe(false);
    expect(await fast.ensure(false, piper)).toBe(false);
    expect(download).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([fast.ensure(true, piper), fast.ensure(true, piper)]);
    expect(first && second).toBe(true);
    expect(download).toHaveBeenCalledTimes(1);
    expect(fast.isReady()).toBe(true);
    expect(states).toEqual(['downloading', 'downloading', 'ready']);
    expect(await fast.ensure(true, piper)).toBe(true);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('uses a voice already on the device without downloading', async () => {
    const download = vi.fn(async () => undefined);
    const fast = createFastVoice({ isReady: async () => true, download, canStore: () => true });
    expect(await fast.ensure(true, NIM_TTS_VOICE)).toBe(true);
    expect(download).not.toHaveBeenCalled();
  });

  it('gives up after two failed downloads and keeps the chosen voice', async () => {
    const download = vi.fn(async () => { throw new Error('NETWORK'); });
    const fast = createFastVoice({ isReady: async () => false, download, canStore: () => true });
    expect(await fast.ensure(true, piper)).toBe(false);
    expect(await fast.ensure(true, piper)).toBe(false);
    expect(await fast.ensure(true, piper)).toBe(false);
    expect(download).toHaveBeenCalledTimes(2);
    expect(fast.state()).toBe('failed');
  });

  it('does not download where the browser cannot keep it', async () => {
    const download = vi.fn(async () => undefined);
    const fast = createFastVoice({ isReady: async () => false, download, canStore: () => false });
    expect(await fast.ensure(true, piper)).toBe(false);
    expect(download).not.toHaveBeenCalled();
  });

  it('notices when the voice was removed', async () => {
    let present = true;
    const fast = createFastVoice({ isReady: async () => present, download: async () => undefined, canStore: () => false });
    expect(await fast.check()).toBe(true);
    present = false;
    expect(await fast.recheck()).toBe(false);
    expect(fast.isReady()).toBe(false);
  });
});
