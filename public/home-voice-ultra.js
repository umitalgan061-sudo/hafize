/* Ultra home-only voice signature. The established portrait and full-screen
 * voice experience remain intact; this progressive layer upgrades the compact
 * home stage only when the WebGL portrait host accepts the new shader. */
(() => {
  const orb = document.querySelector('.main .utility-rail .voice-card .voice-orb');
  if (!orb || !window.HafizePortrait) return;
  Promise.all([
    window.HafizePortrait.ready,
    fetch('/hafize-ultra-portrait.json?v=neural-star-v2', { cache: 'no-cache', credentials: 'same-origin' }).then((response) => response.ok ? response.json() : null)
  ]).then(([, portrait]) => {
    if (!portrait || portrait.schema !== 'hafize.self-portrait.v1' || typeof portrait.glsl !== 'string') return;
    const tested = window.HafizePortrait.test(portrait.glsl);
    if (!tested.ok) return;
    const result = window.HafizePortrait.preview(portrait.glsl);
    if (!result.ok) { window.HafizePortrait.reset(); return; }
    orb.classList.add('hz-ultra-stage');
    orb.dataset.ultraPortrait = portrait.id;
    orb.closest('.voice-card')?.classList.add('hz-ultra-voice');
  }).catch(() => {});
})();
