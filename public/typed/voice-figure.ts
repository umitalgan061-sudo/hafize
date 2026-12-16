// "Görünüm 2" of the voice chat screen: a faceless, human-like bust made of orange particles.
// It is a drop-in for the orb (voice-orb.ts): the same VoiceOrb interface, driven by the same
// moods and energy from voice-mode.ts, so the conversation loop does not know which look is on.
//
// Plain WebGL, no dependencies. The CPU only holds the form (each grain is a spring pulled to its
// place on the bust, which is how the figure assembles out of dust when the screen opens); the
// vertex shader draws every state as light moving over that fixed form:
//   idle       at rest, breathing a little
//   listening  sound runs in through both sides of the head, brighter with `energy`
//   thinking   bands of light circle the head, waves climb the body
//   speaking   a voice line where a mouth would be, opening with `energy`
//   paused     head dropped, light almost out
// Without WebGL it returns null and the caller keeps the CSS fallback orb.

import type { OrbMood, VoiceOrb } from './voice-orb.ts';

/** Which look the voice chat screen uses; saved per device. */
export type VoiceLook = 'orb' | 'figure';
export const VOICE_LOOK_KEY = 'hafize.voiceMode.look.v1';
export const VOICE_LOOK_EVENT = 'hafize:voice-look-change';
export const VOICE_LOOKS: ReadonlyArray<{ id: VoiceLook; label: string; note: string }> = Object.freeze([
  { id: 'orb', label: 'Görünüm 1 · Küre', note: 'Yumuşak ışıklı turuncu küre.' },
  { id: 'figure', label: 'Görünüm 2 · İnsansı figür', note: 'Turuncu parçacıklardan oluşan yüzsüz bir figür; dinlerken, düşünürken ve konuşurken ışığı değişir.' }
]);

export function normalizeVoiceLook(value: unknown): VoiceLook {
  return value === 'figure' ? 'figure' : 'orb';
}

export function readVoiceLook(storage: Pick<Storage, 'getItem'> | null | undefined): VoiceLook {
  try { return normalizeVoiceLook(storage?.getItem(VOICE_LOOK_KEY)); } catch { return 'orb'; }
}

/* ───────────────────────────── Shape ───────────────────────────── */
// One unit is one head height; +y up, +z toward the viewer. A stack of rounded cross-sections:
// an egg for the head, a neck that slopes out to the shoulders, blended without a crease.

type Vec3 = [number, number, number];

function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
function smooth(a: number, b: number, x: number) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function smoothMax(a: number, b: number, k: number) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; }
function normalize(v: Vec3): Vec3 { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

const BUST_TOP = 1;
const BUST_BOTTOM = -1.1;
const BUST_LIFT = 0.05;
/** The figure is drawn this far down so its lit part, not its faded hem, sits on the orb's centre. */
const DROP = 0.12;
const NECK = 0.16;
const SHOULDER = 1.0;
const COLLAR = -0.1;

function section(y: number) {
  const t = (y - 0.5) / 0.5;
  let hx = 0;
  let hz = 0;
  if (Math.abs(t) < 1) {
    const c = Math.sqrt(1 - t * t);
    hx = 0.37 * c * (1 + 0.3 * t);
    hz = 0.42 * c * (1 + 0.2 * t);
  }
  let bx = 0;
  let bz = 0;
  if (y < 0.3) {
    const slope = NECK + (COLLAR - y) * 1.9;
    bx = -smoothMax(-smoothMax(NECK, slope, 0.16), -SHOULDER, 0.3);
    bz = NECK + 0.14 * smooth(COLLAR, COLLAR - 0.5, y);
  }
  return {
    rx: smoothMax(hx, bx, 0.03),
    rz: smoothMax(hz, bz, 0.03),
    cz: -0.03 + 0.07 * smooth(-0.1, 0.25, y),
    n: 2 + 0.6 * smooth(COLLAR - 0.05, COLLAR - 0.55, y)
  };
}

function bustPoint(y: number, theta: number): Vec3 {
  const { rx, rz, cz, n } = section(y);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const e = 2 / n;
  return [rx * Math.sign(c) * Math.abs(c) ** e, y, cz + rz * Math.sign(s) * Math.abs(s) ** e];
}

/** Points spread by surface area over the bust, with outward normals. */
export function buildBust(count: number): { pos: Float32Array; nor: Float32Array } {
  const rand = mulberry(7);
  const STEPS = 600;
  const dy = (BUST_TOP - BUST_BOTTOM) / STEPS;
  const cdf = new Float32Array(STEPS);
  let total = 0;
  for (let i = 0; i < STEPS; i += 1) {
    const a = section(BUST_TOP - i * dy);
    const b = section(BUST_TOP - (i + 1) * dy);
    total += (a.rx + a.rz + b.rx + b.rz) * Math.hypot(dy, (b.rx + b.rz - a.rx - a.rz) / 2);
    cdf[i] = total;
  }
  const EPS = 0.004;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const pick = rand() * total;
    let lo = 0;
    let hi = STEPS - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((cdf[mid] ?? 0) < pick) lo = mid + 1; else hi = mid; }
    const y = BUST_TOP - (lo + rand()) * dy;
    const { rx, rz, cz } = section(y);
    const big = Math.max(rx, rz) || 1;
    let theta = 0;
    for (let tries = 0; tries < 12; tries += 1) {
      theta = rand() * Math.PI * 2;
      if (rand() * big <= Math.hypot(rx * Math.sin(theta), rz * Math.cos(theta))) break;
    }
    const p = bustPoint(y, theta);
    const a = bustPoint(y, theta + EPS);
    const b = bustPoint(y, theta - EPS);
    const c = bustPoint(y + EPS, theta);
    const d = bustPoint(y - EPS, theta);
    const tu: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const tv: Vec3 = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
    let n = normalize([tu[1] * tv[2] - tu[2] * tv[1], tu[2] * tv[0] - tu[0] * tv[2], tu[0] * tv[1] - tu[1] * tv[0]]);
    const out = p[0] * n[0] + (Math.max(0, y - 0.5) + 0.05) * n[1] + (p[2] - cz) * n[2];
    if (out < 0) n = [-n[0], -n[1], -n[2]];
    p[1] += BUST_LIFT;
    pos.set(p, i * 3);
    nor.set(n, i * 3);
  }
  return { pos, nor };
}

