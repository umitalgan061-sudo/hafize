/* Progressive cinematic home stage. The fullscreen voice UI is not touched. */
(() => {
  const orb = document.querySelector('.main .utility-rail .voice-card .voice-orb');
  const portraitHost = window.HafizePortrait;
  const card = orb?.closest('.voice-card');
  const wrap = orb?.closest('.voice-orb-wrap');
  if (!orb || !card || !wrap || !portraitHost || orb.dataset.ultraPortrait) return;
  const clearStage = () => {
    orb.classList.remove('hz-ultra-stage');
    card.classList.remove('hz-ultra-voice');
    delete orb.dataset.ultraPortrait;
    wrap.querySelector('.hz-star-caption')?.remove();
  };
  Promise.all([
    portraitHost.ready,
    fetch('/hafize-ultra-portrait.json?v=neural-star-v3', { cache: 'no-cache', credentials: 'same-origin' }).then((response) => response.ok ? response.json() : null)
  ]).then(([, portrait]) => {
    if (!portrait || portrait.schema !== 'hafize.self-portrait.v1' || typeof portrait.id !== 'string' || typeof portrait.glsl !== 'string') return;
    if (!portraitHost.test(portrait.glsl).ok) return;
    if (!portraitHost.preview(portrait.glsl).ok) { portraitHost.reset(); return; }
    const canvas = orb.querySelector('canvas.hz-luminous-core');
    if (!canvas) { portraitHost.reset(); return; }
    const caption = document.createElement('div');
    caption.className = 'hz-star-caption';
    caption.setAttribute('aria-hidden', 'true');
    caption.textContent = 'NEURAL STAR';
    wrap.append(caption);
    canvas.addEventListener('webglcontextlost', clearStage, { once: true });
    orb.classList.add('hz-ultra-stage');
    orb.dataset.ultraPortrait = portrait.id;
    card.classList.add('hz-ultra-voice');
  }).catch(clearStage);
})();
