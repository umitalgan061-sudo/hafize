// Adapted from Okur v1.0 web/src/core (Copyright 2026 Ahmet Hakan Beşel; Apache-2.0).
// Modified by Hafize: pinned config, bounded synthesis, local worker protocol and single-thread WASM.
// See public/vendor/okur/NOTICE.txt and LICENSE.txt.
import * as ort from 'onnxruntime-web/wasm';
import type { InferenceSession, Tensor } from 'onnxruntime-common';
/**
 * The text frontend, compiled from Rust (frontend-rs) to WebAssembly: written Turkish in, the model's letters out.
 * Identical to the Python frontend used in training (tests/test_frontend_rs.py checks it on ~4k texts).
 */

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, capacity: number): void;
  letters(ptr: number, len: number): number;
}

export class Frontend {
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

  private readonly wasm: Exports;
  private constructor(wasm: Exports) { this.wasm=wasm; }

  static async load(source: BufferSource | Response | Promise<Response>): Promise<Frontend> {
    const { instance } = source instanceof Response || source instanceof Promise
      ? await WebAssembly.instantiateStreaming(source, {})
      : await WebAssembly.instantiate(source, {});
    return new Frontend(instance.exports as unknown as Exports);
  }

  letters(text: string): string {
    const { memory, alloc, dealloc, letters } = this.wasm;
    const bytes = this.encoder.encode(text);
    const input = alloc(bytes.length);
    new Uint8Array(memory.buffer, input, bytes.length).set(bytes);
    const output = letters(input, bytes.length);
    dealloc(input, bytes.length);
    const length = new DataView(memory.buffer).getUint32(output, true);
    const result = this.decoder.decode(new Uint8Array(memory.buffer, output + 4, length));
    dealloc(output, length + 4);
    return result;
  }
}

/** Seeded standard normals, identical to okur.export_web.gaussian_noise: mulberry32 + Box–Muller. */
export function gaussianNoise(seed: number, count: number): Float32Array {
  let state = seed >>> 0;
  const uniform = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 2) {
    const u1 = 1 - uniform();
    const u2 = uniform();
    const r = Math.sqrt(-2 * Math.log(u1));
    out[i] = r * Math.cos(2 * Math.PI * u2);
    if (i + 1 < count) out[i + 1] = r * Math.sin(2 * Math.PI * u2);
  }
  return out;
}

/**
 * The word–letter timeline (okur.model.timeline): which word, and where inside it, every letter and output frame
 * sits. A word owns its letters and the spaces and punctuation that follow it.
 */

export interface Words {
  cw: Int32Array; // word of each letter
  wstart: Int32Array; // first letter of that word
  nWords: number;
}

export function words(letters: string): Words {
  const chars = Array.from(letters);
  const starts: number[] = [];
  chars.forEach((ch, i) => {
    if (ch !== " " && (i === 0 || chars[i - 1] === " ")) starts.push(i);
  });
  const bounds = [0, ...starts.slice(1), chars.length];
  const cw = new Int32Array(chars.length);
  const wstart = new Int32Array(chars.length);
  for (let w = 0; w + 1 < bounds.length; w++) {
    const a = bounds[w]!;
    const b = bounds[w + 1]!;
    cw.fill(w, a, b);
    wstart.fill(a, a, b);
  }
  return { cw, wstart, nWords: Math.max(1, bounds.length - 1) };
}

/** torch.round: halves go to the even neighbour. */
function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x - Math.trunc(x)) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** Whole frames per word, rounded on the running total so the sum never drifts from the sum of durations. */
export function wordFrames(dur: Float32Array, cw: Int32Array, nWords: number): Int32Array {
  const perWord = new Float64Array(nWords);
  cw.forEach((w, i) => {
    perWord[w]! += dur[i]!;
  });
  const counts = new Int32Array(nWords);
  let total = 0;
  let previous = 0;
  for (let w = 0; w < nWords; w++) {
    total += perWord[w]!;
    const end = roundHalfEven(total);
    counts[w] = Math.max(0, end - previous);
    previous = end;
  }
  return counts;
}

/** Word of each frame and its position inside that word, in [0, 1). */
export function frameTimeline(counts: Int32Array): { fw: Int32Array; fp: Float32Array } {
  const frames = counts.reduce((a, b) => a + b, 0);
  const fw = new Int32Array(frames);
  const fp = new Float32Array(frames);
  let f = 0;
  counts.forEach((count, w) => {
    for (let i = 0; i < count; i++, f++) {
      fw[f] = w;
      fp[f] = i / count;
    }
  });
  return { fw, fp };
}

/**
 * Split normalized letters into sentence-sized chunks so long texts start playing early and attention stays short.
 * Splits after . ! ? (then ; : , if a piece is still too long); never inside a word.
 */
