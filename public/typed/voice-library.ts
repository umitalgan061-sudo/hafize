import { pack, downloadPack, deletePack, synthesizePack } from './supertonic-pack.ts';
import {okurPack,downloadOkur,deleteOkur,synthesizeOkur,okurDownloaded} from './okur-pack.ts';
import {zerrePack,downloadZerre,deleteZerre,synthesizeZerre,zerreDownloaded} from './zerre-pack.ts';
// Downloadable Piper voices: catalog, on-demand download into Cache Storage, synthesis in workers
// and playback. Nothing heavy loads until a Piper voice is actually used, and a voice is only
// ever downloaded when the user asks for it in Settings. Speech never leaves this browser.

// url/configUrl are set on community voices, which live outside the official repository and are
// pinned to one commit; source and license are shown so the user can see where a voice comes from.
export interface PiperVoice { key: string; name: string; lang: string; family: string; langName: string; country: string; quality: string; speakers: number; size: number; path: string; url?: string; configUrl?: string; source?: string; license?: string; }
export interface SpeakHandle { stop(): void; }
export interface SpeakCallbacks { onready?(): void; onstart?(): void; onword?(charIndex: number, charLength: number): void; onend?(): void; onerror?(error: Error): void; }

export const PIPER_PREFIX = 'piper:';
export const SPEAKER_KEY = 'hafize.voiceOutput.speaker.v1';
const CACHE_NAME = 'hafize-voices-v1';
const VOICE_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
const PHONEMIZER = '/vendor/piper-phonemize/';
const SAMPLES: Record<string, string> = {
  tr: 'Merhaba, ben Hafize. Sesim böyle duyuluyor.', en: 'Hello, I am Hafize. This is how I sound.', de: 'Hallo, ich bin Hafize. So klingt meine Stimme.',
  fr: 'Bonjour, je suis Hafize. Voici ma voix.', es: 'Hola, soy Hafize. Así suena mi voz.', it: 'Ciao, sono Hafize. Questa è la mia voce.',
  ru: 'Привет, я Хафизе. Так звучит мой голос.', ar: 'مرحبا، أنا حافظة. هكذا يبدو صوتي.', nl: 'Hallo, ik ben Hafize. Zo klinkt mijn stem.', pt: 'Olá, eu sou Hafize. Esta é a minha voz.', pl: 'Cześć, jestem Hafize. Tak brzmi mój głos.', uk: 'Привіт, я Хафізе. Так звучить мій голос.'
};

// ---- pure helpers ----------------------------------------------------------------------------
export const isPiperVoice = (id: unknown): id is string => typeof id === 'string' && id.startsWith(PIPER_PREFIX);
export const piperKey = (id: string) => id.slice(PIPER_PREFIX.length);
export const sampleFor = (family: string) => SAMPLES[family] || SAMPLES.en;
export const modelUrl = (voice: Pick<PiperVoice, 'path' | 'url'>) => voice.url ?? VOICE_BASE + voice.path;
export const configUrl = (voice: Pick<PiperVoice, 'path' | 'url' | 'configUrl'>) => voice.configUrl ?? `${modelUrl(voice)}.json`;

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

/** Turkish first, then by language and name. */
export function sortVoices(voices: readonly PiperVoice[]): PiperVoice[] {
  return [...voices].sort((a, b) => Number(b.family === 'tr') - Number(a.family === 'tr') || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
}

export function filterVoices(voices: readonly PiperVoice[], family: string, query: string): PiperVoice[] {
  const needle = query.trim().toLocaleLowerCase('tr-TR');
  return voices.filter((voice) => (!family || voice.family === family)
    && (!needle || `${voice.name} ${voice.langName} ${voice.country} ${voice.lang}`.toLocaleLowerCase('tr-TR').includes(needle)));
}

/** Word start offsets with their share of the spoken duration; Piper reports no word timing. */
export function wordTimeline(text: string): Array<{ index: number; length: number; at: number }> {
  const words = [...text.matchAll(/\S+/g)].map((match) => ({ index: match.index ?? 0, length: match[0].length }));
  const total = words.reduce((sum, word) => sum + word.length + 1, 0) || 1;
  let used = 0;
  return words.map((word) => { const at = used / total; used += word.length + 1; return { ...word, at }; });
}

/** Gain that brings the loudest sample to 0.9, without boosting near-silence into noise. */
export function normalizedGain(pcm: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 1) peak = Math.max(peak, Math.abs(pcm[i]));
  return peak < 0.01 ? 1 : Math.min(8, 0.9 / peak);
}

