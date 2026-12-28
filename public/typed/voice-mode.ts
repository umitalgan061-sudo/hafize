// Voice chat screen. The composer's microphone opens a full-screen conversation with Hafize:
// Keep one recognizer active across generation and playback, with bounded reconnects and echo rejection.
// It drives the existing pieces instead of duplicating them: the composer form sends the message
// (app-shell.ts), voice-output.ts speaks (hafize:voice-output-speak), and while the screen is open
// it reports the microphone as busy (hafize:voice-input-state) so hands-free and the composer
// voice panel stay out of the way. Dictation into the composer remains on Ctrl+Shift+M.

import {NIM_ASR_KEY,NIM_TTS_VOICE,nimVoiceStatus,NimRecognition,NimCaptureSession,type NimVoiceStatus} from './nim-voice.ts';
import { createVoiceOrb, type OrbMood, type VoiceOrb } from './voice-orb.ts';
import { createVoiceFigure, readVoiceLook, type VoiceLook } from './voice-figure.ts';
import { PIPER_PREFIX, SPEAKER_KEY, downloadedKeys, loadCatalog, findVoice, isPiperVoice, synthesize, downloadVoice, formatSize, type PiperVoice } from './voice-library.ts';
import { pack, styles } from './supertonic-pack.ts';
import {zerrePack,zerreStyles} from './zerre-pack.ts';
import {FAST_VOICE_ENSURE_EVENT,FAST_VOICE_EVENT,FAST_VOICE_ID,isSlowVoice,readFastVoice,writeFastVoice} from './fast-voice.ts';
import {createVoiceTiming,type VoiceMarks,type VoiceEngine,type VoiceFailure} from './voice-stage-timing.ts';
import {createRecognitionTranscriptState,joinTranscriptParts,transcriptForSubmit,type RecognitionEventLike} from './voice-transcript-state.ts';

/** A streaming reply is read as short, *complete* phrases to minimize time to first sound.
 * The cursor uses character offsets in the raw model response (not normalized speech).
 * Never cut an open fenced code block; voice-output omits code safely once completed.
 */
