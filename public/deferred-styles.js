// Stylesheets of panels that are closed on first paint (scheduled tasks, prompt
// library, GitHub workspace, settings sections...) are linked with
// media="print" and data-deferred-style, so they download without blocking the
// first screen. Here they become normal stylesheets right after parsing; their
// place in the document, and so the cascade order, does not change.
(function () {
  function enable() {
    var links = document.querySelectorAll('link[rel="stylesheet"][data-deferred-style]');
    for (var i = 0; i < links.length; i += 1) links[i].media = 'all';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enable, { once: true });
  else enable();
})();
