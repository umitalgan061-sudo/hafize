/* Butterfly Kinetic: articulated 3D vector geometry. No raster deformation. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const rates = {idle:1, listening:1.18, thinking:1.38, speaking:1.52};
  const energies = {idle:.16, listening:.48, thinking:.66, speaking:.83};
  function outline(lower) {
    const start = lower ? [.035,.04] : [.035,-.025];
    const curves = lower
      ? [[.28,-.015,.74,-.025,.86,.16],[.96,.39,.66,.69,.40,.64],[.20,.59,.10,.25,.035,.04]]
      : [[.19,-.36,.61,-.80,.98,-.82],[1.12,-.69,1.01,-.36,.78,-.23],[.56,-.065,.20,.035,.035,-.025]];
    const points = [start];
    let [x,y]=start;
    for(const [ax,ay,bx,by,cx,cy] of curves){
      for(let i=1;i<=12;i++){
        const t=i/12,u=1-t;
        points.push([u*u*u*x+3*u*u*t*ax+3*u*t*t*bx+t*t*t*cx,u*u*u*y+3*u*u*t*ay+3*u*t*t*by+t*t*t*cy]);
      }
      x=cx;y=cy;
    }
    return points;
  }
  const meshes = [false,true].flatMap(lower => [-1,1].map(side => {
    const edge=outline(lower), anchor=lower?[.34,.25]:[.43,-.34];
    const rings=Array.from({length:7},(_,i)=>edge.map(([x,y])=>[anchor[0]+(x-anchor[0])*(i+1)/7,anchor[1]+(y-anchor[1])*(i+1)/7]));
    return {lower,side,edge,rings};
  }));
  function mount(host,{state,paused,motionOff,pulse,intensity=()=>1,onReady,onUnavailable=()=>{}}) {
    const canvas=host.querySelector('.hz-butterfly-live');
    let ctx;
    try { ctx=canvas?.getContext('2d',{alpha:true}); } catch { /* Keep the SVG visible. */ }
    if(!ctx){onUnavailable('context-unavailable');return {sync(){}};}
    let frame=0,prev=0,phase=0,rate=1,energy=.16,w=0,h=0,dpr=1,ready=false,lost=false,faulted=false;
    const resize=()=>{
      const rect=host.getBoundingClientRect();
      const nw=Math.round(rect.width),nh=Math.round(rect.height);
      if(nw<2||nh<2){w=h=0;return false;}
      const nd=Math.max(1,Math.min(1.5,window.devicePixelRatio||1));
      if(nw!==w||nh!==h||nd!==dpr){
        w=nw;h=nh;dpr=nd;
        ready=false;onUnavailable('resizing');
        canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
      }
      return true;
    };
    function draw(){
      if(w<2||h<2)return false;
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
      const unit=Math.min(w/2.40,h/1.88),cx=w/2,cy=h/2+unit*.04;
      const yaw=.19*Math.sin(phase*.47),pitch=.09*Math.cos(phase*.61);
      const sy=Math.sin(yaw),cY=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
      const project=(x,y,z)=>{
        const X=x*cY+z*sy,Z=-x*sy+z*cY;
        const Y=y*cp-Z*sp,depth=y*sp+Z*cp;
        const perspective=3.8/(3.8-depth);
        return [cx+X*unit*perspective,cy+Y*unit*perspective,depth];
      };
      const path=(points,close=false)=>{
        ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
        for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);
        if(close)ctx.closePath();
      };
      const stroke=(points,color,width,close=false)=>{
        path(points,close);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
      };
      ctx.lineCap='round';ctx.lineJoin='round';
      const orbit=(front)=>{
        const points=[];
        for(let i=0;i<=44;i++){
          const a=(front?0:Math.PI)+i*Math.PI/44;
          points.push(project(1.10*Math.cos(a),.23*Math.sin(a)-.04,.38*Math.sin(a)));
        }
        stroke(points,front?'rgba(107,181,236,.31)':'rgba(107,181,236,.16)',.75);
        ctx.fillStyle=front?'#ffc078':'#7bbcf4';
        for(let i=0;i<4;i++){
          const a=(front?0:Math.PI)+((phase*.19+i*.25)%1)*Math.PI;
          const [x,y]=project(1.10*Math.cos(a),.23*Math.sin(a)-.04,.38*Math.sin(a));
          ctx.beginPath();ctx.arc(x,y,1.15,0,TAU);ctx.fill();
        }
      };
      orbit(false);
      const surfaces=meshes.map(mesh=>{
        // The wings are rigid surfaces rotating about their root, not stretched pixels.
        const beat=Math.sin(phase+(mesh.lower?.42:0)+mesh.side*.08);
        const hinge=(mesh.lower?.23:.33)+(.27+energy*.26)*beat;
        const co=Math.cos(hinge),si=Math.sin(hinge);
        const transform=([x,y])=>project(mesh.side*x*co,y,x*si+(mesh.lower?-.035:.035));
        return {mesh,transform,depth:transform([.55,mesh.lower?.25:-.3])[2]};
      }).sort((a,b)=>a.depth-b.depth);
      for(const {mesh,transform} of surfaces){
        const edge=mesh.edge.map(transform),rings=mesh.rings.map(r=>r.map(transform));
        const root=transform([.035,0]),tip=transform(mesh.lower?[.68,.48]:[.98,-.82]);
        const gradient=ctx.createLinearGradient(root[0],root[1],tip[0],tip[1]);
        gradient.addColorStop(0,'rgba(255,137,45,.22)');
        gradient.addColorStop(.34,'rgba(45,124,205,.19)');
        gradient.addColorStop(1,'rgba(139,206,255,.055)');
        path(edge,true);ctx.fillStyle=gradient;ctx.fill();
        stroke(edge,'rgba(105,184,245,.36)',2.2,true);
        stroke(edge,'rgba(191,226,255,.92)',.85,true);
        for(let i=0;i<rings.length-1;i++){
          stroke(rings[i],i%2?'rgba(84,158,226,.20)':'rgba(119,191,244,.32)',.6,true);
        }
        for(let i=2;i<36;i+=3){
          stroke(rings.map(r=>r[i]),'rgba(116,184,238,.23)',.65);
          if(i%2===0)stroke([root,edge[i]],'rgba(255,174,87,.24)',.65);
        }
        // Stable surface-bound lattice; a light wave travels through its nodes.
        for(let band=0;band<3;band++){
          ctx.beginPath();
          for(let r=0;r<rings.length;r++){
            for(let i=1;i<36;i+=2){
              const wave=.5+.5*Math.cos(phase*1.7-r*.85+i*.29+(mesh.lower?.8:0));
              if(Math.min(2,Math.floor(wave*3))!==band)continue;
              const [x,y]=rings[r][i];
              const radius=(band===2?1.04:.65)*(mesh.lower?.85:1);
              ctx.moveTo(x+radius,y);ctx.arc(x,y,radius,0,TAU);
            }
          }
          ctx.fillStyle=['rgba(100,170,234,.46)','rgba(170,218,255,.80)','rgba(255,215,163,.94)'][band];ctx.fill();
        }
        const travel=(phase*.32+(mesh.lower?.27:0))%1;
        const position=travel*36,index=Math.min(35,Math.floor(position)),mix=position-index;
        stroke(rings.map(r=>[r[index][0]+(r[index+1][0]-r[index][0])*mix,r[index][1]+(r[index+1][1]-r[index][1])*mix]),'rgba(255,175,85,.86)',1.05);
      }
      orbit(true);
      const [bx,by]=project(0,0,.14);
      const glow=ctx.createRadialGradient(bx,by,0,bx,by,unit*.18);
      glow.addColorStop(0,'rgba(255,178,92,.65)');glow.addColorStop(1,'rgba(255,130,37,0)');
      ctx.fillStyle=glow;ctx.beginPath();ctx.arc(bx,by,unit*.18,0,TAU);ctx.fill();
      stroke([project(0,-.17,.12),project(0,.22,.12)],'#e78b3f',2.2);
      const accent=1.5+energy*.8+Math.max(0,pulse())*.8;
      for(let i=0;i<5;i++){
        const [x,y]=project(0,-.13+i*.077,.14);
        ctx.fillStyle=i===2?'#fff0cc':'#ffb05e';ctx.beginPath();ctx.arc(x,y,i===2?accent:1.1,0,TAU);ctx.fill();
      }
      return true;
    }
    function stop(){
      if(frame)cancelAnimationFrame(frame);
      frame=0;prev=0;
    }
    function unavailable(reason){
      ready=false;stop();onUnavailable(reason);
    }
    function paint(){
      try {
        if(!draw())return false;
        if(!ready){ready=true;onReady();}
        return true;
      } catch {
        faulted=true;unavailable('draw-failed');return false;
      }
    }
    function tick(now){
      frame=0;
      if(paused()||motionOff()||lost||faulted||w<2||h<2){prev=0;return;}
      const dt=prev?Math.min(.05,Math.max(0,(now-prev)/1000)):0;prev=now;
      const next=state(),smooth=1-Math.exp(-dt*7);
      rate+=((rates[next]||1)-rate)*smooth;
      energy+=((energies[next]||.16)-energy)*smooth;
      phase+=dt*5.4*rate*Math.max(.45,Math.min(1.6,intensity()));
      if(paint())frame=requestAnimationFrame(tick);
    }
    function sync(){
      if(paused()||lost||faulted||w<2||h<2){stop();return;}
      if(motionOff()){stop();paint();return;}
      // Paint before scheduling so a visible card never swaps to a blank canvas.
      if(!ready&&!paint())return;
      if(!frame)frame=requestAnimationFrame(tick);
    }
    const onResize=()=>{
      if(!resize()){unavailable('zero-size');return;}
      faulted=false;sync();
    };
    canvas.addEventListener('contextlost',()=>{lost=true;unavailable('context-lost');});
    canvas.addEventListener('contextrestored',()=>{lost=false;faulted=false;ready=false;onResize();});
    if(typeof ResizeObserver==='function')new ResizeObserver(onResize).observe(host);
    else window.addEventListener('resize',onResize,{passive:true});
    resize();sync();return {sync};
  }
  window.HafizeButterfly=Object.freeze({mount});
})();