export function nextSpeakable(text: string, from: number, done = false): { piece: string; end: number } {
  const offset = Number.isSafeInteger(from) && from > 0 ? Math.min(from, text.length) : 0;
  if (done) return { piece: text.slice(offset), end: text.length };
  const fences = text.match(/```/g)?.length ?? 0;
  const safe = fences % 2 ? text.lastIndexOf('```') : text.length;
  const pending = text.slice(offset, Math.max(offset, safe));
  if (!pending.trim()) return { piece: '', end: offset };
  // Prefer the earliest full sentence rather than batching several into one slow TTS job.
  // Avoid decimal points, years, and the 1. used to number list items.
  const sentence = /(?<!\d)[.!?…]+["'”’)]*\s+|\n+/gu.exec(pending);
  if (sentence) {
    const end = sentence.index + sentence[0].length;
    return { piece: pending.slice(0, end), end: offset + end };
  }
  // Start the first spoken chunk at a safe, already visible clause boundary.
  // Do not split markdown links/code or numeric punctuation; keep subsequent chunks longer.
  if(offset===0&&!/[`\[\]<>]|https?:\/\//i.test(pending)){
    const pause=[...pending.matchAll(/(?<!\d)[,;:—]\s+/gu)].find(m=>m.index!>=40);
    if(pause){const end=pause.index!+pause[0].length;return {piece:pending.slice(0,end),end};}
  }
  // When the model writes a very long unpunctuated sentence, read a natural pause
  // instead of remaining in "thinking" until the entire response arrives.
  if (pending.length < 100) return { piece: '', end: offset };
  const window = pending.slice(0, Math.min(210, pending.length));
  let cut = 0;
  for (const match of window.matchAll(/(?<!\d)[,;:—]\s+/gu)) {
    const end = match.index + match[0].length;
    if (end >= 75) { cut = end; break; }
  }
  if (!cut) {
    for (const match of window.matchAll(/\s+/gu)) {
      const end = match.index + match[0].length;
      if (end >= 90) { cut = end; break; }
    }
  }
  if (!cut) return { piece: '', end: offset };
  return { piece: pending.slice(0, cut), end: offset + cut };
}

export type VoiceModeState = 'closed' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused';
export interface VoiceModeController { readonly state: () => VoiceModeState; readonly open: () => void; readonly close: () => void; readonly destroy: () => void; }

const SPEAK_EVENT = 'hafize:voice-output-speak';
const STOP_EVENT = 'hafize:voice-output-stop';
const OUTPUT_STATE_EVENT = 'hafize:voice-output-state';
const OUTPUT_PROGRESS_EVENT = 'hafize:voice-output-progress';
const INPUT_STATE_EVENT = 'hafize:voice-input-state';
const RATE_KEY = 'hafize.voiceOutput.rate.v1';
const VOICE_KEY = 'hafize.voiceOutput.voice.v1';
const CAPTIONS_KEY = 'hafize.voiceMode.captions.v1';
const ORIGIN = 'voice-mode';
const SEND_TIMEOUT_MS = 4000;
const FEED_INTERVAL_MS = 65;
const MAX_SILENT_RETRIES = 4;
const END_OF_TURN_MS = 550;
const RESTART_DELAY_MS = 450;
const RECOGNITION_START_TIMEOUT_MS = 6000;
const RECOGNITION_STOP_TIMEOUT_MS = 1800;
const MIC_RELEASE_WAIT_MS = 900;
const IOS_NATURAL_END_GRACE_MS = 2400;

/** Browser recognition has no permanent full-duplex stream. On iOS, prefer
 * natural end-of-utterance to forced stop() because some Safari versions lose
 * the next microphone session entirely after a forced stop.
 */
export function recognitionProfile(userAgent: unknown): {
  continuous: boolean; awaitNaturalEnd: boolean; noResultTimeoutMs: number; resumeAfterSpeechMs: number; halfDuplex: boolean; ios: boolean;
} {
  const ios = typeof userAgent === 'string' && /iPhone|iPad|iPod|Macintosh.*Mobile/i.test(userAgent);
  const android = typeof userAgent === 'string' && /Android/i.test(userAgent);
  // 19 Aralık 2026, the owner's iPhone: the screen said "Hafize konuşuyor" and nothing could be heard. While a phone
  // keeps the microphone open (Web Speech recognition or a getUserMedia stream), iOS switches the audio session to
  // play-and-record and sends speech to the quiet earpiece or mutes it, and Android's recognizer takes audio focus
  // from playback. On phones the microphone therefore closes while Hafize speaks and reopens when she stops; a tap
  // on the orb still interrupts her. Desktop browsers keep listening during playback.
  return { continuous: !ios, awaitNaturalEnd: ios,
    noResultTimeoutMs: ios ? 14_000 : 22_000,
    resumeAfterSpeechMs: ios ? 650 : 120,
    halfDuplex: ios || android, ios };
}

/** Text-level echo rejection. This is not acoustic echo cancellation: browsers own
 * the microphone and may suspend recognition during audio playback. */
export function isPlaybackEcho(value:unknown,reference:unknown):boolean{
  const normalize=(s:unknown)=>typeof s==='string'?s.toLocaleLowerCase('tr-TR').normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i').replace(/[^\p{L}\p{N}]+/gu,' ').trim():'';
  const utterance=normalize(value),spoken=normalize(reference);
  if(!utterance||!spoken)return false;
  if((' '+spoken+' ').includes(' '+utterance+' '))return true;
  const words=utterance.split(' '),ref=spoken.split(' ');
  if(words.length<7||words.length>ref.length)return false;
  // Compare ordered contiguous windows; identical vocabulary in a different order
  // is not an echo. Allow a single-character transcription error in one long word.
  const typo=(a:string,b:string)=>{if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;const longer=a.length>=b.length?a:b,shorter=a.length>=b.length?b:a;let i=0,j=0,edits=0;while(i<longer.length&&j<shorter.length){if(longer[i]===shorter[j]){i++;j++;continue;}if(++edits>1)return false;i++;if(longer.length===shorter.length)j++;}return edits+(longer.length-i)+(shorter.length-j)<=1;};
  for(let i=0;i<=ref.length-words.length;i++){
    let differences=0;
    for(let j=0;j<words.length;j++){if(words[j]===ref[i+j])continue;if(++differences>1||!typo(words[j]!,ref[i+j]!)){differences=2;break;}}
    if(differences<=1)return true;
  }
  return false;
}

/** A pause after a conjunction often means the speaker has not finished. */
export function voiceEndOfTurnDelay(text:string,ios:boolean):number{
 const unfinished=/(?:^|\s)(?:ve|veya|ya da|ama|fakat|ancak|çünkü|yani|mesela|örneğin|eğer|şey|sonra|ile|hem|ki|diye|özellikle|oysa|halbuki|gibi|şöyle|böyle|hayır|yok|pardon|aslında|yanlış)\s*(?:[,;:]|\.{3,}|…)?$/iu.test(text.trim())||/(?:[,;:]|\.{3,}|…)\s*$/.test(text);
 return ios?(unfinished?3600:IOS_NATURAL_END_GRACE_MS):(unfinished?1300:END_OF_TURN_MS);
}

/** iPhone mutes the browser's own speech voice when the side switch is on silent; the downloaded and server voices
 * play through a media element and are not muted. Shown once per conversation, on the first browser-voice reply. */
/** Safari's Audio Session API (iOS 17+): "playback" sends sound to the loudspeaker at full volume, "play-and-record"
 * is needed while the microphone listens. After speech recognition iOS can stay in play-and-record and keep playing
 * through the quiet earpiece, which reads as silence; naming the session type each time fixes the route. A browser
 * without the API ignores this. */
/**
 * Holds replies until the microphone has been released, in order. A reply runs at once when the gate is off or nothing
 * is capturing; otherwise it waits until capture ends or `waitMs` has passed since the oldest waiting reply, and replies
 * that were cancelled meanwhile (alive() false) are dropped.
 */
export function createMicReleaseGate(options:{enabled:()=>boolean;busy:()=>boolean;now:()=>number;waitMs:number;schedule:(fn:()=>void,ms:number)=>unknown}){
  const queue:Array<{fire:()=>void;alive:()=>boolean;since:number}>=[];
  let scheduled=false;
  const pump=()=>{
    scheduled=false;
    while(queue.length&&!queue[0]!.alive())queue.shift();
    if(!queue.length)return;
    if(options.enabled()&&options.busy()&&options.now()-queue[0]!.since<options.waitMs){scheduled=true;options.schedule(pump,40);return;}
    for(const item of queue.splice(0))if(item.alive())item.fire();
  };
  return {
    run(fire:()=>void,alive:()=>boolean=()=>true){
      if(!queue.length&&!(options.enabled()&&options.busy())){fire();return;}
      queue.push({fire,alive,since:options.now()});
      if(!scheduled)pump();
    },
    pending:()=>queue.some(item=>item.alive())
  };
}
export function setAudioSessionType(root:{navigator?:unknown},type:'playback'|'play-and-record'|'auto'):boolean{
  const session=(root.navigator as {audioSession?:{type?:string}}|undefined)?.audioSession;
  if(!session||typeof session!=='object')return false;
  try{if(session.type!==type)session.type=type;return session.type===type;}catch{return false;}
}
export const SILENT_SWITCH_HINT = 'Hafize konuşuyor · ses gelmiyorsa iPhone sessiz modda olabilir';
export function statusText(state: VoiceModeState): string {
  switch (state) {
    case 'listening': return 'Dinliyorum…';
    case 'thinking': return 'Yanıt hazırlanıyor…';
    case 'speaking': return 'Hafize konuşuyor…';
    case 'paused': return 'Mikrofon kapalı';
    case 'idle': return 'Konuşmak için küreye dokun';
    default: return '';
  }
}

/** Final + interim text of a recognition event, read from index 0 (see voice-input.ts). */
export function readTranscript(results: ArrayLike<ArrayLike<{ transcript?: unknown }> & { isFinal?: boolean }> | null | undefined): { final: string; interim: string } {
  const final: string[] = [];
  const interim: string[] = [];
  for (let i = 0; i < (results?.length ?? 0); i += 1) {
    const result = results![i];
    const text = typeof result?.[0]?.transcript === 'string' ? String(result[0].transcript) : '';
    if (result?.isFinal) final.push(text); else interim.push(text);
  }
  const clean = (parts: string[]) => parts.join(' ').replace(/\s+/g, ' ').trim();
  return { final: clean(final), interim: clean(interim) };
}

const BARGE_IN_FILLERS = new Set(['i','ii','iii','eee','ee','hi','hihi','hmm','himm','mmm','um']);
const BARGE_IN_SHORT_COMMANDS = new Set(['dur','yok','kes','bekle']);
function normalizeBargeInText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.toLocaleLowerCase('tr-TR').normalize('NFKD')
    .replace(/\p{M}/gu, '').replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
function consistentInterimUpdate(previous: string, next: string): boolean {
  if (previous === next || next.startsWith(previous + ' ') || previous.startsWith(next + ' ')) return true;
  const a = previous.split(' '), b = next.split(' ');
  if (a.length !== b.length || !a.length) return false;
  for (let i = 0; i < a.length - 1; i += 1) if (a[i] !== b[i]) return false;
  const left = a[a.length - 1]!, right = b[b.length - 1]!;
  return Math.min(left.length, right.length) >= 3 && (left.startsWith(right) || right.startsWith(left));
}

/**
 * Evidence gate for desktop barge-in. It never submits text: two consecutive,
 * lexically consistent interim snapshots are only permission to silence TTS.
 * Final ASR remains the sole source of a message sent to the composer.
 */
export function createInterimBargeInGate() {
  let previous = '';
  let consistent = 0;
  const reset = () => { previous = ''; consistent = 0; };
  return {
    observe(value: unknown): boolean {
      const normalized = normalizeBargeInText(value);
      const words = normalized.split(' ').filter(word => word && !BARGE_IN_FILLERS.has(word));
      const text = words.join(' ');
      const singleWord = words.length === 1 ? words[0]! : '';
      // Single-token ASR noise without a vowel is not reliable speech evidence.
      if (!text
        || (words.length === 1 && singleWord.length < 4 && !BARGE_IN_SHORT_COMMANDS.has(singleWord))
        || (words.length === 1 && !/[aeiou]/u.test(singleWord))) {
        reset();
        return false;
      }
      if (previous && consistentInterimUpdate(previous, text)) consistent += 1;
      else consistent = 1;
      previous = text;
      return consistent >= 2;
    },
    reset
  };
}

/** A DOM redraw creates new elements for old messages; only a new message id is a new answer. */
export function isFreshVoiceReply(role: string | null, id: string | null, previousId: string | null): boolean {
  return role === 'assistant' && Boolean(id) && id !== previousId;
}

/** How many characters fit in the caption's lines, so text is trimmed on purpose, not clipped mid-line. */
export function captionCapacity(width: number, fontSize: number, lines = 3): number {
  if (!(width > 0) || !(fontSize > 0)) return 180;
  return Math.max(40, Math.min(240, Math.floor(width / (fontSize * 0.56)) * lines));
}

/** The latest words of what the user is saying; the start scrolls away, not the newest words. */
export function captionTail(text: string, size: number): string {
  return text.length > size ? `…${text.slice(text.length - size + 1).trimStart()}` : text;
}

/** [before, word, after] around the spoken word, sized by captionCapacity. */
export function captionWindow(text: unknown, charIndex: number, charLength: number, size = 180): [string, string, string] {
  const value = typeof text === 'string' ? text : '';
  if (!value) return ['', '', ''];
  if (!Number.isInteger(charIndex) || charIndex < 0 || charIndex >= value.length) {
    return [value.length > size ? `${value.slice(0, size - 1).trimEnd()}…` : value, '', ''];
  }
  const length = Math.max(0, Math.min(charLength | 0, value.length - charIndex));
  const lead = Math.min(charIndex, Math.floor(size * 0.35));
  const from = charIndex - lead;
  const to = Math.min(value.length, from + size);
  return [(from > 0 ? '…' : '') + value.slice(from, charIndex), value.slice(charIndex, charIndex + length), value.slice(charIndex + length, to) + (to < value.length ? '…' : '')];
}

const ICONS = {
  captions: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 11h4M13 11h4M7 15h7"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6 11l6-6 6 6"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  micOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

const TEMPLATE = `
<div class="vm-backdrop" aria-hidden="true"></div>
<header class="vm-top">
  <button type="button" class="vm-icon vm-captions" aria-pressed="true" aria-label="Altyazıyı gizle" title="Altyazı">${ICONS.captions}</button>
  <div class="vm-title"><strong>Hafize</strong><span>sesli sohbet</span></div>
  <button type="button" class="vm-icon vm-settings-btn" aria-expanded="false" aria-controls="vmSettings" aria-label="Ses ayarları" title="Ses ayarları">${ICONS.settings}</button>
</header>
<section class="vm-settings" id="vmSettings" hidden aria-label="Ses ayarları">
  <label class="vm-field"><span>Konuşma hızı <output class="vm-rate-out">1.00×</output></span><input class="vm-rate" type="range" min="0.7" max="1.5" step="0.05" value="1"></label>
  <label class="vm-field"><span>Ses</span><select class="vm-voice"><option value="">Otomatik (en doğal Türkçe ses)</option></select></label>
  <p class="vm-voice-hint" role="status" aria-live="polite"></p>
  <label class="vm-field vm-fast-field"><span><span>Hızlı küçük ses</span><input class="vm-fast-voice" type="checkbox" checked></span><small class="vm-fast-hint">Seçili ses yavaşsa sesli sohbette 10 MB'lık internetsiz Zerre sesiyle konuşur; yanıt daha çabuk başlar.</small></label>
  <button type="button" class="vm-sample vm-download" hidden>Sesi indir ve seç</button>
  <label class="vm-field vm-speaker-field" hidden><span>Türkçe konuşmacı</span><select class="vm-speaker" aria-label="Türkçe konuşmacı"></select></label>
  <label class="vm-field vm-asr-field" hidden><span>Türkçe ses tanıma</span><select class="vm-asr"><option value="browser">Tarayıcı (varsayılan)</option><option value="nim">NVIDIA NIM (ses sunucuya gönderilir)</option></select></label>
  <button type="button" class="vm-sample">▶ Örnek dinle</button>
  <details class="vm-field"><summary>Bu oturumun ses süreleri</summary><p class="vm-timing">Henüz ölçüm yok.</p></details>
</section>
<main class="vm-stage">
  <section class="vm-camera-host" aria-label="Görüşme kamerası"><button class="vm-camera-start soft-btn" type="button">Kamerayı aç</button></section>
  <button type="button" class="vm-orb" aria-label="Konuşmaya başla">
    <span class="vm-orb-fallback" aria-hidden="true"></span>
    <canvas class="vm-canvas" aria-hidden="true"></canvas>
  </button>
  <p class="vm-status" role="status" aria-live="polite"></p>
  <p class="vm-caption" aria-hidden="true"><span class="vm-cap-before"></span><mark class="vm-cap-word"></mark><span class="vm-cap-after"></span></p>
</main>
<footer class="vm-bar">
  <form class="vm-input">
    <button type="button" class="vm-plus" aria-label="Dosya ekle" title="Dosya ekle">${ICONS.plus}</button>
    <input class="vm-text" type="text" autocomplete="off" spellcheck="false" placeholder="Hafize'ye yaz" aria-label="Hafize'ye yaz">
    <button type="submit" class="vm-send" aria-label="Gönder" hidden>${ICONS.send}</button>
  </form>
  <button type="button" class="vm-mic" aria-pressed="false" aria-label="Mikrofonu kapat" title="Mikrofonu kapat">${ICONS.mic}</button>
  <button type="button" class="vm-close" aria-label="Sesli sohbeti kapat" title="Kapat (Esc)">${ICONS.close}</button>
</footer>`;

type RecognitionLike = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null; onend: (() => void) | null; onstart: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
};

export function installVoiceMode(documentRef: Document, root: typeof globalThis): VoiceModeController | null {
  const composer = documentRef.querySelector<HTMLFormElement>('#composer');
  const input = documentRef.querySelector<HTMLTextAreaElement>('#messageInput');
  const mic = documentRef.querySelector<HTMLButtonElement>('#micBtn');
  const messages = documentRef.querySelector<HTMLElement>('#messages');
  const Recognition = ((root as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike }).SpeechRecognition
    || (root as unknown as { webkitSpeechRecognition?: new () => RecognitionLike }).webkitSpeechRecognition) ?? null;
  const nimCaptureSupported=Boolean(root.navigator?.mediaDevices?.getUserMedia&&(root.AudioContext||(root as typeof globalThis&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext));
  if (!composer || !input || !mic || !documentRef.body || (!Recognition&&!nimCaptureSupported)) return null;
  if (documentRef.querySelector('.voice-mode')) return null;

  const screen = documentRef.createElement('div');
  screen.className = 'voice-mode';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-modal', 'true');
  screen.setAttribute('aria-label', 'Hafize ile sesli sohbet');
  screen.hidden = true;
  screen.innerHTML = TEMPLATE; // constant markup; every dynamic value below goes through textContent
  documentRef.body.append(screen);
  const $ = <T extends Element>(selector: string) => screen.querySelector(selector) as T;
  const orbButton = $<HTMLButtonElement>('.vm-orb');
  let canvas = $<HTMLCanvasElement>('.vm-canvas');
  const statusEl = $<HTMLElement>('.vm-status');
  const captionEl = $<HTMLElement>('.vm-caption');
  const capBefore = $<HTMLElement>('.vm-cap-before');
  const capWord = $<HTMLElement>('.vm-cap-word');
  const capAfter = $<HTMLElement>('.vm-cap-after');
  const captionsBtn = $<HTMLButtonElement>('.vm-captions');
  const settingsBtn = $<HTMLButtonElement>('.vm-settings-btn');
  const settings = $<HTMLElement>('.vm-settings');
  const rateInput = $<HTMLInputElement>('.vm-rate');
  const rateOut = $<HTMLOutputElement>('.vm-rate-out');
  const voiceSelect = $<HTMLSelectElement>('.vm-voice');
  const voiceHint=$<HTMLElement>('.vm-voice-hint'),voiceDownload=$<HTMLButtonElement>('.vm-download');
  let voiceCatalog:PiperVoice[]=[],ownedVoices=new Set<string>(),voiceLoadGeneration=0,voiceDownloading:AbortController|null=null;
  const asrSelect=$<HTMLSelectElement>('.vm-asr');const asrField=$<HTMLElement>('.vm-asr-field');
  const sampleBtn = $<HTMLButtonElement>('.vm-sample');
  const fastToggle=$<HTMLInputElement>('.vm-fast-voice'),fastHint=$<HTMLElement>('.vm-fast-hint');
  const speakerSelect = $<HTMLSelectElement>('.vm-speaker');
  const speakerField = $<HTMLElement>('.vm-speaker-field');
  const form = $<HTMLFormElement>('.vm-input');
  const textInput = $<HTMLInputElement>('.vm-text');
  const sendBtn = $<HTMLButtonElement>('.vm-send');
  const plusBtn = $<HTMLButtonElement>('.vm-plus');
  const micBtn = $<HTMLButtonElement>('.vm-mic');
  const closeBtn = $<HTMLButtonElement>('.vm-close');

  const storage = (() => { try { return root.localStorage; } catch { return null; } })();
  const read = (key: string) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
  const write = (key: string, value: string) => { try { storage?.setItem(key, value); } catch { /* private mode */ } };
  const reduceMotion = () => documentRef.documentElement.dataset.reducedMotion === 'true' || Boolean(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const now = () => root.performance?.now?.() ?? Date.now();
  const timing=createVoiceTiming(now);
  const timingEl=screen.querySelector<HTMLElement>('.vm-timing');
  const renderTiming=()=>{if(!timingEl)return;const rows=timing.summary();const counts=timing.outcomes();const headline=`Son ${counts.submitted} gönderim: ${counts.played} oynatma olayı, ${counts.failed} hata/zaman aşımı, ${counts.interrupted} kesilen, ${counts.pending} bekleyen. Sayılar çakışabilir. `;timingEl.textContent=headline+(rows.length?rows.map(row=>{const m=row.metrics;const fmt=(v:typeof m[string])=>v?`${v.count} örnek; p50 ${v.p50} ms, p95 ${v.p95} ms, en kötü ${v.worst} ms`:'ölçülmedi';return `${row.engine}: konuşma→ilk ASR ${fmt(m.recognition)}; ASR kesinleştirme ${fmt(m.asrFinalization)}; konuşma sonu→gönderim ${fmt(m.endpoint)}; gönderim→ilk görünür yanıt ${fmt(m.reply)}; görünür metin→oynatma olayı ${fmt(m.firstAudio)}; TTS isteği→ses hazır ${fmt(m.ttsPreparation)}; ses hazır→oynatma callback'i ${fmt(m.readyToPlayback)}; TTS→oynatma ${fmt(m.synthesis)}; kesme ${fmt(m.interruption)}`;}).join(' | ')+' · Fiziksel duyulma ölçümü değildir.':'Henüz oynatma süresi ölçülmedi.');};
  let queuedMarks:VoiceMarks={};
  const speechProfile = recognitionProfile(root.navigator?.userAgent);
  let nimStatus:NimVoiceStatus={asrLanguage:null,ttsLanguage:null};let nimStatusAbort:AbortController|null=null;
  const nimSelected=()=>nimCaptureSupported&&read(NIM_ASR_KEY)==='true'&&Boolean(nimStatus.asrLanguage);
  const nimCapture=new NimCaptureSession(root);

  let orb: VoiceOrb | null = null;
  let orbLook: VoiceLook | null = null;
  let state: VoiceModeState = 'closed';
  let recognition: RecognitionLike | null = null;
  let recognitionReady=false;
  let muted = false;
  let manualEnd = false;
  let silentRetries = 0;
  let completedSpeechTurns = 0;
  let echoReference = '';
  let echoUntil = 0;
  let playbackActive = false;
  // Recognizers that were started and have not fired "end" yet, aborted ones included. On iPhone the microphone is
  // only really released at "end"; a reply that starts playing before that goes to the earpiece or stays near silent.
  const liveMics = new Set<RecognitionLike>();
  let speakToken = 0;
  let lastEngine: VoiceEngine | '' = '', silentHintShown = false;
  let interruptedBySpeech=false;
  let listeningBlocked = false;
  const rememberPlayback = (text:string) => {if(text.trim()){if(!playbackActive&&now()>=echoUntil)echoReference='';echoReference=(echoReference+' '+text).slice(-1600);echoUntil=now()+2200;}};
  const overlapsReply = () => playbackActive || awaitingReply || input.disabled;
  const isEcho = (text:string) => (playbackActive || now()<echoUntil) && isPlaybackEcho(text,echoReference);
  let awaitingReply = false;
  let sawBusy = false;
  let spokenUpTo = 0;
  let streamStarted = false;
  let streamStopped = false;
  let nodeBeforeSend: string | null = null;
  let pendingUtterance = '';
  let feedTimer: ReturnType<typeof setInterval> | null = null;
  let sendTimer: ReturnType<typeof setTimeout> | null = null;
  let responseNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  let resumeTimer: ReturnType<typeof setTimeout> | null = null;
  let endOfTurnTimer: ReturnType<typeof setTimeout> | null = null;
  let recognitionStartTimer: ReturnType<typeof setTimeout> | null = null;
  let recognitionStopTimer: ReturnType<typeof setTimeout> | null = null;
  let recognitionNoResultTimer: ReturnType<typeof setTimeout> | null = null;
  // Finalized words survive a recognizer restart when a trailing interim
  // hypothesis shows that the utterance may still be in progress.
  let deferredFinalTranscript='';
  let deferredFinalMarks:VoiceMarks={};
  let deferredFinalTimer:ReturnType<typeof setTimeout>|null=null;
  const clearDeferredFinal=()=>{
    if(deferredFinalTimer)clearTimeout(deferredFinalTimer);
    deferredFinalTimer=null;
    deferredFinalTranscript='';
    deferredFinalMarks={};
  };
  let returnFocus: HTMLElement | null = null;
  let energy = 0;
  let nextPulseAt = 0;
  let pulseFrame: number | null = null;
  let captionsOn = read(CAPTIONS_KEY) !== 'false';

  const captionSize = () => captionCapacity(captionEl.clientWidth, parseFloat(root.getComputedStyle(captionEl).fontSize));
  const setCaption = (parts: [string, string, string], kind: 'user' | 'hafize' | '' = '') => {
    capBefore.textContent = parts[0];
    capWord.textContent = parts[1];
    capAfter.textContent = parts[2];
    captionEl.dataset.kind = kind;
    captionEl.classList.toggle('is-empty', !parts.join('').trim());
  };
  const publishMic = (busy: boolean) => {
    const Custom = root.CustomEvent;
    if (typeof Custom === 'function') documentRef.dispatchEvent(new Custom(INPUT_STATE_EVENT, { detail: { source: 'voice-input', listening: busy } }));
  };
  const clearRecognitionTimers = () => {
    if (endOfTurnTimer) clearTimeout(endOfTurnTimer);
    if (recognitionStartTimer) clearTimeout(recognitionStartTimer);
    if (recognitionStopTimer) clearTimeout(recognitionStopTimer);
    if (recognitionNoResultTimer) clearTimeout(recognitionNoResultTimer);
    endOfTurnTimer = null;
    recognitionStartTimer = null;
    recognitionStopTimer = null;
    recognitionNoResultTimer = null;
  };
  const clearTimers = () => {
    if (sendTimer) clearTimeout(sendTimer);
    if (responseNoticeTimer) clearTimeout(responseNoticeTimer);
    responseNoticeTimer = null;
    if (resumeTimer) clearTimeout(resumeTimer);
    sendTimer = null;
    resumeTimer = null;
    clearRecognitionTimers();
    clearDeferredFinal();
  };

  const setState = (next: VoiceModeState, message?: string) => {
    state = next;
    screen.dataset.state = next;
    if (next !== 'listening') delete screen.dataset.micPhase;
    statusEl.textContent = message || (screen.dataset.look === 'figure' ? statusText(next).replace('küreye', 'figüre') : statusText(next));
    orbButton.setAttribute('aria-label', next === 'speaking' ? 'Hafize\'nin sözünü kes ve konuş' : next === 'listening' ? 'Dinlemeyi bitir' : 'Konuşmaya başla');
    orb?.setMood((next === 'closed' ? 'idle' : next) as OrbMood);
    if (reduceMotion()) { orb?.setEnergy(next === 'listening' || next === 'speaking' ? 0.45 : 0.15); orb?.renderStill(); }
  };

  // Only SpeechRecognition owns the microphone. A second getUserMedia stream for a
  // decorative visual can steal the iPhone's capture device during subsequent turns.
  // The orb animates from ASR results and a gentle idle pulse instead.
  const pulse = () => {
    pulseFrame = null;
    if (state === 'closed') return;
    const t = now();
    if (state === 'listening') {
      // Do not fake a microphone-level waveform: the browser's Web Speech API
      // does not expose PCM volume. Only intensify when WebKit reports speech
      // or an actual transcript. A subtle idle glow means merely "waiting".
      const heard = ['speech', 'transcribing', 'ending'].includes(screen.dataset.micPhase || '');
      energy = Math.max(energy * 0.9, heard ? 0.56 : 0.12);
    }
    else if (state === 'speaking') {
      if (t >= nextPulseAt) { energy = Math.max(energy, 0.35 + Math.random() * 0.35); nextPulseAt = t + 120 + Math.random() * 140; }
      energy *= 0.93;
    } else if (state === 'thinking') energy = 0.18 + 0.1 * Math.sin(t / 220);
    else energy *= 0.9;
    orb?.setEnergy(energy);
    screen.style.setProperty('--vm-energy', energy.toFixed(3));
    pulseFrame = root.requestAnimationFrame(pulse);
  };

  // ---- conversation loop ---------------------------------------------------------------------
  const stopSpeech = () => {
    speakToken += 1;
    const Custom = root.CustomEvent;
    timing.mark(timing.current,'stopRequested');
    if (typeof Custom === 'function') documentRef.dispatchEvent(new Custom(STOP_EVENT));
  };
  // iPhone: hand a reply to the speaker only once every recognizer has ended (at most MIC_RELEASE_WAIT_MS later).
  const micGate = createMicReleaseGate({ enabled: () => speechProfile.ios, busy: () => liveMics.size > 0, now, waitMs: MIC_RELEASE_WAIT_MS, schedule: (fn, ms) => setTimeout(fn, ms) });
  const speakWhenMicFree = (detail: Record<string, unknown>) => {
    const Custom = root.CustomEvent;
    if (typeof Custom !== 'function') return;
    const token = speakToken;
    micGate.run(() => documentRef.dispatchEvent(new Custom(SPEAK_EVENT, { detail })), () => token === speakToken && state !== 'closed');
  };
  const stopRecognition = (abort = false) => {
    const active = recognition;
    if (abort) { recognition = null; recognitionReady=false; clearRecognitionTimers(); }
    if (!active) return;
    try { if (abort) active.abort(); else active.stop(); } catch { /* already ended */ }
    // A recognizer that never fires "end" after abort must not hold replies back.
    if (abort) setTimeout(() => { if (recognition !== active) liveMics.delete(active); }, MIC_RELEASE_WAIT_MS * 2);
    if (abort || recognition !== active) return;
    if (recognitionStopTimer) clearTimeout(recognitionStopTimer);
    // Some iOS WebKit builds do not fire "end" after stop(). This would freeze
    // the UI in "listening" indefinitely. Complete the turn exactly once.
    recognitionStopTimer = setTimeout(() => {
      recognitionStopTimer = null;
      if (recognition !== active) return;
      active.onend?.();
      try { active.abort(); } catch { /* already finished */ }
    }, active instanceof NimRecognition?65000:RECOGNITION_STOP_TIMEOUT_MS);
  };

  const latestMessage = (): HTMLElement | null => {
    const nodes = messages?.querySelectorAll<HTMLElement>('article.message');
    return nodes?.length ? nodes[nodes.length - 1]! : null;
  };
  const latestReplyNode = (): HTMLElement | null => {
    const article = latestMessage();
    if (!isFreshVoiceReply(article?.classList.contains('assistant') ? 'assistant' : null, article?.dataset.messageId ?? null, nodeBeforeSend)) return null;
    return article?.querySelector<HTMLElement>('.content') ?? null;
  };
  const latestReply = () => {
    const node = latestReplyNode();
    if (!node) return '';
    const content = (root as typeof globalThis & { HafizeChatMarkdown?: { sourceFor?: (n: Element) => string } }).HafizeChatMarkdown?.sourceFor?.(node) || node.textContent || '';
    // The shell uses an ellipsis before the model has produced its first token.
    return content.trim() === '…' ? '' : content;
  };

  // The reply is spoken a sentence at a time as it arrives, instead of after the whole of it is written.
  const stopFeeding = () => { if (feedTimer) { clearInterval(feedTimer); feedTimer = null; } };
  const feedSpeech = (done = false) => {
    if (!awaitingReply || streamStopped || !latestReplyNode()) return;
    const reply=latestReply();
    if(reply.trim())timing.mark(timing.current,'replyVisible');
    const { piece, end } = nextSpeakable(reply, spokenUpTo, done);
    const Custom = root.CustomEvent;
    if (!piece.trim() || typeof Custom !== 'function') return;
    spokenUpTo = end;
    if (!streamStarted) { streamStarted = true; if(responseNoticeTimer) clearTimeout(responseNoticeTimer); responseNoticeTimer=null; setCaption(['', '', ''], 'hafize'); }
    // Only actual playback progress supplies echo reference, not queued future speech.
    timing.mark(timing.current,'phrase');
    speakWhenMicFree({ text: piece, origin: ORIGIN, append: true, timingTurn:timing.current });
  };

  // A cancelable, dedicated event keeps voice interruption independent from
  // form submission. Only the shell can accept cancellation of a direct turn.
  const interruptDirectReply = () => !composer.dispatchEvent(new root.Event('hafize:voice-interrupt', { cancelable: true }));

  const send = (text: string, marks:VoiceMarks={}) => {
    const message = text.trim();
    if (!message || state === 'closed') return;
    clearTimers();
    if (input.disabled) {
      // Preserve the finalized new words; interrupt ordinary direct speech,
      // but do not implicitly cancel a tool-enabled or durable task.
      pendingUtterance = message;
      queuedMarks=marks;
      awaitingReply = false;
      stopFeeding();
      stopRecognition(true);
      stopSpeech();
      setCaption([message, '', ''], 'user');
      const stopped = interruptDirectReply();
      setState('thinking', stopped ? 'Önceki yanıt durduruluyor…' : 'Yeni sözlerin sırada · önceki işlem sürüyor');
      return;
    }
    pendingUtterance = '';
    interruptedBySpeech=false;
    manualEnd = false;
    stopRecognition(true);
    stopSpeech();
    input.value = message;
    input.dispatchEvent(new root.Event('input', { bubbles: true }));
    setCaption([message, '', ''], 'user');
    awaitingReply = true;
    sawBusy = false;
    spokenUpTo = 0;
    streamStarted = false;
    streamStopped = false;
    // Use stable message ids, not DOM node identity. renderMessages() replaces all
    // nodes each time; the old answer used to be spoken again as the new answer.
    nodeBeforeSend = latestMessage()?.dataset.messageId ?? null;
    setState('thinking', 'Yanıt hazırlanıyor…');
    responseNoticeTimer = setTimeout(() => { if(awaitingReply && !streamStarted && state==='thinking') statusEl.textContent='Bağlantı yanıtı bekleniyor · durdurmak için küreye dokun'; }, 6000);
    timing.begin(marks);renderTiming();
    composer.requestSubmit();
    if(!muted&&nimSelected())listen();
    stopFeeding();
    feedTimer = setInterval(() => feedSpeech(), FEED_INTERVAL_MS);
    sendTimer = setTimeout(() => {
      sendTimer = null;
      if (awaitingReply && !sawBusy && !input.disabled) {
        awaitingReply = false;
        timing.fail(timing.current,'submitTimeout');renderTiming();
        stopFeeding();
        setState('idle', 'Mesaj gönderilemedi. Tekrar söyleyebilirsin.');
        if (!muted) resumeTimer = setTimeout(() => { resumeTimer = null; if (state === 'idle') listen(); }, 500);
      }
    }, SEND_TIMEOUT_MS);
  };

  const pauseDeferredFinalFlush=()=>{
    if(deferredFinalTimer)clearTimeout(deferredFinalTimer);
    deferredFinalTimer=null;
  };
  const deferFinalUntilTurnSettles=(text:string,marks:VoiceMarks,interimText:string)=>{
    if(text.trim()){
      if(!deferredFinalTranscript)deferredFinalMarks={...marks};
      deferredFinalTranscript=joinTranscriptParts(deferredFinalTranscript,text);
    }
    pauseDeferredFinalFlush();
    if(!deferredFinalTranscript)return;
    const delay=Math.max(
      voiceEndOfTurnDelay(interimText,speechProfile.awaitNaturalEnd),
      speechProfile.awaitNaturalEnd?IOS_NATURAL_END_GRACE_MS:END_OF_TURN_MS
    );
    deferredFinalTimer=setTimeout(()=>{
      deferredFinalTimer=null;
      const message=deferredFinalTranscript;
      const marksToSend=deferredFinalMarks;
      deferredFinalTranscript='';
      deferredFinalMarks={};
      if(message&&state!=='closed')send(message,marksToSend);
    },delay);
  };
  const retryListening = (message: string, failed = true) => {
    if (state === 'closed' || muted || documentRef.hidden || listeningBlocked) return;
    // A normal silence is not an error. Keep listening until the person closes
    // the screen; only genuine start/network failures have a retry budget.
    if (failed && silentRetries >= MAX_SILENT_RETRIES) {
      silentRetries = 0;
      listeningBlocked = true;nimCapture.close();
      setState(overlapsReply() ? state : 'idle', speechProfile.awaitNaturalEnd
        ? 'Ses tanıma yanıt vermiyor. iPhone Safari’yi tamamen kapatıp yeniden açmayı veya mikrofon iznini kontrol etmeyi dene.'
        : 'Mikrofon bağlantısı kesildi. Yeniden başlatmak için küreye dokun.');
      return;
    }
    if (failed) silentRetries += 1;
    else silentRetries = 0;
    if(!overlapsReply())setState('thinking', message);
    if (resumeTimer) clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      if (state !== 'closed' && !muted) listen();
    }, failed ? RESTART_DELAY_MS + (silentRetries - 1) * 250 : 700);
  };

  const listen = (tapped = false) => {
    if (state === 'closed' || muted || documentRef.hidden || listeningBlocked) return;
    // On a phone the microphone stays closed while Hafize's voice plays (see recognitionProfile). While a reply is
    // only being prepared it stays open, so the owner can still add to or redirect a long task by voice.
    if (speechProfile.halfDuplex && !tapped && (playbackActive || state === 'speaking')) return;
    // iPhone keeps the microphone closed from the moment a turn is sent until the reply has been spoken: a capture that
    // is still running (or only just aborted) when playback begins sends Hafize's voice to the earpiece. A tap on the
    // orb still opens it to redirect a long task.
    if (speechProfile.ios && !tapped && (awaitingReply || input.disabled || pendingUtterance !== '' || micGate.pending())) return;
    // Let WebKit pick the record category itself while capturing; an explicit play-and-record type can stay in force
    // after the capture ends and keep later playback on the earpiece.
    if (speechProfile.halfDuplex) setAudioSessionType(root, 'auto');
    if(!nimSelected()&&!Recognition){setState('idle','Tarayıcı ses tanıma sunmuyor. Varsa ayarlardan NVIDIA Türkçe ses tanımayı seç.');return;}
    if(recognition){if(!overlapsReply()&&state!=='listening')setState('listening');return;}
    manualEnd = false;
    // Never stop audio output or the reply-feed timers merely to re-arm the microphone.
    if(resumeTimer){clearTimeout(resumeTimer);resumeTimer=null;}
    clearRecognitionTimers();
    const transcriptState=createRecognitionTranscriptState();
    let final = '';
    let interim = '';
    let errorCode = '';
    let recognitionStarted = false;
    let errorHandled = false;
    let recognizedSomething = false;
    let heardSpeech = false;
    const marks:VoiceMarks={};
    let heardDuringReply = false;
    let rejectedEcho = false;
    const interimBargeIn = createInterimBargeInGate();
    let current: RecognitionLike;
    try { current = nimSelected()?new NimRecognition(root,nimStatus.asrLanguage!,nimCapture):new Recognition!(); }
    catch { retryListening('Mikrofon oluşturulamadı, yeniden deneniyor…'); return; }
    recognition = current;
    recognitionReady=false;
    current.lang = 'tr-TR';
    current.interimResults = true;
    current.continuous = speechProfile.continuous;
    current.maxAlternatives = 1;
    current.onstart = () => {
      if (recognition !== current) return;
      recognitionStarted = true;
      marks.micReady=now();
      timing.mark(timing.current,'micRearmed');
      // Expose only browser-reported processing settings for the explicit NIM
      // capture path. These are not evidence of acoustic loopback performance.
      if(current instanceof NimRecognition){
        const Custom=root.CustomEvent;
        if(typeof Custom==='function')documentRef.dispatchEvent(new Custom('hafize:voice-capture-diagnostics',{
          detail:{source:'voice-mode',...nimCapture.getAudioDiagnostics()}
        }));
      }
      recognitionReady=true;
      if (recognitionStartTimer) clearTimeout(recognitionStartTimer);
      recognitionStartTimer = null;
      if(!overlapsReply()){setState('listening', 'Dinliyorum…');setCaption(['', '', ''], 'user');}
      else statusEl.textContent=playbackActive?'Hafize konuşuyor · mikrofon açık':'Yanıt hazırlanıyor · mikrofon açık';
      screen.dataset.micPhase = 'ready';
      if (recognitionNoResultTimer) clearTimeout(recognitionNoResultTimer);
      if(current instanceof NimRecognition)return;
      recognitionNoResultTimer = setTimeout(() => {
        recognitionNoResultTimer = null;
        if (recognition !== current || recognizedSomething || muted || documentRef.hidden) return;
        // A quiet user is not a broken microphone. On the first session, show
        // an explicit diagnostic rather than aborting legitimate idle capture.
        if (!heardSpeech && completedSpeechTurns === 0 && !overlapsReply()) {
          screen.dataset.micPhase = 'silent';
          statusEl.textContent = 'Mikrofon açık görünüyor ama ses tanınmadı. Konuş veya yeniden denemek için küreye dokun.';
          return;
        }
        // Safari can dispatch "start" and show the mic dot yet never report
        // speech, transcription, error or end on subsequent voice turns.
        recognition = null;
        recognitionReady=false;
        clearRecognitionTimers();
        try { current.abort(); } catch { /* session may already be gone */ }
        retryListening('Mikrofon açık görünüyor ama ses tanıma yanıt vermiyor · yeniden deniyorum…', true);
      }, speechProfile.noResultTimeoutMs);
    };
    current.onaudiostart = () => {
      if (recognition !== current || recognizedSomething) return;
      screen.dataset.micPhase = 'connected';
      if(!overlapsReply())statusEl.textContent = 'Mikrofon bağlantısı kuruldu · konuşabilirsin';
    };
    current.onspeechstart = () => {
      if (recognition !== current) return;
      heardSpeech = true;
      pauseDeferredFinalFlush();
      marks.speechStart??=now();
      delete marks.speechEnd;
      if(endOfTurnTimer){clearTimeout(endOfTurnTimer);endOfTurnTimer=null;}
      heardDuringReply ||= overlapsReply() || now()<echoUntil;
      screen.dataset.micPhase = 'speech';
      energy = Math.max(energy, 0.7);
      if(!overlapsReply())statusEl.textContent = 'Sesini algıladım · dinliyorum…';
    };
    current.onspeechend = () => {
      if (recognition !== current) return;
      marks.speechEnd=now();
      screen.dataset.micPhase = 'ending';
      if(!overlapsReply())statusEl.textContent = 'Konuşman tamamlanıyor…';
      // Safari naturally ends after one utterance. Desktop needs its own
      // endpoint when the recognizer is configured for continuous dictation.
      if (!speechProfile.awaitNaturalEnd && (final || interim) && !endOfTurnTimer) {
        endOfTurnTimer = setTimeout(() => {
          endOfTurnTimer = null;
          if (recognition === current) stopRecognition(false);
        }, Math.max(END_OF_TURN_MS + 180, voiceEndOfTurnDelay([final, interim].filter(Boolean).join(' '), false), interim ? 1250 : 0));
      }
    };
    current.onresult = (event) => {
      if (recognition !== current) return;
      heardDuringReply ||= overlapsReply() || now()<echoUntil;
      // Discard echoed result segments, not the entire recognition session. A real
      // user phrase that follows an echo in the same session must still be heard.
      const snapshot=transcriptState.update(event,isEcho);
      final=snapshot.final;
      interim=snapshot.interim;
      rejectedEcho ||= snapshot.rejectedEcho;
      const overlappingReply = overlapsReply();
      const stableInterimBargeIn = Boolean(interim) && overlappingReply
        ? interimBargeIn.observe(interim) : false;
      if (!interim || !overlappingReply) interimBargeIn.reset();
      recognizedSomething = Boolean(final || interim);
      if (recognizedSomething) {
        pauseDeferredFinalFlush();
        marks.firstAsr??=now();
        if(final&&!interim)marks.finalAsr=now();
        silentRetries = 0;
        if (recognitionNoResultTimer) clearTimeout(recognitionNoResultTimer);
        recognitionNoResultTimer = null;
        screen.dataset.micPhase = 'transcribing';
        if(!overlapsReply())statusEl.textContent = 'Dinliyorum…';
      }
      // A final phrase, or two consistent non-echo interim snapshots, may silence
      // the old TTS immediately. Interim text never becomes a submitted message.
      if((final||stableInterimBargeIn)&&overlappingReply&&!interruptedBySpeech){
        interruptedBySpeech=true;streamStopped=true;stopFeeding();
        setState('listening','Dinliyorum…');stopSpeech();
      }
      const spoken = [final, interim].filter(Boolean).join(' ');
      if(spoken && (!overlapsReply()||final))setCaption([captionTail(spoken, captionSize()), '', ''], 'user');
      energy = Math.max(energy, 0.5);
      if (endOfTurnTimer) clearTimeout(endOfTurnTimer);
      endOfTurnTimer = null;
      // A final ASR result is not proof the user has finished speaking. Allow a
      // short silence for an additional phrase instead of sending a half question.
      if (final && !interim) {
        // Give iOS natural one-shot end priority. Forcing stop() too soon
        // can break subsequent speech recognition sessions on WebKit.
        endOfTurnTimer = setTimeout(() => {
          endOfTurnTimer = null;
          if (recognition === current) stopRecognition(false);
        }, voiceEndOfTurnDelay(final,speechProfile.awaitNaturalEnd));
      }
    };
    current.onerror = (event) => {
      if (recognition !== current) return;
      errorCode = String(event?.error || '');
      if (errorHandled) return;
      errorHandled = true;
      // Some WebKit builds dispatch error but never end. A bounded stop turns
      // that into a retry or a clear permission/device message instead of a hang.
      stopRecognition(false);
    };
    current.onend = () => {
      liveMics.delete(current);
      if (recognition !== current) return;
      recognition = null;
      recognitionReady=false;
      clearRecognitionTimers();
      if (state === 'closed' || muted || documentRef.hidden) return;
      // Only finalized words are submitted. Stable interim evidence may have
      // silenced TTS above, but it never becomes a user message on its own.
      const said = transcriptForSubmit({final,interim,manualEnd,heardDuringReply});
      if(said&&!isEcho(said)){
        const message=joinTranscriptParts(deferredFinalTranscript,said);
        const marksToSend=Object.keys(deferredFinalMarks).length?deferredFinalMarks:marks;
        clearDeferredFinal();
        if(message){silentRetries=0;completedSpeechTurns+=1;manualEnd=false;send(message,marksToSend);return;}
      }
      if(manualEnd){
        const finalized=joinTranscriptParts(deferredFinalTranscript,final);
        clearDeferredFinal();
        manualEnd=false;
        if(finalized&&!isEcho(finalized)){silentRetries=0;completedSpeechTurns+=1;send(finalized,marks);return;}
        nimCapture.close();setState('paused','Dinleme durduruldu. Devam etmek için küreye dokun.');return;
      }
      if(final&&interim){
        deferFinalUntilTurnSettles(final,marks,interim);
        retryListening('Sözlerin tam netleşmedi · devamını dinliyorum…',false);
        return;
      }
      if(deferredFinalTranscript){
        if(interim&&!errorCode){
          deferFinalUntilTurnSettles('',marks,interim);
          retryListening('Sözlerin tam netleşmedi · devamını dinliyorum…',false);
          return;
        }
        const message=deferredFinalTranscript;
        const marksToSend=deferredFinalMarks;
        clearDeferredFinal();
        if(message&&!isEcho(message)){silentRetries=0;completedSpeechTurns+=1;send(message,marksToSend);return;}
      }
      if(interruptedBySpeech){interruptedBySpeech=false;}
      if(interim&&!errorCode){retryListening('Sözlerin tam netleşmedi · yeniden dinliyorum…',false);return;}
      if (heardDuringReply || rejectedEcho) {if(!errorCode){retryListening('Dinlemeye devam ediyorum…',false);return;}}
      if (heardSpeech && !errorCode) {
        retryListening('Ses algılandı fakat metne çevrilemedi · yeniden dinliyorum…', true);
        return;
      }
      if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed' || errorCode === 'security') { listeningBlocked=true;nimCapture.close(); setState('idle', 'Mikrofon izni gerekli. Tarayıcı izinlerini kontrol et.'); return; }
      if (errorCode === 'audio-capture') { listeningBlocked=true;nimCapture.close(); setState('idle', 'Mikrofon bulunamadı.'); return; }
      if (errorCode === 'language-not-supported') { listeningBlocked=true;nimCapture.close(); setState('idle', 'Türkçe ses tanıma desteklenmiyor.'); return; }
      retryListening(errorCode === 'network' ? 'Ses bağlantısı yeniden kuruluyor…' : 'Dinlemeye yeniden bağlanıyorum…', Boolean(errorCode && errorCode !== 'no-speech' && errorCode !== 'aborted'));
    };
    try {
      current.start();
      liveMics.add(current);
      recognitionStartTimer = setTimeout(() => {
        recognitionStartTimer = null;
        if (recognition !== current || recognitionStarted) return;
        recognition = null;
        recognitionReady=false;
        try { current.abort(); } catch { /* recognition may have already ended */ }
        if(current instanceof NimRecognition)nimCapture.close();
        retryListening('Mikrofon yanıt vermedi, yeniden deneniyor…');
      }, RECOGNITION_START_TIMEOUT_MS);
    } catch {
      recognition = null;
      recognitionReady=false;
      clearRecognitionTimers();
      retryListening('Mikrofon yeniden başlatılıyor…');
    }
  };

  const renderSpeakers = () => {
    const isSupertonic=voiceSelect.value===PIPER_PREFIX+pack.key;
    const labels=isSupertonic?styles:voiceSelect.value===PIPER_PREFIX+zerrePack.key?zerreStyles:[];
    speakerField.hidden=!labels.length;
    while(speakerSelect.options.length)speakerSelect.remove(0);
    if(!labels.length)return;
    for(const [index,style] of labels.entries()){
      const option=documentRef.createElement('option');option.value=String(index);
      option.textContent=isSupertonic?(style.startsWith('F')?'Kadın ':'Erkek ')+style.slice(1)+' · '+style:style+' · Türkçe';
      speakerSelect.append(option);
    }
    const saved=Number(read(SPEAKER_KEY));speakerSelect.value=String(Number.isInteger(saved)&&saved>=0&&saved<labels.length?saved:0);
  };
  const warmSelected = () => {
    // Voice chat may answer with the quick voice; warm the one that will actually speak.
    const picked=read(VOICE_KEY),id=readFastVoice(storage)&&isSlowVoice(picked)?FAST_VOICE_ID:picked;
    if(!isPiperVoice(id))return;
    void findVoice(id).then(async voice=>{
      if(!voice || !(await downloadedKeys([voice])).has(voice.key))return;
      await synthesize(voice,Number(read(SPEAKER_KEY))||0,'Merhaba.',Number(read(RATE_KEY))||1);
    }).catch(()=>undefined);
  };
  let fastState='',fastProgress=NaN;
  const renderFast=()=>{
    const fastOn=readFastVoice(storage);fastToggle.checked=fastOn;
    const slow=isSlowVoice(read(VOICE_KEY));
    fastHint.textContent=!fastOn?'Kapalı: sesli sohbet seçtiğin sesle konuşur.'
      :fastState==='downloading'?`Hızlı küçük ses indiriliyor${Number.isFinite(fastProgress)?` · %${Math.round(fastProgress*100)}`:''}. Bu sırada seçtiğin ses konuşur.`
      :fastState==='failed'?'Hızlı küçük ses indirilemedi; sesli sohbet seçtiğin sesle konuşmaya devam eder.'
      :!slow?'Seçtiğin ses zaten hızlı; ek indirme gerekmez.'
      :fastState==='ready'?'Hazır: sesli sohbette 10 MB\'lık internetsiz Zerre sesi konuşur, yanıt daha çabuk başlar.'
      :'Seçili ses yavaşsa sesli sohbette 10 MB\'lık internetsiz Zerre sesiyle konuşur; yanıt daha çabuk başlar.';
  };
  const renderVoiceChoice=()=>{
    const entry=voiceCatalog.find(v=>PIPER_PREFIX+v.key===voiceSelect.value);
    const needsDownload=Boolean(entry&&!ownedVoices.has(entry.key));
    voiceDownload.hidden=!needsDownload&&!voiceDownloading;
    voiceDownload.textContent=voiceDownloading?'İndirmeyi iptal et':entry?'İndir ve seç · '+formatSize(entry.size):'Sesi indir ve seç';
    sampleBtn.disabled=needsDownload||Boolean(voiceDownloading)||Boolean([...voiceSelect.options].find(option=>option.value===voiceSelect.value)?.disabled)||voiceSelect.value===NIM_TTS_VOICE&&!nimStatus.ttsLanguage;
    renderSpeakers();
  };
  const loadVoices = () => {
    const generation=++voiceLoadGeneration;
    let voices:SpeechSynthesisVoice[]=[];
    try{voices=(root.speechSynthesis?.getVoices?.()||[]).filter(v=>/^tr(?:[-_]|$)/i.test(String(v.lang||'')));}catch{}
    const saved=read(VOICE_KEY)||'';
    const pending=voiceSelect.value!==saved&&voiceCatalog.some(v=>PIPER_PREFIX+v.key===voiceSelect.value&&!ownedVoices.has(v.key))?voiceSelect.value:'';
    while(voiceSelect.options.length>1)voiceSelect.remove(1);
    const add=(value:string,label:string,disabled=false)=>{if([...voiceSelect.options].some(v=>v.value===value))return;const option=documentRef.createElement('option');option.value=value;option.textContent=label;option.disabled=disabled;voiceSelect.append(option);};
    for(const v of voices)add(v.voiceURI,v.name.replace(/\s*-\s*Turkish.*$/i,'').replace(/^Microsoft\s+/i,'')+(v.localService?'':' · çevrimiçi'));
    if(nimStatus.ttsLanguage||saved===NIM_TTS_VOICE)add(NIM_TTS_VOICE,'Sunucu Türkçe sesi'+(nimStatus.ttsLanguage?'':' · bağlantı yok'),!nimStatus.ttsLanguage);
    const appendLibrary=()=>{for(const entry of voiceCatalog)add(PIPER_PREFIX+entry.key,entry.name+' · '+(ownedVoices.has(entry.key)?'hazır':'indirilebilir · '+formatSize(entry.size)));};
    appendLibrary();
    if(saved&&!Array.from(voiceSelect.options).some(v=>v.value===saved))add(saved,'Önceki seçili ses · kontrol ediliyor',true);
    voiceSelect.value=pending||saved||'';
    if(!voiceDownloading)voiceHint.textContent=voices.length<=1?'Cihaz '+voices.length+' Türkçe ses sunuyor. Diğer sesleri aşağıdaki listeden indirip seçebilirsin.':'Cihaz sesleri ve indirilebilir Türkçe sesler.';
    renderVoiceChoice();
    void loadCatalog().then(async catalog=>{
      const owned=await downloadedKeys(catalog).catch(()=>new Set<string>());
      if(generation!==voiceLoadGeneration)return;
      voiceCatalog=catalog;ownedVoices=owned;
      const desired=voiceSelect.value||read(VOICE_KEY)||'';
      for(const entry of catalog){const value=PIPER_PREFIX+entry.key;const option=[...voiceSelect.options].find(v=>v.value===value);const label=entry.name+' · '+(owned.has(entry.key)?'hazır':'indirilebilir · '+formatSize(entry.size));if(option){option.textContent=label;option.disabled=false;}else add(value,label);}
      if([...voiceSelect.options].some(v=>v.value===desired))voiceSelect.value=desired;
      if(!voiceDownloading)voiceHint.textContent=voices.length+' cihaz sesi · '+catalog.length+' indirilebilir ses paketi · '+owned.size+' hazır.';
      renderVoiceChoice();
    }).catch(()=>{if(generation===voiceLoadGeneration&&!voiceDownloading)voiceHint.textContent='Ses kütüphanesi yüklenemedi. İnternet bağlantını kontrol edip ayarları yeniden aç.';});
  };
  const renderRate = () => {
    const value = Number(read(RATE_KEY));
    const rate = Number.isFinite(value) && value >= 0.7 && value <= 1.5 ? value : 1;
    rateInput.value = String(rate);
    rateOut.textContent = `${rate.toFixed(2)}×`;
  };
  const renderCaptions = () => {
    screen.classList.toggle('vm-no-captions', !captionsOn);
    captionsBtn.setAttribute('aria-pressed', String(captionsOn));
    captionsBtn.setAttribute('aria-label', captionsOn ? 'Altyazıyı gizle' : 'Altyazıyı göster');
  };
  const renderMute = () => {
    micBtn.setAttribute('aria-pressed', String(muted));
    micBtn.innerHTML = muted ? ICONS.micOff : ICONS.mic; // constant icon markup
    micBtn.setAttribute('aria-label', muted ? 'Mikrofonu aç' : 'Mikrofonu kapat');
    micBtn.title = muted ? 'Mikrofonu aç' : 'Mikrofonu kapat';
  };

  // ---- open / close ----------------------------------------------------------------------------
  // A downloaded voice loads its model on first use; do that now, not while the first answer waits.
  const open = () => {
    if (state !== 'closed') return;
    const active = documentRef.activeElement as HTMLElement | null;
    returnFocus = active && active !== documentRef.body ? active : mic;
    documentRef.documentElement.dataset.voiceMode = 'true';
    screen.hidden = false;
    documentRef.dispatchEvent(new CustomEvent('hafize:voice-camera-open',{detail:screen.querySelector('.vm-camera-host')}));
    documentRef.body.classList.add('voice-mode-open');
    timing.reset();queuedMarks={};renderTiming();
    muted = false;
    listeningBlocked=false;playbackActive=false;interruptedBySpeech=false;echoReference='';echoUntil=0;
    silentRetries = 0;
    completedSpeechTurns = 0;
    pendingUtterance = '';
    manualEnd = false;
    renderMute(); renderRate(); renderCaptions(); loadVoices(); renderFast(); documentRef.dispatchEvent(new CustomEvent(FAST_VOICE_ENSURE_EVENT)); warmSelected();
    if((root as typeof globalThis&{HafizeAuth?:unknown}).HafizeAuth){const controller=new AbortController();nimStatusAbort?.abort();nimStatusAbort=controller;void nimVoiceStatus(root,controller.signal).then(s=>{if(controller.signal.aborted||state==='closed')return;nimStatus=s;asrField.hidden=!s.asrLanguage||!nimCaptureSupported;asrSelect.value=nimSelected()?'nim':'browser';loadVoices();if(nimSelected()&&!muted){stopRecognition(true);listeningBlocked=false;listen();}});}
    setCaption(['', '', '']);
    // Görünüm 1 (orb) or Görünüm 2 (figure), chosen in Settings. A WebGL context belongs to its
    // canvas, so switching looks swaps in a fresh canvas instead of reusing the old one.
    const look = readVoiceLook(storage);
    if (orb && orbLook !== look && canvas) {
      orb.destroy(); orb = null;
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh); canvas = fresh;
    }
    if (!orb && canvas) {
      orb = look === 'figure' ? createVoiceFigure(canvas, root) : createVoiceOrb(canvas, root);
      orbLook = look;
      screen.classList.toggle('vm-webgl', Boolean(orb));
    }
    screen.dataset.look = orb ? look : 'orb';
    setState('idle');
    publishMic(true);
    if (reduceMotion()) orb?.renderStill();
    else { orb?.start(); if (pulseFrame == null) pulseFrame = root.requestAnimationFrame(pulse); }
    root.requestAnimationFrame(() => screen.classList.add('vm-visible'));
    orbButton.focus({ preventScroll: true });
    listen();
  };
  const close = () => {
    if (state === 'closed') return;
    if (speechProfile.halfDuplex) setAudioSessionType(root, 'auto');
    nimStatusAbort?.abort();nimStatusAbort=null;voiceLoadGeneration++;voiceDownloading?.abort();
    documentRef.dispatchEvent(new Event('hafize:voice-camera-close'));
    clearTimers();
    stopFeeding();
    awaitingReply = false;
    pendingUtterance = '';
    playbackActive=false;interruptedBySpeech=false;echoReference='';echoUntil=0;
    stopRecognition(true);nimCapture.close();
    if (state === 'speaking') stopSpeech();
    timing.reset();queuedMarks={};renderTiming();
    state = 'closed';
    screen.dataset.state = 'closed';
    settings.hidden = true;
    settingsBtn.setAttribute('aria-expanded', 'false');
    orb?.stop();
    if (pulseFrame != null) root.cancelAnimationFrame(pulseFrame);
    pulseFrame = null;
    screen.classList.remove('vm-visible');
    documentRef.body.classList.remove('voice-mode-open');
    delete documentRef.documentElement.dataset.voiceMode;
    publishMic(false);
    setTimeout(() => { if (state === 'closed') screen.hidden = true; }, reduceMotion() ? 0 : 260);
    (returnFocus && returnFocus.isConnected ? returnFocus : mic).focus?.({ preventScroll: true });
  };

  // ---- events --------------------------------------------------------------------------------
  // Capture on document runs before voice-input's own capture listener on the button, so the
  // microphone opens this screen instead of starting dictation.
  const onMicClick = (event: MouseEvent) => {
    const target = event.target as Element | null;
    // The wake listener's synthetic click is for voice-input dictation. It must
    // never submit the composer's draft or switch to live conversation.
    if (!target?.closest?.('#micBtn') || mic.disabled || !event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    open();
  };
  const onOrb = () => {
    listeningBlocked=false;
    if (state === 'speaking') {
      // Barge-in stops both TTS and any in-flight generation, then reopens ASR.
      streamStopped = true;
      awaitingReply = false;
      stopFeeding();
      stopSpeech();
      if (input.disabled) {
        const stopped = interruptDirectReply();
        setState('thinking', stopped ? 'Yanıt durduruluyor…' : 'Ses durduruldu · işlem sürüyor');
        listen(true);
      } else {
        setState('idle');
        listen(true);
      }
    } else if (state === 'thinking' && input.disabled) {
      streamStopped=true; awaitingReply=false; stopFeeding(); stopSpeech(); clearTimers();
      const stopped=interruptDirectReply();
      setState('thinking',stopped?'Yanıt durduruluyor…':'Ses durduruldu · işlem sürüyor');
      listen(true);
    } else if (state === 'listening') {
      if (screen.dataset.micPhase === 'silent') {
        // When the OS mic dot is on but nothing is transcribed, the orb
        // explicitly retries instead of behaving like a recording-stop button.
        stopRecognition(true);
        setState('idle', 'Mikrofon yeniden başlatılıyor…');
        listen(true);
        return;
      }
      // During a healthy capture, a tap finishes the current utterance.
      manualEnd = true;
      stopRecognition(false);
    } else if (state === 'idle' || state === 'paused') { if (muted) { muted = false; renderMute(); } listen(true); }
  };
  const onInputMutation = () => {
    if (state === 'closed') return;
    if (input.disabled) { if (awaitingReply) sawBusy = true; if (state !== 'speaking'&&!interruptedBySpeech) setState('thinking'); if(!pendingUtterance)listen(); return; }
    if (pendingUtterance) {
      const queued = pendingUtterance;
      pendingUtterance = '';
      const marks=queuedMarks;queuedMarks={};
      send(queued,marks);
      return;
    }
    if (!awaitingReply) { if (state === 'thinking') listen(); return; }
    stopFeeding();
    if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; }
    if (responseNoticeTimer) { clearTimeout(responseNoticeTimer); responseNoticeTimer=null; }
    if (streamStarted || streamStopped) {
      feedSpeech(true);
      awaitingReply = false;
      if (state !== 'speaking') listen();
      return;
    }
    awaitingReply = false;
    const reply = latestReply();
    const Custom = root.CustomEvent;
    if (reply && typeof Custom === 'function') {
      timing.mark(timing.current,'replyVisible');timing.mark(timing.current,'phrase');
      setCaption(['', '', ''], 'hafize');
      // Arm before dispatch: a synchronous playback-start event must be able to cancel it.
      resumeTimer = setTimeout(() => { resumeTimer = null; if (state === 'thinking') listen(); }, 1500);
      speakWhenMicFree({ text: reply, origin: ORIGIN, timingTurn:timing.current });
    } else {timing.fail(timing.current,'emptyReply');renderTiming();listen();}
  };
  const onOutputState = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (state === 'closed' || detail?.source !== 'voice-output') return;
    if (detail.speaking && (detail.origin === ORIGIN || detail.origin === 'voice-mode-sample')) {
      playbackActive=true; if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; } setState('speaking');
      if (speechProfile.halfDuplex) {
        // Release the microphone before the first word so the phone plays through the speaker at full volume.
        stopRecognition(true); nimCapture.close(); setAudioSessionType(root, 'playback');
        const silentSwitchHint = speechProfile.ios && lastEngine === 'browser' && !silentHintShown;
        if (silentSwitchHint) silentHintShown = true;
        statusEl.textContent = silentSwitchHint ? SILENT_SWITCH_HINT : 'Hafize konuşuyor · sözünü kesmek için küreye dokun';
        return;
      }
      listen(); if(recognitionReady)statusEl.textContent='Hafize konuşuyor · mikrofon açık'; return;
    }
    if (detail.speaking && detail.origin !== ORIGIN && detail.origin !== 'voice-mode-sample') return;
    if(!detail.speaking&&playbackActive){playbackActive=false;echoUntil=now()+2200;}
    if (!detail.speaking && state === 'speaking') {
      // Spoke faster than the reply is arriving: the next sentence is on its way.
      if (awaitingReply) { setState('thinking'); listen(); return; }
      setState(muted ? 'paused' : 'idle');
      resumeTimer = setTimeout(() => { resumeTimer = null; if (state === 'idle' && !muted) listen(); }, speechProfile.resumeAfterSpeechMs);
    }
  };
  const onTiming=(event:Event)=>{const d=(event as CustomEvent).detail;if(state==='closed'||d?.origin!==ORIGIN||!['browser','piper','nim'].includes(d.engine))return;if(d.stage==='ttsRequested')lastEngine=d.engine as VoiceEngine;if(['ttsError','ttsTimeout','noPlayback'].includes(d.stage))timing.fail(d.turn,d.stage as VoiceFailure);else if(['ttsRequested','ttsReady','playback','stopReturned'].includes(d.stage))timing.mark(d.turn,d.stage,d.engine as VoiceEngine);else return;renderTiming();};
  const onProgress = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (state !== 'speaking' || detail?.source !== 'voice-output'
        || (detail.origin !== ORIGIN && detail.origin !== 'voice-mode-sample')) return;
    const index = Number(detail.charIndex);
    if(typeof detail.text==='string') {if(index<0)rememberPlayback(detail.text);else echoUntil=now()+2200;}
    setCaption(captionWindow(detail.text, index, Number(detail.charLength), captionSize()), 'hafize');
    if (index >= 0) energy = Math.max(energy, 0.75);
  };
  const onKey = (event: KeyboardEvent) => {
    if (state === 'closed') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!settings.hidden) { settings.hidden = true; settingsBtn.setAttribute('aria-expanded', 'false'); settingsBtn.focus(); }
      else close();
      return;
    }
    if (event.key === 'Tab') {
      const focusable = [...screen.querySelectorAll<HTMLElement>('button:not([hidden]):not([disabled]), input, select')].filter((el) => !el.closest('[hidden]'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && documentRef.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && documentRef.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  const onVisibility = () => {
    if (state === 'closed') return;
    if (documentRef.hidden) {
      clearTimers(); stopFeeding(); awaitingReply = false; pendingUtterance = ''; timing.invalidate();renderTiming();queuedMarks={};
      manualEnd = false; playbackActive=false;interruptedBySpeech=false;echoReference='';echoUntil=0;stopRecognition(true);nimCapture.close(); stopSpeech();
      setState('paused', 'Uygulama arka planda; geri dönünce küreye dokun.');
    } else if (state === 'paused' && !muted) {
      // Safari requires a new foreground gesture to re-open a paused microphone.
      setState('paused', 'Devam etmek için küreye dokun.');
    }
  };

  const listeners: Array<() => void> = [];
  const on = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions | boolean) => {
    target.addEventListener(type, fn, options);
    listeners.push(() => target.removeEventListener(type, fn, options));
  };
  on(documentRef, 'click', onMicClick as EventListener, true);
  on(documentRef, 'keydown', onKey as EventListener, true);
  on(documentRef, 'visibilitychange', onVisibility);
  on(documentRef, OUTPUT_STATE_EVENT, onOutputState);
  on(documentRef, OUTPUT_PROGRESS_EVENT, onProgress);
  on(documentRef,'hafize:voice-stage-timing',onTiming);
  on(orbButton, 'click', onOrb);
  on(closeBtn, 'click', close);
  on(documentRef,'hafize:camera-talk',()=>open());
  on(documentRef,'hafize:task-voice-talk',()=>open());
  on($<HTMLButtonElement>('.vm-camera-start'),'click',()=>documentRef.dispatchEvent(new Event('hafize:voice-camera-start')));
  if (typeof root.addEventListener==='function') on(root,'pagehide',close);
  on(micBtn, 'click', () => {
    muted = !muted;
    renderMute();
    if (muted) {
      manualEnd = false;
      interruptedBySpeech=false;
      clearRecognitionTimers();
      stopRecognition(true);nimCapture.close();
      if (state === 'listening' || state === 'idle' || state === 'thinking') setState('paused');
    }
    else {listeningBlocked=false;listen();}
  });
  on(captionsBtn, 'click', () => { captionsOn = !captionsOn; write(CAPTIONS_KEY, String(captionsOn)); renderCaptions(); });
  on(settingsBtn, 'click', () => {
    settings.hidden = !settings.hidden;
    settingsBtn.setAttribute('aria-expanded', String(!settings.hidden));
    if (!settings.hidden) { renderTiming();loadVoices(); rateInput.focus(); }
  });
  on(rateInput, 'input', () => { write(RATE_KEY, rateInput.value); rateOut.textContent = `${Number(rateInput.value).toFixed(2)}×`; });
  const selectVoice=(id:string)=>{if(id){if(read(VOICE_KEY)!==id)write(SPEAKER_KEY,'0');write(VOICE_KEY,id);}else{try{storage?.removeItem(VOICE_KEY);}catch{}}renderVoiceChoice();warmSelected();};
  on(voiceSelect,'change',()=>{const entry=voiceCatalog.find(v=>PIPER_PREFIX+v.key===voiceSelect.value);if(entry&&!ownedVoices.has(entry.key)){voiceHint.textContent='Bu ses henüz indirilmedi. İndir ve seç düğmesine dokun.';renderVoiceChoice();return;}selectVoice(voiceSelect.value);});
  on(voiceDownload,'click',()=>{if(voiceDownloading){voiceDownloading.abort();return;}const entry=voiceCatalog.find(v=>PIPER_PREFIX+v.key===voiceSelect.value);if(!entry||ownedVoices.has(entry.key))return;const controller=new AbortController();voiceDownloading=controller;voiceSelect.disabled=true;voiceHint.textContent='Ses indiriliyor…';renderVoiceChoice();void downloadVoice(entry,fraction=>{if(!controller.signal.aborted)voiceHint.textContent='İndiriliyor · %'+Math.round(Math.max(0,Math.min(1,fraction))*100);},controller.signal).then(()=>{if(controller.signal.aborted)return;ownedVoices.add(entry.key);selectVoice(PIPER_PREFIX+entry.key);voiceHint.textContent=entry.name+' hazır ve seçildi.';}).catch(error=>{voiceHint.textContent=controller.signal.aborted?'İndirme iptal edildi.':'Ses indirilemedi. Bağlantı ve cihaz depolamasını kontrol et.';}).finally(()=>{if(voiceDownloading===controller){voiceDownloading=null;voiceSelect.disabled=false;renderVoiceChoice();if(state!=='closed')loadVoices();}});});
  on(asrSelect,'change',()=>{write(NIM_ASR_KEY,String(asrSelect.value==='nim'&&Boolean(nimStatus.asrLanguage)));stopRecognition(true);nimCapture.close();listeningBlocked=false;if(!muted&&state!=='closed')listen();});
  on(speakerSelect,'change',()=>{write(SPEAKER_KEY,speakerSelect.value);warmSelected();});
  on(fastToggle,'change',()=>{writeFastVoice(storage,fastToggle.checked);renderFast();if(fastToggle.checked)documentRef.dispatchEvent(new CustomEvent(FAST_VOICE_ENSURE_EVENT));warmSelected();});
  on(documentRef,FAST_VOICE_EVENT,(event)=>{const detail=(event as CustomEvent).detail||{};fastState=String(detail.state||'');fastProgress=Number(detail.progress);renderFast();if(fastState==='ready')warmSelected();});
  on(sampleBtn, 'click', () => {
    const Custom = root.CustomEvent;
    setState('thinking', 'Ses örneği hazırlanıyor…');
    if (typeof Custom === 'function') documentRef.dispatchEvent(new Custom(SPEAK_EVENT, { detail: { text: 'Merhaba, ben Hafize. Sesim böyle duyuluyor.', origin: 'voice-mode-sample' } }));
  });
  on(plusBtn, 'click', () => { close(); documentRef.querySelector<HTMLButtonElement>('#attachBtn')?.click(); });
  on(textInput, 'input', () => { sendBtn.hidden = !textInput.value.trim(); if (textInput.value){stopRecognition(true);nimCapture.close();} });
  on(form, 'submit', (event) => { event.preventDefault(); const text = textInput.value; textInput.value = ''; sendBtn.hidden = true; send(text); });
  if (root.speechSynthesis) on(root.speechSynthesis, 'voiceschanged', () => { if (state !== 'closed'&&!voiceDownloading) loadVoices(); });
  on(documentRef,'visibilitychange',()=>{if(!documentRef.hidden&&state!=='closed'&&!voiceDownloading)loadVoices();});
  if(typeof root.addEventListener==='function')on(root,'pageshow',()=>{if(state!=='closed'&&!voiceDownloading)loadVoices();});
  const Observer = root.MutationObserver;
  const observer = Observer ? new Observer(onInputMutation) : null;
  observer?.observe(input, { attributes: true, attributeFilter: ['disabled'] });

  return Object.freeze({
    state: () => state,
    open: () => open(),
    close,
    destroy() { close(); observer?.disconnect(); listeners.forEach((off) => off()); orb?.destroy(); screen.remove(); }
  });
}

const api = Object.freeze({ statusText, readTranscript, isFreshVoiceReply, recognitionProfile, captionCapacity, captionTail, captionWindow, installVoiceMode });
(globalThis as typeof globalThis & { HafizeVoiceMode?: unknown }).HafizeVoiceMode = api;
const start = () => installVoiceMode(document, globalThis);
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