const MAX_LETTERS = 360;

function splitAfter(text: string, marks: RegExp): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const m of text.matchAll(marks)) {
    const end = m.index + m[0].length;
    parts.push(text.slice(start, end).trim());
    start = end;
  }
  parts.push(text.slice(start).trim());
  return parts.filter((p) => p.length > 0);
}

function pack(pieces: string[], limit: number): string[] {
  const out: string[] = [];
  for (const piece of pieces) {
    const last = out.at(-1);
    if (last !== undefined && last.length + 1 + piece.length <= limit && last.length < 40) {
      out[out.length - 1] = `${last} ${piece}`; // glue very short sentences to the previous one
    } else {
      out.push(piece);
    }
  }
  return out;
}

export function chunk(letters: string, limit = MAX_LETTERS): string[] {
  const out: string[] = [];
  for (const sentence of pack(splitAfter(letters, /[.!?]+ /g), limit)) {
    if (sentence.length <= limit) {
      out.push(sentence);
      continue;
    }
    for (const clause of pack(splitAfter(sentence, /[;:,] /g), limit)) {
      if (clause.length <= limit) {
        out.push(clause);
        continue;
      }
      let rest = clause; // a run-on clause: cut at the last space before the limit
      while (rest.length > limit) {
        const cut = rest.lastIndexOf(" ", limit);
        const at = cut > 0 ? cut : limit;
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) out.push(rest);
    }
  }
  return out;
}

/**
 * Text to speech with the exported graphs (okur.export_web), independent of the ONNX Runtime flavour: the browser
 * passes onnxruntime-web, tests pass onnxruntime-node. Mirrors okur.export_web.OnnxSynthesizer.
 */

export interface ModelConfig {
  voice: string;
  sample_rate: number;
  hop: number;
  latent_dim: number;
  times: number[];
  symbols: string[];
  files: { text: string; sample: string; decoder: string; frontend?: string };
  bytes: Record<string, number>;
}

/** The parts of onnxruntime (web or node) that this module uses. */
export interface Runtime {
  Tensor: typeof Tensor;
}

export interface Sessions {
  text: InferenceSession;
  sample: InferenceSession;
  decoder: InferenceSession;
}

export interface Chunk {
  letters: string;
  /** Frames (hop / sample_rate seconds each) per letter, after the speed setting: when each letter is spoken. */
  dur: Float32Array<ArrayBuffer>;
  audio: Float32Array<ArrayBuffer>;
  seconds: number;
  computeMs: number;
}

export interface SpeakOptions {
  speed?: number;
  seed?: number;
  /** Multiplies the durations of spaces and punctuation only: longer or shorter breaks at the same speaking rate. */
  pause?: number;
  /** Scales the sampling noise ("expressiveness"); the student was trained at 1. */
  temperature?: number;
}

const PAUSE_SYMBOLS = new Set([" ", ",", ".", ";", ":", "!", "?", "\"", "(", ")"]);

const scaled = (x: Float32Array, k: number): Float32Array => (k === 1 ? x : x.map((v) => v * k));
const int64 = (a: Int32Array | number[]): BigInt64Array => BigInt64Array.from(a, (x) => BigInt(x));

export class Tts {
  private readonly ids: Map<string, number>;

  private readonly ort: Runtime;
  private readonly sessions: Sessions;
  readonly frontend: Frontend;
  readonly config: ModelConfig;
  constructor(ort: Runtime,sessions: Sessions,frontend: Frontend,config: ModelConfig) {
    this.ort=ort;this.sessions=sessions;this.frontend=frontend;this.config=config;
    this.ids = new Map(config.symbols.map((s, i) => [s, i]));
  }

  letters(text: string): string {
    return this.frontend.letters(text);
  }

  /** Synthesize chunk by chunk, so playback can start after the first sentence. */
  async *speak(text: string, options: SpeakOptions = {}): AsyncGenerator<Chunk> {
    const letters = this.letters(text);
    let seed = options.seed ?? 0;
    for (const piece of chunk(letters)) {
      yield await this.chunk(piece, options.speed ?? 1, seed, options.pause ?? 1, options.temperature ?? 1);
      seed += 1;
    }
  }

