// Render is the canonical application origin. Firebase HTML is a navigation
// fallback for legacy SPA paths, never a separate app. (This lived in an inline
// script that the Content-Security-Policy blocked; an external file may run.)
if (location.hostname === 'hafize-ua.web.app' || location.hostname === 'hafize-ua.firebaseapp.com') {
  location.replace('https://hafize-free.onrender.com' + location.pathname + location.search + location.hash);
}
// Applies the saved theme before first paint. ui-shell.ts (a deferred module) owns the theme
// afterwards; without this, dark-mode users saw a light frame on every load. Same rule as
// resolveTheme(): a stored "dark"/"light" wins, otherwise follow the system setting.
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('hafize.theme.v1');
    if (saved === 'dark' || saved === 'light') theme = saved;
    else if (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
  } catch (e) {}
  document.documentElement.dataset.theme = theme;
  // Start with the stable focused layout; only an explicit new preference enables advanced mode.
  var layout = 'focused';
  try {
    if (localStorage.getItem('hafize.ui-layout.v2') === 'classic') layout = 'classic';
  } catch (e) {}
  document.documentElement.dataset.hafizeLayout = layout;
})();

/* Installed Hafize: suppress accidental page zoom, not scrolling, typing or
 * OS accessibility magnification. Browser tabs keep normal accessibility zoom. */
(function () {
  var modes = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: window-controls-overlay)');
  function installed() { return modes.matches || navigator.standalone === true; }
  var viewport = document.querySelector('meta[name="viewport"]');
  var original = viewport && viewport.content;
  function sync() {
    document.documentElement.toggleAttribute('data-hafize-installed', installed());
    if (viewport) viewport.content = installed() ? 'width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover' : original;
  }
  sync();
  if (modes.addEventListener) modes.addEventListener('change', sync);
  else if (modes.addListener) modes.addListener(sync);
  window.addEventListener('pageshow', sync);
  function stop(e) { if (installed() && e.cancelable) e.preventDefault(); }
  function multi(e) { if (e.touches && e.touches.length > 1) stop(e); }
  document.addEventListener('touchstart', multi, {capture:true,passive:false});
  document.addEventListener('touchmove', multi, {capture:true,passive:false});
  ['gesturestart','gesturechange','gestureend'].forEach(function (name) {
    document.addEventListener(name, stop, {capture:true,passive:false});
  });
  document.addEventListener('wheel', function (e) { if (e.ctrlKey || e.metaKey) stop(e); }, {capture:true,passive:false});
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && ['+','=','-','0','Add','Subtract'].includes(e.key)) stop(e);
  }, true);
})();