/* ───────────────────────────── Shaders ───────────────────────────── */

const VERT = `
attribute vec3 aPos;
attribute vec3 aNor;
attribute vec3 aSeed;
uniform vec2 uScale;
uniform float uSize;
uniform float uTime;
uniform vec2 uHead;
uniform float uRoll;
uniform vec2 uBody;
uniform float uLevel;
uniform float uListen;
uniform float uThink;
uniform float uSpeak;
uniform float uSleep;
uniform float uLightTheme;
varying float vAlpha;
varying vec3 vColor;
const float CAMERA = 5.0;
const float CHIN = ${BUST_LIFT.toFixed(3)};
const float DROP = ${DROP.toFixed(3)};

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

vec3 turn(vec3 v, vec2 by) {
  float cy = cos(by.x); float sy = sin(by.x);
  float cp = cos(by.y); float sp = sin(by.y);
  vec3 a = vec3(cy * v.x + sy * v.z, v.y, -sy * v.x + cy * v.z);
  return vec3(a.x, cp * a.y - sp * a.z, sp * a.y + cp * a.z);
}

void main() {
  vec3 n0 = normalize(aNor + 0.0001);
  float hy = aPos.y - CHIN;
  float head = smoothstep(0.08, 0.26, hy);
  float front = smoothstep(0.0, 0.6, n0.z);
  float around = atan(aPos.x, aPos.z);
  float glow = 0.0;
  float lift = 0.0;
  vec3 home = aPos;

  // LISTENING: sound enters at both sides of the head and spreads across the face; the
  // microphone's energy brightens it and lifts it off the surface.
  float heard = distance(vec3(abs(aPos.x), aPos.yz), vec3(0.34, CHIN + 0.5, 0.0));
  float spread = pow(0.5 + 0.5 * sin(heard * 26.0 - uTime * 6.0), 4.0) * exp(-heard * 0.9);
  float entry = exp(-heard * heard * 40.0);
  glow += uListen * (spread * (0.9 + uLevel * 1.5) + entry * (0.35 + uLevel * 0.9) + head * front * 0.12);
  lift += uListen * spread * uLevel * 0.08;

  // THINKING: bands of streaks circle the head at their own speeds; waves climb the body.
  float band = floor(hy * 10.0);
  float speed = (hash(band) - 0.5) * 5.0;
  float streak = pow(0.5 + 0.5 * sin(around * 2.0 + uTime * speed + hash(band + 7.0) * 6.283), 5.0);
  float climb = pow(0.5 + 0.5 * sin(aPos.y * 7.0 - uTime * 4.5), 10.0);
  glow += uThink * mix(climb * 0.55, streak * 1.1, head);
  lift += uThink * head * streak * 0.035 * (0.5 + aSeed.z);

  // SPEAKING: a small voice line where a mouth would be, opening with the voice's energy.
  float babble = abs(sin(uTime * 7.0) * sin(uTime * 2.3 + 1.0)) * (0.6 + 0.4 * sin(uTime * 13.0));
  float mouthX = aPos.x / 0.17;
  float lips = max(0.0, 1.0 - abs(mouthX));
  float wave = (0.008 + 0.06 * (0.35 + uLevel) * babble * abs(sin(aPos.x * 46.0 + uTime * 9.0))) * lips;
  glow += uSpeak * step(abs(aPos.y - (CHIN + 0.3)), wave) * front * 1.3;
  glow += uSpeak * head * front * 0.08 * uLevel;

  // PAUSED: a slow swell; the dimming is in the lighting.
  home *= 1.0 + uSleep * 0.012 * sin(uTime * 1.2);

  vec3 drift = vec3(
    sin(uTime * (0.5 + aSeed.x) + aSeed.y * 6.283),
    cos(uTime * (0.4 + aSeed.y) + aSeed.z * 6.283),
    sin(uTime * (0.45 + aSeed.z) + aSeed.x * 6.283)
  );
  vec3 p = home + drift * 0.007 + n0 * lift;

  // The head turns and tilts about the base of the neck; the body follows a little.
  float bend = smoothstep(-0.05, 0.3, hy);
  vec3 pivot = vec3(0.0, CHIN + 0.02, 0.0);
  p = turn(p - pivot, uHead * bend);
  vec3 n = turn(n0, uHead * bend);
  float cr = cos(uRoll * bend); float sr = sin(uRoll * bend);
  p = vec3(cr * p.x - sr * p.y, sr * p.x + cr * p.y, p.z) + pivot;
  n = vec3(cr * n.x - sr * n.y, sr * n.x + cr * n.y, n.z);
  p = turn(p, uBody);
  n = turn(n, uBody);

  float persp = CAMERA / (CAMERA - p.z);
  gl_Position = vec4((p.xy * persp - vec2(0.0, DROP)) * uScale, 0.0, 1.0);

  // A dark, glossy solid outlined in light: bright on the rim, dim where it faces the viewer.
  vec3 toCamera = normalize(vec3(-p.xy, CAMERA - p.z));
  float facing = dot(n, toCamera);
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float key = max(dot(n, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
  float bounce = max(dot(n, normalize(vec3(0.0, -0.85, 0.5))), 0.0);
  float light = 0.08 + 0.45 * key * key + 1.1 * rim + 0.7 * pow(bounce, 3.0);
  light *= 1.0 - 0.3 * max(uThink, uListen);
  light += glow;
  light *= mix(1.0, 0.3 + 0.14 * sin(uTime * 1.2), uSleep);
  light *= mix(0.1, 1.0, smoothstep(-0.2, 0.15, facing));
  light *= smoothstep(-1.0, -0.3, aPos.y);
  light *= 0.85 + 0.15 * sin(uTime * 1.3 + aSeed.x * 40.0);

  // Brand orange: deep ember in the dim grains, peach and cream where the light gathers.
  // On the light theme the palette is darker so it reads on the cream background.
  float hot = smoothstep(0.35, 1.25, light);
  vec3 darkTheme = mix(vec3(0.93, 0.40, 0.16), vec3(1.0, 0.83, 0.62), hot);
  vec3 lightTheme = mix(vec3(0.84, 0.36, 0.15), vec3(0.95, 0.52, 0.27), hot);
  vColor = mix(darkTheme, lightTheme, uLightTheme);
  gl_PointSize = max(1.0, uSize * (0.8 + 0.7 * light) * persp * (0.75 + 0.5 * aSeed.y));
  vAlpha = clamp(light * mix(1.0, 1.25, uLightTheme), 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.25, d) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`;