/** The phonemizer uses one global id table; older models know fewer ids and fail on the rest. */
export function keepKnownPhonemes(ids: readonly number[], map: Record<string, readonly number[]>): number[] {
  const known = new Set(Object.values(map).flat());
  return ids.filter((id) => known.has(id));
}

// ---- catalog and storage ---------------------------------------------------------------------
let catalog: Promise<PiperVoice[]> | null = null;
export function loadCatalog(): Promise<PiperVoice[]> {
  catalog ||= fetch('/piper-voices.json').then((response) => {
    if (!response.ok) throw new Error('CATALOG_UNAVAILABLE');
    return response.json();
  }).then((data) => sortVoices([...data.voices, pack, zerrePack, okurPack])).catch((error) => { catalog = null; throw error; });
  return catalog;
}

// Cache Storage needs a secure context (https or localhost). Elsewhere a voice lasts until reload.
const memory = new Map<string, ArrayBuffer>();
const openCache = async () => (typeof caches === 'undefined' ? null : caches.open(CACHE_NAME));
export const canStoreVoices = () => typeof caches !== 'undefined';

export async function isDownloaded(voice: Pick<PiperVoice, 'path' | 'url'>): Promise<boolean> {
  const url = modelUrl(voice);
  if (url===okurPack.url) return okurDownloaded();
  if (url===zerrePack.url) return zerreDownloaded();
  if (memory.has(url)) return true;
  const cache = await openCache();
  return Boolean(await cache?.match(url));
}

export async function downloadedKeys(voices: readonly PiperVoice[]): Promise<Set<string>> {
  const cache = await openCache().catch(()=>null);
  const stored = new Set((await cache?.keys().catch(()=>[]) ?? []).map((request) => request.url));
  const has=(url:string)=>stored.has(url)||memory.has(url);
  const owned = new Set(voices.filter(voice=>voice.key!==zerrePack.key&&voice.key!==okurPack.key&&has(modelUrl(voice))&&(voice.key===pack.key||has(configUrl(voice)))).map(voice=>voice.key));
  const [zerreReady,okurReady]=await Promise.all([
    voices.some(v=>v.key===zerrePack.key)?zerreDownloaded().catch(()=>false):false,
    voices.some(v=>v.key===okurPack.key)?okurDownloaded().catch(()=>false):false
  ]);
  if(zerreReady)owned.add(zerrePack.key);
  if(okurReady)owned.add(okurPack.key);
  return owned;
}

/** Frees the space of voices no longer offered (foreign languages downloaded before they were removed). */
export async function removeOtherVoices(voices: readonly PiperVoice[]): Promise<void> {
  const cache = await openCache();
  if (!cache || !voices.length) return;
  const keep = new Set(voices.flatMap((voice) => [modelUrl(voice), configUrl(voice)]));
  await Promise.all((await cache.keys()).filter((request) => !keep.has(request.url)).map((request) => cache.delete(request)));
}

async function readWithProgress(response: Response, onProgress: (received: number) => void): Promise<Blob> {
  if (!response.body) return response.blob();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(received);
  }
  return new Blob(chunks as BlobPart[]);
}

export async function downloadVoice(voice: PiperVoice, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const url = modelUrl(voice);
  const configAddress = configUrl(voice);
  if(voice.key===okurPack.key){if(!canStoreVoices())throw Error('VOICE_STORAGE_UNAVAILABLE');await downloadOkur(onProgress,signal);return;}
  if(voice.key===zerrePack.key){if(!canStoreVoices())throw Error('VOICE_STORAGE_UNAVAILABLE');await downloadZerre(onProgress,signal);return;}
  if (voice.key === pack.key) {
    if (!canStoreVoices()) throw Error('VOICE_STORAGE_UNAVAILABLE');
    await downloadPack(onProgress, signal);
    await (await openCache())!.put(url, new Response('ready'));
    return;
  }
  const [configResponse, modelResponse] = await Promise.all([fetch(configAddress, { signal }), fetch(url, { signal })]);
  if (!configResponse.ok || !modelResponse.ok) throw new Error('VOICE_DOWNLOAD_FAILED');
  const config = await configResponse.blob();
  const model = await readWithProgress(modelResponse, (received) => onProgress(Math.min(1, received / Math.max(1, voice.size))));
  // The catalog knows the exact size, so a cut-off download is never stored as a usable voice.
  if (model.size + config.size !== voice.size) throw new Error('VOICE_DOWNLOAD_INCOMPLETE');
  const cache = await openCache();
  if (cache) {
    await navigator.storage?.persist?.().catch(() => false);
    await cache.put(configAddress, new Response(config));
    await cache.put(url, new Response(model));
  } else {
    memory.set(configAddress, await config.arrayBuffer());
    memory.set(url, await model.arrayBuffer());
  }
}

