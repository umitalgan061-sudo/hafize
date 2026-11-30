/* The home chamber is rendered in HTML; WebGL is an optional enhancement. */
(() => {
  const orb = document.querySelector('.main .utility-rail .voice-card .voice-orb');
  const card = orb?.closest('.voice-card');
  if (!orb || !card) return;
  const host = window.HafizePortrait;
  const fallback = (reason) => {
    orb.classList.remove('hz-ultra-stage');
    delete orb.dataset.ultraPortrait;
    card.dataset.cinematicRenderer = 'fallback';
    card.dataset.cinematicReason = reason;
  };
  if (!host) { fallback('host-unavailable'); return; }
  card.dataset.cinematicRenderer = 'loading';
  Promise.all([
    host.ready,
    fetch('/hafize-ultra-portrait.json?v=neural-star-v3', { cache: 'no-cache', credentials: 'same-origin' })
      .then(response => { if (!response.ok) throw new Error('portrait-http-' + response.status); return response.json(); })
  ]).then(([, portrait]) => {
    if (portrait?.schema !== 'hafize.self-portrait.v1' || portrait.id !== 'hafize-ultra-neural-star-v3' || typeof portrait.glsl !== 'string') {
      fallback('portrait-invalid'); return;
    }
    const tested = host.test(portrait.glsl);
    if (!tested.ok) { fallback('shader-test-failed'); return; }
    if (!host.preview(portrait.glsl).ok) { host.reset(); fallback('shader-install-failed'); return; }
    const canvas = orb.querySelector('canvas.hz-luminous-core');
    if (!canvas) { host.reset(); fallback('canvas-missing'); return; }
    canvas.addEventListener('webglcontextlost', () => fallback('context-lost'), { once: true });
    orb.classList.add('hz-ultra-stage');
    orb.dataset.ultraPortrait = portrait.id;
    card.dataset.cinematicRenderer = 'webgl';
    delete card.dataset.cinematicReason;
  }).catch(() => fallback('portrait-load-failed'));
})();