  async chunk(letters: string, speed: number, seed: number, pause = 1, temperature = 1): Promise<Chunk> {
    const started = performance.now();
    const { Tensor } = this.ort;
    const chars = Array.from(letters);
    const n = chars.length;
    const ids = new Tensor("int64", int64(chars.map((c) => this.ids.get(c) ?? 1)), [1, n]);
    const text = await this.sessions.text.run({ ids });
    const dur = Float32Array.from((text.dur as Tensor).data,
      (d, i) => (d / speed) * (pause !== 1 && PAUSE_SYMBOLS.has(chars[i] ?? "") ? pause : 1));
    if(dur.length!==n || !dur.every(d=>Number.isFinite(d)&&d>=0&&d<=100) || dur.reduce((a,b)=>a+b,0)>1000) throw Error('VOICE_TEXT_INVALID');
    const w = words(letters);
    const { fw, fp } = frameTimeline(wordFrames(dur, w.cw, w.nWords));
    const t = fw.length;
    if (!Number.isFinite(t) || t < 1 || t > 1000) throw Error('VOICE_TEXT_INVALID');
    const steps = this.config.times.length;
    const c = this.config.latent_dim;
    const sampled = await this.sessions.sample.run({
      h: text.h as Tensor,
      dur: new Tensor("float32", dur, [1, n]),
      cw: new Tensor("int64", int64(w.cw), [1, n]),
      wstart: new Tensor("int64", int64(w.wstart), [1, n]),
      fw: new Tensor("int64", int64(fw), [1, t]),
      fp: new Tensor("float32", fp, [1, t]),
      noise: new Tensor("float32", scaled(gaussianNoise(seed, steps * t * c), temperature), [steps, 1, t, c]),
    });
    const decoded = await this.sessions.decoder.run({ z: sampled.z as Tensor });
    const audio = Float32Array.from((decoded.audio as Tensor).data);
    return { letters, dur, audio, seconds: audio.length / this.config.sample_rate, computeMs: performance.now() - started };
  }
}


const config: ModelConfig={
  voice:'cv:ca179eb54e4e',sample_rate:48000,hop:1920,latent_dim:64,times:[0,.25,.5,.75],
  symbols:['<pad>','<unk>',' ','!','"','%','&',"'",'(',')',',','-','.','/',':',';','?',...'abcdefghijklmnopqrstuvwxyzçğıöşüâîû'],
  files:{text:'text.6a21984ac693.onnx',sample:'sample.3c2a91ee5faa.onnx',decoder:'decoder.8f42fa31155e.onnx',frontend:'frontend.1f03663afe58.wasm'},bytes:{text:5114579,sample:10987695,decoder:7102508,frontend:1284903}
};
if(typeof self!=='undefined')ort.env.wasm.wasmPaths='/typed-build/vendor/ort/';
ort.env.wasm.numThreads=1;
let engine:Tts|undefined;
type Request={id:number;type:'load';assets:ArrayBuffer[]}|{id:number;type:'run';text:string;rate:number};
export async function handleOkur(data:Request){
  if(data.type==='load'){
    if(data.assets.length!==4)throw Error('VOICE_CONFIG_INVALID');
    const [a,b,c,d]=data.assets;
    if(!a||!b||!c||!d)throw Error('VOICE_CONFIG_INVALID');
    const options:ort.InferenceSession.SessionOptions={executionProviders:['wasm'],graphOptimizationLevel:'all'};
    const frontend=await Frontend.load(d);
    const sessions={text:await ort.InferenceSession.create(new Uint8Array(a),options),sample:await ort.InferenceSession.create(new Uint8Array(b),options),decoder:await ort.InferenceSession.create(new Uint8Array(c),options)};
    engine=new Tts(ort,sessions,frontend,config);
    return {ok:true};
  }
  if(!engine)throw Error('VOICE_NOT_LOADED');
  if(typeof data.text!=='string'||!data.text.trim()||data.text.length>500)throw Error('VOICE_TEXT_INVALID');
  const rate=Number.isFinite(data.rate)?Math.max(.7,Math.min(1.5,data.rate)):1;
  const letters=engine.letters(data.text);
  if(!letters.trim()||letters.length>2000)throw Error('VOICE_TEXT_INVALID');
  const pieces=chunk(letters,180),audio:Float32Array[]=[];
  let length=0;
  for(const [i,piece] of pieces.entries()){
    const part=await engine.chunk(piece,rate,i);
    if(!part.audio.length||!part.audio.every(Number.isFinite))throw Error('VOICE_EMPTY_OUTPUT');
    length+=part.audio.length;if(length>48000*40)throw Error('VOICE_OUTPUT_LIMIT');
    audio.push(part.audio);
  }
  if(!length)throw Error('VOICE_EMPTY_OUTPUT');
  const pcm=new Float32Array(length);let offset=0;for(const a of audio){pcm.set(a,offset);offset+=a.length;}
  return {pcm,sampleRate:48000};
}
let serial=Promise.resolve();
if(typeof self!=='undefined')self.onmessage=({data}:MessageEvent<Request>)=>{
  serial=serial.then(async()=>{
    try{const result=await handleOkur(data);(self as unknown as Worker).postMessage({id:data.id,...result},result.pcm?[result.pcm.buffer]:[]);}
    catch(error){(self as unknown as Worker).postMessage({id:data.id,error:String((error as Error)?.message||error)});}
  });
};