export async function removeVoice(voice: Pick<PiperVoice, 'path' | 'url' | 'configUrl'>): Promise<void> {
  const url = modelUrl(voice);
  const configAddress = configUrl(voice);
  memory.delete(url);
  memory.delete(configAddress);
  const cache = await openCache();
  await cache?.delete(url);
  await cache?.delete(configAddress);
  loaded.delete(url);
  if (url === pack.url) await deletePack();
  if (url === zerrePack.url) await deleteZerre();
  if (url === okurPack.url) await deleteOkur();
  prepared.clear();
}

async function readStored(url: string): Promise<ArrayBuffer> {
  const held = memory.get(url);
  if (held) return held;
  const response = await (await openCache())?.match(url);
  if (!response) throw new Error('VOICE_NOT_DOWNLOADED');
  return response.arrayBuffer();
}

// ---- synthesis -------------------------------------------------------------------------------
let requestId = 0;
const waiting = new Map<number, { resolve(value: { pcm?: Float32Array }): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
let modelWorker: Worker | null = null;
// A worker that stops answering must not leave speech silently stuck: past these limits it is
// replaced and the caller gets an error, so voice-output can fall back to a browser voice.
const MODEL_TIMEOUT_MS: Record<string, number> = { init: 20_000, load: 60_000, run: 45_000 };
const PHONEMIZE_TIMEOUT_MS = 20_000;
function resetModelWorker(error: Error): void {
  modelWorker?.terminate();
  modelWorker = null;
  ready = null;
  loaded.clear();
  for (const entry of waiting.values()) { clearTimeout(entry.timer); entry.reject(error); }
  waiting.clear();
}
const callModel = (message: { type: string } & Record<string, unknown>, transfer: Transferable[] = []) => new Promise<{ pcm?: Float32Array }>((resolve, reject) => {
  if (!modelWorker) {
    modelWorker = new Worker('/typed-build/piper-worker.js', { type: 'module' });
    modelWorker.onmessage = ({ data }) => {
      const entry = waiting.get(data.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      waiting.delete(data.id);
      if (data.error) entry.reject(new Error(data.error)); else entry.resolve(data);
    };
    modelWorker.onerror = (event) => resetModelWorker(new Error(event.message || 'VOICE_WORKER_FAILED'));
  }
  const id = ++requestId;
  const timer = setTimeout(() => resetModelWorker(new Error('VOICE_TIMEOUT')), MODEL_TIMEOUT_MS[message.type] ?? 45_000);
  waiting.set(id, { resolve, reject, timer });
  modelWorker.postMessage({ id, ...message }, transfer);
});
let ready: Promise<unknown> | null = null;
const loaded = new Map<string, Promise<VoiceConfig>>();
type VoiceConfig = { audio: { sample_rate: number }; inference: { noise_scale: number; length_scale: number; noise_w: number }; num_speakers?: number; espeak: { voice: string }; phoneme_id_map: Record<string, number[]> };

const RUNNER_FILE = '/typed-build/vendor/ort/ort-wasm-simd-threaded.wasm';
let runnerWarm: Promise<void> | null = null;
function warmRunner(): Promise<void> {
  runnerWarm ||= fetch(RUNNER_FILE).then((response) => response.arrayBuffer()).then(() => undefined).catch(() => { runnerWarm = null; });
  return runnerWarm;
}

function ensureLoaded(voice: PiperVoice): Promise<VoiceConfig> {
  const url = modelUrl(voice);
  let entry = loaded.get(url);
  if (!entry) {
    ready ||= callModel({ type: 'init', wasmPaths: '/typed-build/vendor/ort/' });
    entry = (async () => {
      const [configBytes, model] = await Promise.all([readStored(configUrl(voice)), readStored(url)]);
      await ready;
      // The model runner fetches its 11 MB file by its own name, so it cannot be handed a stored copy. Read whole
      // here first, with no clock on it, it is in the browser's cache when the worker asks, and that costs no download.
      await warmRunner();
      // Memory-only voices must stay readable, so the worker gets a copy of those.
      await callModel({ type: 'load', key: voice.key, model: memory.has(url) ? model.slice(0) : model }, memory.has(url) ? [] : [model]);
      return JSON.parse(new TextDecoder().decode(configBytes)) as VoiceConfig;
    })();
    entry.catch(() => loaded.delete(url));
    loaded.set(url, entry);
  }
  return entry;
}

// ---- the engine's own files ------------------------------------------------------------------
// The phonemizer needs an 18 MB data file and the model runner an 11 MB one. A worker used to fetch them itself, under
// a clock that also covered the download: on a slow line the clock ran out first, the worker was thrown away with the
// download unfinished (so nothing was kept), and the next sentence started it all again. One afternoon of voice mode
// sent gigabytes that way and took every site of the project over its quota (2026-11-09). So the page fetches each
// file once, with no clock on it, keeps it in Cache Storage, and workers are given the stored copy.
// Bump the name when the files under /vendor/piper-phonemize change.
const ENGINE_CACHE = 'hafize-voice-engine-v1';
const ENGINE_TYPES: Record<string, string> = { wasm: 'application/wasm', data: 'application/octet-stream' };
type EngineDeps = { openStore(): Promise<Pick<Cache, 'match' | 'put'> | null>; fetchFile(path: string): Promise<Response>; toUrl(blob: Blob): string };
const engineDeps: EngineDeps = {
  openStore: async () => (typeof caches === 'undefined' ? null : caches.open(ENGINE_CACHE)),
  fetchFile: (path) => fetch(path),
  toUrl: (blob) => URL.createObjectURL(blob)
};
/** One address per file for the life of the page; however often it is asked for, it is downloaded at most once. */
export function createEngineFiles(deps: EngineDeps = engineDeps) {
  const held = new Map<string, Promise<string>>();
  return (path: string): Promise<string> => {
    let entry = held.get(path);
    if (!entry) {
      entry = (async () => {
        const type = ENGINE_TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream';
        const store = await deps.openStore().catch(() => null);
        let body = await (await store?.match(path))?.blob();
        if (!body) {
          const fresh = await deps.fetchFile(path);
          if (!fresh.ok) throw new Error('VOICE_ENGINE_UNAVAILABLE');
          body = await fresh.blob();
          // A full store must not stop speech: the copy in hand still works for this page.
          await store?.put(path, new Response(body, { headers: { 'Content-Type': type } })).catch(() => undefined);
        }
        return deps.toUrl(new Blob([body], { type }));
      })();
      entry.catch(() => held.delete(path));
      held.set(path, entry);
    }
    return entry;
  };
}
const engineFile = createEngineFiles();

/**
 * Stops the engine being tried over and over when it keeps failing: after `limit` failures in a row it is left alone
 * for `restMs`, and callers hear at once that it is resting, so speech falls back to a browser voice.
 */
export function createBreaker({ limit = 2, restMs = 10 * 60_000, now = () => Date.now() } = {}) {
  let failures = 0;
  let restUntil = 0;
  return {
    open: () => now() < restUntil,
    succeeded() { failures = 0; },
    failed() { failures += 1; if (failures >= limit) { failures = 0; restUntil = now() + restMs; } }
  };
}
const voiceBreakers = new Map<string, ReturnType<typeof createBreaker>>();

// The phonemizer prints one result per call, so calls run strictly one after another.
let phonemeWorker: Worker | null = null;
let phonemeQueue: Promise<unknown> = Promise.resolve();
function phonemize(text: string, config: VoiceConfig): Promise<number[]> {
  const run = async () => {
    // Before the clock starts: a download is not the worker being stuck.
    const [wasm, data] = await Promise.all([engineFile(`${PHONEMIZER}piper_phonemize.wasm`), engineFile(`${PHONEMIZER}piper_phonemize.data`)]);
    return new Promise<number[]>((resolve, reject) => {
    if (!phonemeWorker) {
      phonemeWorker = new Worker(`${PHONEMIZER}PhonemizeWebWorker.js`, { type: 'module' });
      phonemeWorker.postMessage({ type: 'constructor', data: {} });
      phonemeWorker.postMessage({ type: 'loadModule', data: [wasm, data] });
    }
    const worker = phonemeWorker;
    const fail = (error: Error) => { clearTimeout(timer); worker.terminate(); if (phonemeWorker === worker) phonemeWorker = null; reject(error); };
    const timer = setTimeout(() => fail(new Error('VOICE_TIMEOUT')), PHONEMIZE_TIMEOUT_MS);
    worker.onerror = (event) => fail(new Error(event.message || 'PHONEMIZER_FAILED'));
    worker.onmessage = ({ data }) => { if (data && Array.isArray(data.phoneme_ids)) { clearTimeout(timer); resolve(data.phoneme_ids); } };
    worker.postMessage({ type: 'phonemize', data: [text, [{ espeak: config.espeak, phoneme_id_map: config.phoneme_id_map }]] });
    });
  };
  const result = phonemeQueue.then(run, run);
  phonemeQueue = result.catch(() => undefined);
  return result;
}

/** Remembers the last few chunks so a chunk prepared ahead of time starts without a gap. */
const prepared = new Map<string, Promise<{ pcm: Float32Array; sampleRate: number }>>();
export function synthesize(voice: PiperVoice, speaker: number, text: string, rate: number) {
  const id = `${voice.key}|${speaker}|${rate}|${text}`;
  let entry = prepared.get(id);
  if (!entry) {
    entry = (async () => {
      const engineBreaker = voiceBreakers.get(voice.key) ?? createBreaker();
      voiceBreakers.set(voice.key, engineBreaker);
      if (engineBreaker.open()) throw new Error('VOICE_ENGINE_RESTING');
      try {
        if(voice.key===okurPack.key){const audio=await synthesizeOkur(speaker,text,rate);engineBreaker.succeeded();return audio;}
        if(voice.key===zerrePack.key){const audio=await synthesizeZerre(speaker,text,rate);engineBreaker.succeeded();return audio;}
        if (voice.key === pack.key) {
          const audio = await synthesizePack(speaker, text, rate);
          engineBreaker.succeeded();
          return audio;
        }
        const config = await ensureLoaded(voice);
        const ids = keepKnownPhonemes(await phonemize(text, config), config.phoneme_id_map);
        if (!ids.length) throw new Error('VOICE_EMPTY_OUTPUT');
        const { pcm } = await callModel({ type: 'run', key: voice.key, ids, config: { audio: config.audio, inference: config.inference, num_speakers: config.num_speakers }, rate, speaker });
        if (!pcm?.length) throw new Error('VOICE_EMPTY_OUTPUT');
        engineBreaker.succeeded();
        return { pcm, sampleRate: config.audio.sample_rate };
      } catch (error) {
        // Text with nothing to say is not the engine failing.
        if ((error as Error)?.message !== 'VOICE_EMPTY_OUTPUT') engineBreaker.failed();
        throw error;
      }
    })();
    entry.catch(() => prepared.delete(id));
    prepared.set(id, entry);
    if (prepared.size > 4) prepared.delete(prepared.keys().next().value as string);
  }
  return entry;
}

// ---- playback --------------------------------------------------------------------------------
/** 16-bit mono WAV of a chunk, brought to one loudness level (models differ a lot; some peak near 0.17). */
export function wavOf(pcm: ArrayLike<number>, sampleRate: number, gain = normalizedGain(pcm)): Uint8Array {
  const bytes = new Uint8Array(44 + pcm.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => { for (let i = 0; i < text.length; i += 1) view.setUint8(at + i, text.charCodeAt(i)); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true); ascii(8, 'WAVE'); ascii(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); ascii(36, 'data'); view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i += 1) { const value = Math.max(-1, Math.min(1, pcm[i] * gain)); view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true); }
  return bytes;
}

// One <audio> element plays every chunk. 20 Kasım 2026: on the owner's iPhone a chosen voice never spoke (Yelda did)
// and "Hafize konuşuyor" sometimes showed with no sound. Web Audio started outside a touch stays suspended there and is
// muted by the silent switch, so every chunk failed over to the phone's only Turkish voice. A media element that has
// played once inside a touch may play again later, and it is not muted by the switch.
let player: HTMLAudioElement | null = null;
let unlocked = false;
// True while a chunk owns the element (from loading until it ends or is stopped). A touch may then not swap its source.
let playerBusy = false;
/**
 * Call from inside a touch, click or key press: lets later answers be heard on a phone. 19 Aralık 2026: on the owner's
 * iPhone voice chat said "Hafize konuşuyor" with nothing heard. Starting speech recognition interrupts the page's audio
 * session, and an element primed once before that may resolve play() later and stay silent. So every touch primes the
 * idle element again, not only the first one.
 */
export function unlockAudio(): void {
  if (typeof Audio !== 'function' || playerBusy) return;
  try {
    player ||= new Audio();
    player.setAttribute('playsinline', '');
    player.muted = false;
    player.volume = 1;
    const silence = URL.createObjectURL(new Blob([wavOf(new Float32Array(800), 16000, 1) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }));
    player.src = silence;
    void player.play().then(() => { unlocked = true; }).catch(() => undefined).finally(() => URL.revokeObjectURL(silence));
  } catch { /* no audio on this page */ }
}
/** iOS can resolve audio.play() and then never advance or fire ended/error. */
export const AUDIO_STALL_TIMEOUT_MS = 9_000;
export function hasAudioStalled(nowMs: number, lastAdvancedMs: number, timeoutMs = AUDIO_STALL_TIMEOUT_MS): boolean {
  return Number.isFinite(nowMs) && Number.isFinite(lastAdvancedMs) && nowMs - lastAdvancedMs >= timeoutMs;
}
export function speakChunk(voice: PiperVoice, speaker: number, text: string, rate: number, callbacks: SpeakCallbacks): SpeakHandle {
  return playWavChunk(async()=>{const {pcm,sampleRate}=await synthesize(voice,speaker,text,rate);return wavOf(pcm,sampleRate);},text,callbacks);
}
export function playWavChunk(load:()=>Promise<Uint8Array>,text:string,callbacks:SpeakCallbacks,rate=1):SpeakHandle{
  let stopped = false;
  let url = '';
  let timer: ReturnType<typeof setInterval> | null = null;
  const clear = () => { if (timer) clearInterval(timer); timer = null; if (url) URL.revokeObjectURL(url); url = ''; playerBusy = false; };
  const fail = (error: Error) => {
    if (stopped) return;
    stopped = true;
    try { player?.pause(); } catch { /* already stopped */ }
    clear();
    callbacks.onerror?.(error);
  };
  (async () => {
    const bytes = await load();
    if (stopped) return;
    // The PCM/WAV is available now; this is distinct from the browser's play() callback.
    callbacks.onready?.();
    const audio = (player ||= new Audio());
    playerBusy = true;
    audio.setAttribute?.('playsinline', '');
    audio.muted = false;
    audio.volume = 1;
    url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }));
    audio.onended = () => { if (stopped) return; stopped = true; clear(); callbacks.onend?.(); };
    audio.onerror = () => fail(new Error('AUDIO_FAILED'));
    audio.src = url;audio.playbackRate=rate;
    try { await audio.play(); } catch (error) { throw new Error((error as Error)?.name === 'NotAllowedError' ? 'AUDIO_BLOCKED' : 'AUDIO_FAILED'); }
    if (stopped) { audio.pause(); return; }
    callbacks.onstart?.();
    const timeline = wordTimeline(text);
    let next = 0;
    let lastTime = audio.currentTime;
    let lastAdvanceMs = Date.now();
    timer = setInterval(() => {
      if (stopped) return;
      const time = audio.currentTime;
      if (time > lastTime + 0.01) { lastTime = time; lastAdvanceMs = Date.now(); }
      if (hasAudioStalled(Date.now(), lastAdvanceMs)) { fail(new Error('AUDIO_STALLED')); return; }
      const progress = audio.duration ? time / audio.duration : 0;
      while (next < timeline.length && timeline[next].at <= progress) {
        callbacks.onword?.(timeline[next].index, timeline[next].length);
        next += 1;
      }
    }, 100);
  })().catch((error) => fail(error instanceof Error ? error : new Error(String(error))));
  return { stop() { stopped = true; try { if (url) player?.pause(); } catch { /* already ended */ } clear(); } };
}

export async function findVoice(id: string): Promise<PiperVoice | null> {
  const key = piperKey(id);
  return (await loadCatalog()).find((voice) => voice.key === key) ?? null;
}