/* ───────────────────────────── Engine ───────────────────────────── */

const PATTERN: Record<OrbMood, 'uListen' | 'uThink' | 'uSpeak' | 'uSleep' | null> = {
  idle: null, listening: 'uListen', thinking: 'uThink', speaking: 'uSpeak', paused: 'uSleep'
};
const PATTERN_NAMES = ['uListen', 'uThink', 'uSpeak', 'uSleep'] as const;
/** How the head is held per mood: yaw, pitch (positive looks down), roll. */
const POSE: Record<OrbMood, [number, number, number]> = {
  idle: [0, 0, 0],
  listening: [0, 0.05, 0.12],
  thinking: [0.34, -0.16, 0],
  speaking: [0, 0.02, 0],
  paused: [0, 0.34, 0.1]
};

/** Figure units of height the canvas holds; the bust is ~2.1 tall. */
const UNITS_IN_VIEW = 3.3;

export function createVoiceFigure(canvas: HTMLCanvasElement, root: typeof globalThis = globalThis): VoiceOrb | null {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true }) as WebGLRenderingContext | null;
  if (!gl) return null;
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // Fewer grains on small screens, where the CPU springs cost the most; bigger grains make up.
  const small = (root.innerWidth || 1024) < 640;
  const count = small ? 16000 : 30000;
  const grain = Math.sqrt(70000 / count);
  const target = buildBust(count);
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const stiff = new Float32Array(count);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    stiff[i] = 14 + Math.random() * 26;
    for (let k = 0; k < 3; k += 1) seed[i * 3 + k] = Math.random();
  }
  // Arrival: loose dust that the springs assemble into the figure.
  for (let i = 0; i < count * 3; i += 1) pos[i] = (Math.random() - 0.5) * 6;
  let settled = false;

  const attribute = (name: string, data: Float32Array, usage: number) => {
    const buffer = gl.createBuffer();
    const location = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
    return buffer;
  };
  const posBuffer = attribute('aPos', pos, gl.DYNAMIC_DRAW);
  attribute('aNor', target.nor, gl.STATIC_DRAW);
  attribute('aSeed', seed, gl.STATIC_DRAW);

  const u = (name: string) => gl.getUniformLocation(program, name);
  const uScale = u('uScale');
  const uSize = u('uSize');
  const uTime = u('uTime');
  const uHead = u('uHead');
  const uRoll = u('uRoll');
  const uBody = u('uBody');
  const uLevel = u('uLevel');
  const uLightTheme = u('uLightTheme');
  const patternUniforms = PATTERN_NAMES.map((name) => u(name));
  const weights = PATTERN_NAMES.map(() => 0);

  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let mood: OrbMood = 'idle';
  let energy = 0;
  let shown = 0;
  let time = 0;
  let yaw = 0;
  let pitch = 0;
  let roll = 0;
  let last = 0;
  let frame: number | null = null;

  const lightTheme = () => root.document?.documentElement?.dataset?.theme === 'light';

  const settle = (dt: number) => {
    if (settled) return;
    const damp = Math.exp(-dt * 7);
    const tp = target.pos;
    let moving = 0;
    for (let i = 0; i < count; i += 1) {
      const k = (stiff[i] ?? 20) * dt;
      for (let j = i * 3, end = j + 3; j < end; j += 1) {
        const v = ((vel[j] ?? 0) + ((tp[j] ?? 0) - (pos[j] ?? 0)) * k) * damp;
        vel[j] = v;
        pos[j] = (pos[j] ?? 0) + v * dt;
        moving = Math.max(moving, Math.abs(v));
      }
    }
    if (moving < 0.0005) { pos.set(tp); settled = true; }
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
  };

  const ease = (dt: number) => {
    const k = Math.min(1, dt * 2.6);
    const active = PATTERN[mood];
    PATTERN_NAMES.forEach((name, i) => { weights[i] = (weights[i] ?? 0) + ((active === name ? 1 : 0) - (weights[i] ?? 0)) * k; });
    const [py, pp, pr] = POSE[mood];
    yaw += (py - yaw) * k;
    pitch += (pp - pitch) * k;
    roll += (pr - roll) * k;
    shown += (energy - shown) * Math.min(1, dt * (energy > shown ? 20 : 6));
  };

  const draw = () => {
    const ratio = Math.min(2, root.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const unit = Math.min(width, height) / UNITS_IN_VIEW;
    gl.uniform2f(uScale, (unit * 2) / width, (unit * 2) / height);
    gl.uniform1f(uSize, Math.max(1, (unit / ratio) * 0.0052 * grain) * ratio);
    gl.uniform1f(uTime, time);
    gl.uniform2f(uHead, yaw + Math.sin(time * 0.37) * 0.04, pitch + Math.sin(time * 0.29) * 0.02);
    gl.uniform1f(uRoll, roll);
    gl.uniform2f(uBody, Math.sin(time * 0.4) * 0.05, Math.sin(time * 0.31) * 0.02);
    gl.uniform1f(uLevel, shown);
    gl.uniform1f(uLightTheme, lightTheme() ? 1 : 0);
    patternUniforms.forEach((location, i) => gl.uniform1f(location, weights[i] ?? 0));
    gl.drawArrays(gl.POINTS, 0, count);
  };

  const loop = (now: number) => {
    const dt = last ? Math.min(0.033, (now - last) / 1000) : 0.016;
    last = now;
    time += dt;
    settle(dt);
    ease(dt);
    draw();
    frame = root.requestAnimationFrame(loop);
  };

  return {
    setEnergy(value) { energy = Math.max(0, Math.min(1, Number(value) || 0)); },
    setMood(next) { mood = next in POSE ? next : 'idle'; },
    start() { if (frame == null) { last = 0; frame = root.requestAnimationFrame(loop); } },
    stop() { if (frame != null) root.cancelAnimationFrame(frame); frame = null; },
    renderStill() {
      // Reduced motion: no arrival and no easing, just the settled frame of the current mood.
      if (!settled) { pos.set(target.pos); settled = true; gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos); }
      ease(1);
      shown = energy;
      draw();
    },
    destroy() {
      if (frame != null) root.cancelAnimationFrame(frame);
      frame = null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}