/* Hafize portrait stage: the living image on the home "Sesli asistan" card.
 * Hafize designs this image itself in its mirror (see lib/self-portrait.ts):
 * the published look is public/hafize-self-portrait.json, one GLSL ES 1.00
 * function `vec4 hafizePortrait(vec2 p)` that this stage wraps in a fixed
 * shader and animates with the voice card's state classes (idle, listening,
 * thinking, speaking). Without a published portrait, or if it cannot compile,
 * a single matching rendered poster is shown in the home chamber.
 * It also exposes window.HafizePortrait so the mirror can compile, preview and
 * photograph candidate looks. Shaders cannot reach the DOM, storage or network;
 * the only request here is the same-origin portrait data file. Reduced motion
 * draws one still frame; hidden or off-screen it does not render. The
 * full-screen voice orb (voice-orb.ts / voice-visual.ts) is not touched.
 */
(() => {
  const orb = document.querySelector('.main .utility-rail .voice-card .voice-orb');
  if (!orb || orb.querySelector('canvas.hz-luminous-core')) return;
  const card = orb.closest('.voice-card');
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const STATES = ['idle', 'listening', 'thinking', 'speaking'];
  const ENERGY = { idle: 0.14, listening: 0.62, thinking: 0.48, speaking: 0.9 };
  const UNIFORMS = ['uRes', 'uTime', 'uFlow', 'uEnergy', 'uListen', 'uThink', 'uSpeak', 'uVoice', 'uLight', 'uPx'];
  const VERTEX = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const motionOff = () => reduced.matches || root.dataset.reducedMotion === 'true';
  const lightTheme = () => root.dataset.theme === 'light';
  const cardState = () => STATES.includes(card.dataset.dialogueState) ? card.dataset.dialogueState : card.classList.contains('speaking') ? 'speaking'
    : card.classList.contains('listening') ? 'listening'
    : card.classList.contains('thinking') ? 'thinking' : 'idle';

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

  // Canvas 2D fallback: the original lit dot sphere.
  function dotSphere(canvas) {
    let ctx;
    try { ctx = canvas.getContext('2d', { alpha: true }); } catch { ctx = null; }
    if (!ctx) return null;
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));
    const points = Array.from({ length: 920 }, (_, i) => {
      const y = 1 - 2 * (i + 0.5) / 920;
      const a = i * GOLDEN;
      const r = Math.sqrt(1 - y * y);
      return { x: r * Math.cos(a), y, z: r * Math.sin(a), phase: i * 2.399963 };
    });
    return {
      ok: true, name: 'canvas',
      draw(t, mix, deviceWidth, deviceHeight, light, dpr) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const width = deviceWidth / dpr, height = deviceHeight / dpr, energy = mix.energy;
        const cx = width / 2, cy = height / 2, unit = Math.min(width, height);
        const spin = t * 0.24, tilt = 0.39 + 0.12 * Math.sin(t * 0.48);
        const radius = unit * 0.343 * (1 + 0.018 * Math.sin(t * 1.2) + energy * 0.028 * Math.sin(t * 4.1));
        ctx.clearRect(0, 0, width, height);
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, unit * 0.49);
        glow.addColorStop(0, light ? 'rgba(190,75,28,.10)' : 'rgba(255,133,74,.16)');
        glow.addColorStop(1, 'rgba(225,108,54,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
        const projected = points.map((p) => {
          const wave = Math.sin(p.y * 10 + p.phase * 0.12 - t * (1.1 + energy * 1.4));
          const displacement = 1 + (0.018 + energy * 0.025) * wave;
          const x = p.x * Math.cos(spin) + p.z * Math.sin(spin);
          const z0 = p.z * Math.cos(spin) - p.x * Math.sin(spin);
          const y = p.y * Math.cos(tilt) - z0 * Math.sin(tilt);
          const z = p.y * Math.sin(tilt) + z0 * Math.cos(tilt);
          const perspective = 1 / (1 - z * 0.16);
          return { x: cx + x * radius * perspective * displacement, y: cy + y * radius * perspective * displacement, z, light: Math.max(0, -0.45 * x - 0.55 * y + 0.68 * z) };
        }).sort((a, b) => a.z - b.z);
        for (const p of projected) {
          const depth = (p.z + 1) / 2;
          const band = Math.pow(Math.max(0, Math.cos((p.y - cy) / radius * 7 + (p.x - cx) / radius * 3 - t * (1.3 + energy))), 9);
          const luminous = Math.min(1, 0.12 + p.light * 0.75 + band * 0.37);
          const size = unit * (0.003 + 0.0046 * depth + 0.0016 * band);
          const alpha = (0.13 + 0.72 * depth) * (0.66 + 0.34 * luminous);
          const red = light ? Math.round(174 + 55 * luminous) : 255;
          const green = Math.round((light ? 57 : 112) + (light ? 89 : 118) * luminous);
          const blue = Math.round((light ? 27 : 61) + (light ? 84 : 141) * luminous);
          ctx.fillStyle = 'rgba(' + red + ',' + green + ',' + blue + ',' + alpha.toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
          ctx.fill();
        }
      },
      lost: () => false,
      dispose() {}
    };
  }

  // Word boundaries reinforce the envelope; browsers without boundaries use a calm synthetic rhythm.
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
  function createView(host, glsl, { state = cardState, className = '', maxDpr = 1.75, allowFallback = true, onLost = null } = {}) {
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
        if (made.ok) renderer = made; else { log = made.log; if (allowFallback) { canvas.remove(); canvas = document.createElement('canvas'); canvas.className = className; canvas.setAttribute('aria-hidden', 'true'); host.append(canvas); } }
      }
      if (!renderer && allowFallback) renderer = dotSphere(canvas);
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

  // Default home identity uses articulated geometry; Ayna previews stay WebGL.
  orb.dataset.luminousCore = 'ready';
  const DEFAULT_ID = 'hafize-butterfly-presence-20261130';
  const RETIRED = new Set(['hafize-prism-flow-20261130','hafize-prism-dot-20261130','hafize-dialogue-identity-20261130','hafize-atelier-sculptural-20261130', 'hafize-vitra-liquid-glass-20261130', 'hafize-lumen-optical-20261130', 'hafize-eidolon-volumetric-20261130', 'hafize-aurel-ribbon-20261130', 'hafize-quantum-bloom-2026']);
  const status = card.querySelector('.hz-dialogue-status');
  const labels = {idle:'Seninle konuşmaya hazır', listening:'Seni dinliyorum', thinking:'Yanıtını hazırlıyorum', speaking:'Hafize konuşuyor'};
  let published = null;
  let home = null;
  let previewActive = false;
  let inputListening = false;
  let outputSpeaking = false;
  let readyDone = false;
  let updateButterflyRate = () => {};
  const dialogueState = () => inputListening || card.classList.contains('listening') ? 'listening'
    : outputSpeaking || card.classList.contains('speaking') ? 'speaking'
    : card.classList.contains('thinking') ? 'thinking' : 'idle';
  const renderDialogue = () => {
    const next = dialogueState();
    if (card.dataset.dialogueState !== next) {
      card.dataset.dialogueState = next;
      updateButterflyRate();
    }
    if (status && status.textContent !== labels[next]) status.textContent = labels[next];
  };
  document.addEventListener('hafize:voice-input-state', (event) => {
    if (event.detail?.source !== 'voice-input' || typeof event.detail.listening !== 'boolean') return;
    inputListening = event.detail.listening;
    renderDialogue();
  });
  document.addEventListener('hafize:voice-output-state', (event) => {
    if (event.detail?.source !== 'voice-output' || typeof event.detail.speaking !== 'boolean') return;
    outputSpeaking = event.detail.speaking;
    renderDialogue();
  });
  document.addEventListener('hafize:voice-output-progress', (event) => {
    if (event.detail?.source === 'voice-output' && Number(event.detail.charIndex) >= 0 && dialogueState() === 'speaking') lastVoiceBoundary = performance.now();
  });
  document.querySelector('#messageInput')?.addEventListener('input', () => {
    if (dialogueState() === 'listening') lastVoiceBoundary = performance.now();
  });
  const showRenderer = (ok, reason = '') => {
    card.dataset.cinematicRenderer = ok ? 'webgl' : 'native';
    orb.dataset.luminousRenderer = ok ? 'portrait' : 'canvas2d';
    updateButterflyRate();
    if (reason) card.dataset.cinematicReason = reason; else delete card.dataset.cinematicReason;
    if (published && !previewActive && (ok || published.id === DEFAULT_ID)) orb.dataset.portrait = published.id;
    else delete orb.dataset.portrait;
  };
  const startHome = (source) => {
    home?.dispose();
    home = null;
    if (!source) { showRenderer(false); return {ok:true, log:''}; }
    home = createView(orb, source, {className:'hz-luminous-core',maxDpr:1.6,allowFallback: false,
      onLost: () => showRenderer(false, 'context-lost')});
    showRenderer(home.ok, home.ok ? '' : home.log);
    return {ok:home.ok,log:home.log};
  };
  const restorePublished = () => startHome(!card.dataset.avatarSelection && published && published.id !== DEFAULT_ID && !RETIRED.has(published.id) ? published.glsl : null);
  document.addEventListener('hafize:avatar-changed',()=>{if(!previewActive)restorePublished();});
  const observer = new MutationObserver(() => { renderDialogue(); home?.sync(); updateButterflyRate(); });
  observer.observe(card, {attributes:true,attributeFilter:['class']});
  observer.observe(root, {attributes:true,attributeFilter:['data-theme','data-reduced-motion','data-voice-mode']});
  reduced.addEventListener?.('change', () => { home?.sync(); });
  document.addEventListener('visibilitychange', () => home?.sync());
  window.addEventListener('resize', () => home?.resize(), {passive:true});
  window.addEventListener('pageshow', () => { renderDialogue(); home?.resize(); home?.sync(); });
  renderDialogue();
  let inView = true;
  const butterfly = window.HafizeButterfly?.mount(orb, {
    state: dialogueState,
    paused: () => document.hidden || !inView || card.dataset.cinematicRenderer === 'webgl' || Boolean(card.dataset.avatarAppearance==='realistic' || (card.dataset.avatarSelection && card.dataset.avatarSelection!=='butterfly')),
    motionOff: () => motionOff() || card.dataset.avatarIntensity==='still' || matchMedia('(forced-colors: active)').matches,
    intensity:()=>card.dataset.avatarIntensity==='low'?.55:card.dataset.avatarIntensity==='high'?1.5:1,
    pulse: () => Math.max(0, 1 - (performance.now() - lastVoiceBoundary) / 240),
    onReady: () => { card.dataset.butterflyReady = 'true'; delete card.dataset.butterflyReason; },
    onUnavailable: reason => { card.dataset.butterflyReady = 'false'; card.dataset.butterflyReason = reason; }
  });
  const syncButterfly = () => {
    card.dataset.butterflyPaused = String(document.hidden || !inView);
    butterfly?.sync();
  };
  updateButterflyRate = syncButterfly;
  if (typeof IntersectionObserver === 'function') {
    const watcher = new IntersectionObserver(entries => {
      if (!entries.length) return;
      inView = entries[entries.length-1].isIntersecting;
      syncButterfly();
    });
    watcher.observe(card);
  }
  document.addEventListener('visibilitychange', syncButterfly);
  reduced.addEventListener?.('change', syncButterfly);
  document.addEventListener('hafize:avatar-motion',syncButterfly);
  window.addEventListener('pageshow', syncButterfly);
  syncButterfly();
  const ready = fetch('/hafize-self-portrait.json?v=butterfly-recovery-20261130', {cache:'no-store',credentials:'same-origin'})
    .then(response => response.ok ? response.json() : null)
    .catch(() => null)
    .then(doc => {
      if (doc && doc.schema === 'hafize.self-portrait.v1' && typeof doc.glsl === 'string' && typeof doc.id === 'string') published = Object.freeze(doc);
      restorePublished();
      readyDone = true;
      return published;
    }).catch(() => { showRenderer(false, 'startup-failed'); readyDone = true; return published; });

  window.HafizePortrait = Object.freeze({
    version: 1,
    ready,
    current: () => published ? { id: published.id, name: published.name, essence: published.essence, renderer: home?.renderer === 'portrait' && card.dataset.cinematicRenderer === 'webgl' ? 'portrait' : 'svg' } : null,
    test,
    sheet,
    mount: (host, glsl, options = {}) => {
      let fixed = typeof options.state === 'string' && STATES.includes(options.state) ? options.state : null;
      const started = performance.now();
      const view = createView(host, glsl, { className: options.className || '', maxDpr: 2, allowFallback: false, state: () => fixed || STATES[Math.floor((performance.now() - started) / 3600) % 4] });
      return { ok: view.ok, log: view.log, setState(next) { fixed = STATES.includes(next) ? next : null; }, state: () => fixed || STATES[Math.floor((performance.now() - started) / 3600) % 4], dispose: () => view.dispose() };
    },
    preview: (glsl) => {
      if (!readyDone) return {ok:false,log:'NOT_READY'};
      const checked = test(glsl);
      if (!checked.ok) return checked;
      previewActive = true;
      const result = startHome(glsl);
      if (!result.ok) { previewActive = false; delete orb.dataset.preview; restorePublished(); return result; }
      orb.dataset.preview = 'true';
      return result;
    },
    reset: () => {
      if (!previewActive) return;
      previewActive = false;
      delete orb.dataset.preview;
      restorePublished();
    }
  });
})();
