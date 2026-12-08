/* Voice-card state bridge; shader rendering is restricted to the separate Mirror studio. */
(() => {
  const card = document.querySelector('.main .utility-rail .voice-card');
  if (!card) return;
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const STATES = ['idle', 'listening', 'thinking', 'speaking'];
  const ENERGY = { idle: 0.14, listening: 0.62, thinking: 0.48, speaking: 0.9 };
  const UNIFORMS = ['uRes', 'uTime', 'uFlow', 'uEnergy', 'uListen', 'uThink', 'uSpeak', 'uVoice', 'uLight', 'uPx'];
  const VERTEX = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const motionOff = () => reduced.matches || root.dataset.reducedMotion === 'true';
  const lightTheme = () => root.dataset.theme === 'light';
  const cardState = () => 'idle';

  // The exact wrapper of lib/self-portrait.ts portraitShaderSource().
  function shaderSource(glsl) {
    return ['#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
      'uniform vec2 uRes;', 'uniform float uTime;', 'uniform float uFlow;', 'uniform float uEnergy;', 'uniform float uListen;',
      'uniform float uThink;', 'uniform float uSpeak;', 'uniform float uVoice;', 'uniform float uLight;', 'uniform float uPx;',
      '#line 1', glsl, 'void main(){', '  float s=0.5*min(uRes.x,uRes.y);',
      '  vec4 c=clamp(hafizePortrait((gl_FragCoord.xy-0.5*uRes)/s),0.0,1.0);', '  gl_FragColor=vec4(c.rgb*c.a,c.a);', '}'].join('\n');
  }

  // Compiles a portrait on a canvas. Returns { ok, log } or a renderer.
  function glPortrait(canvas, glsl, preserve) {
    let gl = null;
    const options = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: Boolean(preserve), powerPreference: 'low-power' };
    try { gl = canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options); } catch { gl = null; }
    if (!gl) return { ok: false, log: 'WEBGL_UNAVAILABLE' };
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return { shader: s };
      const log = String(gl.getShaderInfoLog(s) || 'COMPILE_FAILED');
      gl.deleteShader(s);
      return { log };
    };
    if (typeof glsl !== 'string' || !/hafizePortrait/.test(glsl)) return { ok: false, log: 'NO_PORTRAIT' };
    const vs = shader(gl.VERTEX_SHADER, VERTEX);
    const fs = shader(gl.FRAGMENT_SHADER, shaderSource(glsl));
    if (!vs.shader || !fs.shader) { if (vs.shader) gl.deleteShader(vs.shader); if (fs.shader) gl.deleteShader(fs.shader); return { ok: false, log: fs.log || vs.log }; }
    const program = gl.createProgram();
    gl.attachShader(program, vs.shader);
    gl.attachShader(program, fs.shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = String(gl.getProgramInfoLog(program) || 'LINK_FAILED');
      gl.deleteProgram(program); gl.deleteShader(vs.shader); gl.deleteShader(fs.shader);
      return { ok: false, log };
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const uniform = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    return {
      ok: true, name: 'portrait',
      draw(t, mix, width, height, light) {
        gl.viewport(0, 0, width, height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const set = (name, value) => { if (uniform[name]) gl.uniform1f(uniform[name], value); };
        if (uniform.uRes) gl.uniform2f(uniform.uRes, width, height);
        set('uTime', t); set('uFlow', mix.flow); set('uEnergy', mix.energy);
        set('uListen', mix.listening); set('uThink', mix.thinking); set('uSpeak', mix.speaking); set('uVoice', mix.voice);
        set('uLight', light ? 1 : 0); set('uPx', 2 / Math.max(1, Math.min(width, height)));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      lost: () => gl.isContextLost(),
      dispose() {
        try { gl.deleteBuffer(buffer); gl.deleteProgram(program); gl.deleteShader(vs.shader); gl.deleteShader(fs.shader); gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already gone */ }
      }
    };
  }

  let lastVoiceBoundary = -Infinity;
  function createMix() {
    const mix = { flow: 3.2, energy: 0.14, idle: 1, listening: 0, thinking: 0, speaking: 0, voice: 0.6 };
    let voiceTarget = 0.6, nextSyllable = 0, clock = 0;
    mix.settle = (state, dt, instant) => {
      clock += dt;
      const k = instant ? 1 : 1 - Math.exp(-dt * 4.2);
      for (const name of STATES) mix[name] += ((state === name ? 1 : 0) - mix[name]) * k;
      mix.energy += (ENERGY[state] - mix.energy) * k;
      if (state === 'speaking') {
        if (clock >= nextSyllable) { voiceTarget = 0.35 + Math.random() * 0.65; nextSyllable = clock + 0.09 + Math.random() * 0.12; }
      } else voiceTarget = 0.6;
      const boundaryPulse = state === 'speaking' && !instant ? Math.max(0, 1 - (performance.now() - lastVoiceBoundary) / 240) : 0;
      mix.voice += (Math.max(voiceTarget, boundaryPulse) - mix.voice) * (instant ? 1 : 1 - Math.exp(-dt * 14));
      // Flow clock: drifting motion runs faster with energy and while thinking.
      mix.flow += dt * (0.42 + 0.9 * mix.energy + 0.9 * mix.thinking);
    };
    return mix;
  }
  const settled = (state) => {
    const mix = createMix();
    mix.settle(state, 0, true);
    mix.voice = state === 'speaking' ? 0.85 : 0.6;
    return mix;
  };

  // A self-running view (the home card or the mirror's large preview).
  function createView(host, glsl, { state = cardState, className = '', maxDpr = 1.75, allowFallback = false, onLost = null } = {}) {
    let canvas = null, renderer = null, frame = 0, last = 0, elapsed = 6.5, visible = true;
    let width = 0, height = 0, dpr = 1, disposed = false, log = '';
    const mix = createMix();
    const install = (source) => {
      renderer?.dispose();
      canvas?.remove();
      canvas = document.createElement('canvas');
      canvas.className = className;
      canvas.setAttribute('aria-hidden', 'true');
      const installedCanvas = canvas;
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        if (canvas !== installedCanvas || disposed) return;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        if (allowFallback) install(null); else onLost?.();
      });
      host.append(canvas);
      renderer = null;
      if (source) {
        const made = glPortrait(canvas, source, false);
        if (made.ok) renderer = made; else log = made.log;
      }
      width = 0;
      ro?.disconnect(); ro?.observe(canvas);
      resize();
      return Boolean(renderer && renderer.name === 'portrait');
    };
    const canRun = () => !disposed && visible && !document.hidden && width > 0 && height > 0 && renderer;
    const draw = () => { if (canRun()) renderer.draw(elapsed, mix, canvas.width, canvas.height, lightTheme(), dpr); };
    function tick(now) {
      frame = 0;
      if (!canRun() || motionOff() || renderer.lost()) return;
      const interval = state() === 'idle' && mix.idle > 0.97 ? 32 : 15;
      if (!last || now - last >= interval) {
        const dt = last ? Math.min(now - last, 80) / 1000 : 0;
        elapsed += dt; last = now;
        mix.settle(state(), dt, false);
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      last = 0;
      if (!canRun()) return;
      if (motionOff()) { mix.settle(state(), 0, true); draw(); return; }
      draw();
      frame = requestAnimationFrame(tick);
    }
    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const nextDpr = Math.min(window.devicePixelRatio || 1, renderer?.name === 'portrait' ? maxDpr : 2);
      if (rect.width === width && rect.height === height && dpr === nextDpr) return;
      width = rect.width; height = rect.height; dpr = nextDpr;
      if (width && height) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
      sync();
    }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => { visible = entries[0]?.isIntersecting ?? true; sync(); }) : null;
    io?.observe(host);
    const ok = install(glsl);
    return {
      ok, log,
      get renderer() { return renderer?.name || 'none'; },
      swap(source) { const done = install(source); return { ok: done, log }; },
      sync, resize,
      dispose() { disposed = true; if (frame) cancelAnimationFrame(frame); renderer?.dispose(); ro?.disconnect(); io?.disconnect(); canvas?.remove(); }
    };
  }

  // The mirror: one picture of every state on both themes for Hafize to look at,
  // plus plain measurements of each frame (how much of the card the figure fills,
  // how far it reaches, how well it stands out, how different the states are).
  async function sheet(glsl, { time = 7.2 } = {}) {
    const tileW = 276, tileH = 225, pad = 6;
    const out = document.createElement('canvas');
    out.width = tileW * 4 + pad * 5; out.height = tileH * 2 + pad * 3;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    const gl = document.createElement('canvas');
    gl.width = tileW; gl.height = tileH;
    const renderer = glPortrait(gl, glsl, true);
    if (!renderer.ok) return { ok: false, log: renderer.log };
    const names = { idle: 'Boşta', listening: 'Dinliyor', thinking: 'Düşünüyor', speaking: 'Konuşuyor' };
    const BG = { dark: [31, 31, 34], light: [247, 243, 238] };
    const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const tiles = [];
    const samples = {};
    ctx.fillStyle = '#2b2b30'; ctx.fillRect(0, 0, out.width, out.height);
    [false, true].forEach((light, row) => {
      const theme = light ? 'light' : 'dark';
      STATES.forEach((state, col) => {
        const x = pad + col * (tileW + pad), y = pad + row * (tileH + pad);
        ctx.fillStyle = light ? '#f7f3ee' : '#1f1f22';
        ctx.fillRect(x, y, tileW, tileH);
        const mix = settled(state);
        mix.flow = 3.2 + time * (0.42 + 0.9 * mix.energy + 0.9 * mix.thinking);
        renderer.draw(time, mix, tileW, tileH, light, 1.5);
        ctx.drawImage(gl, x, y);
        const data = ctx.getImageData(x, y, tileW, tileH).data;
        const bg = BG[theme], bgL = luma(bg[0], bg[1], bg[2]);
        let covered = 0, total = 0, contrast = 0, minX = tileW, maxX = -1, minY = tileH, maxY = -1;
        const sample = [];
        for (let py = 0; py < tileH; py += 2) for (let px = 0; px < tileW; px += 2) {
          const i = (py * tileW + px) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          total += 1;
          sample.push(r, g, b);
          if (Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) > 16) {
            covered += 1; contrast += Math.abs(luma(r, g, b) - bgL);
            if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
          }
        }
        samples[theme + state] = sample;
        tiles.push({ state, theme, coverage: covered / total, width: maxX < 0 ? 0 : (maxX - minX + 2) / tileW, height: maxY < 0 ? 0 : (maxY - minY + 2) / tileH, contrast: covered ? Math.min(1, contrast / covered) : 0 });
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.fillStyle = light ? 'rgba(40,40,44,.6)' : 'rgba(255,255,255,.6)';
        ctx.fillText(names[state], x + 8, y + 18);
      });
    });
    renderer.dispose();
    const base = samples.darkidle;
    let diff = 0, count = 0;
    for (const state of ['listening', 'thinking', 'speaking']) {
      const other = samples['dark' + state];
      for (let i = 0; i < base.length; i += 1) { diff += Math.abs(base[i] - other[i]) / 255; count += 1; }
    }
    const metrics = { tiles: tiles.map((t) => ({ ...t, coverage: Math.round(t.coverage * 1000) / 1000, width: Math.min(1, Math.round(t.width * 1000) / 1000), height: Math.min(1, Math.round(t.height * 1000) / 1000), contrast: Math.round(t.contrast * 1000) / 1000 })), distinct: Math.round((count ? diff / count : 0) * 1000) / 1000 };
    // Hosted vision endpoints reject large inline images.
    let dataUrl = out.toDataURL('image/jpeg', 0.86);
    if (dataUrl.length > 220000) dataUrl = out.toDataURL('image/jpeg', 0.7);
    return { ok: true, dataUrl, width: out.width, height: out.height, metrics };
  }

  function test(glsl) {
    const scratch = document.createElement('canvas');
    scratch.width = 16; scratch.height = 16;
    const made = glPortrait(scratch, glsl, false);
    if (made.ok) made.dispose();
    return { ok: Boolean(made.ok), log: made.ok ? '' : made.log };
  }


  const status = card.querySelector('.hz-dialogue-status');
  const labels = {idle:'Seninle konuşmaya hazır', listening:'Seni dinliyorum', thinking:'Yanıtını hazırlıyorum', speaking:'Hafize konuşuyor'};
  let inputListening = false, outputSpeaking = false;
  const renderDialogue = () => {
    const next = inputListening || card.classList.contains('listening') ? 'listening'
      : outputSpeaking || card.classList.contains('speaking') ? 'speaking'
      : card.classList.contains('thinking') ? 'thinking' : 'idle';
    if (card.dataset.dialogueState !== next) card.dataset.dialogueState = next;
    if (status && status.textContent !== labels[next]) status.textContent = labels[next];
  };
  document.addEventListener('hafize:voice-input-state', event => {
    if (event.detail?.source !== 'voice-input' || typeof event.detail.listening !== 'boolean') return;
    inputListening = event.detail.listening; renderDialogue();
  });
  document.addEventListener('hafize:voice-output-state', event => {
    if (event.detail?.source !== 'voice-output' || typeof event.detail.speaking !== 'boolean') return;
    outputSpeaking = event.detail.speaking; renderDialogue();
  });
  new MutationObserver(renderDialogue).observe(card,{attributes:true,attributeFilter:['class']});
  window.addEventListener('pageshow',renderDialogue);
  renderDialogue();

  let published = null;
  const ready = fetch('/hafize-self-portrait.json', {cache:'no-store',credentials:'same-origin'})
    .then(r => r.ok ? r.json() : null).then(doc => {
      if (doc?.schema === 'hafize.self-portrait.v1' && typeof doc.id === 'string' && typeof doc.glsl === 'string') published = Object.freeze(doc);
      return published;
    }).catch(() => null);
  window.HafizePortrait = Object.freeze({
    version: 1, ready,
    current: () => published ? {id:published.id,name:published.name,essence:published.essence,renderer:'studio'} : null,
    test, sheet,
    mount: (host, glsl, options = {}) => {
      if (!host?.closest('.hz-mirror')) return {ok:false,log:'STUDIO_ONLY',setState(){},state:()=> 'idle',dispose(){}};
      let fixed = STATES.includes(options.state) ? options.state : null;
      const started = performance.now();
      const state = () => fixed || STATES[Math.floor((performance.now() - started) / 3600) % 4];
      const view = createView(host, glsl, {className:options.className || '',maxDpr:2,allowFallback:false,state});
      return {ok:view.ok,log:view.log,setState(next){fixed=STATES.includes(next)?next:null;},state,dispose:()=>view.dispose()};
    }
  });
})();
