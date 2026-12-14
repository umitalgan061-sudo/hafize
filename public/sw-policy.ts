const CACHE_PREFIX = 'hafize-shell-';
export const CURRENT_CACHE = `${CACHE_PREFIX}v282`;
export const SHELL_ASSETS = Object.freeze([
  "/",
  "/index.html",
  "/typed-build/release-update.js",
  "/typed-build/analysis-draft.js",
  "/offline.html",
  "/styles.css",
  "/browser-panel.css",
  "/premium.css",
  "/image-generation-visual.css",
  "/voice-output.css",
  "/screen-share.css",
  "/hands-free.css",
  "/voice-states.css",
  "/workspace-navigation.css",
  "/chat-composer-features.css",
  "/chat-history-search.css",
  "/chat-history-export.css",
  "/settings-workspace.css",
  "/chat-history-management.css",
  "/chat-drafts.css",
  "/conversation-workspace.css",
  "/conversation-workspace-keyboard.css",
  "/conversation-forks.css",
  "/message-workspace.css",
  "/prompt-library.css",
  "/system-readiness.css",
  "/prompt-library-smart-views.css",
  "/prompt-library-smart-views-extras.css",
  "/prompt-library-smart-views-safety.css",
  "/prompt-library-smart-fill.css",
  "/prompt-library-command-palette.css",
  "/composer-history.css",
  "/scheduled-tasks.css",
  "/scheduled-task-preview.css",
  "/scheduled-task-duplicate.css",
  "/scheduled-task-templates.css",
  "/scheduled-task-planning.css",
  "/scheduled-task-templates-backup.css",
  "/scheduled-task-status-summary.css",
  "/scheduled-task-preview-activity.css",
  "/scheduled-task-template-presets.css",
  "/scheduled-task-draft.css",
  "/scheduled-task-insights.css",
  "/scheduled-task-actions.css",
  "/scheduled-task-detail.css",
  "/hafize-runtime.css",
  "/chat-scroll.css",
  "/prompt-library-collections.css",
  "/prompt-library-revisions.css",
  "/github-workspace.css",
  "/github-workspace-extra.css",
  "/github-workspace-actions.css",
  "/github-workspace-details.css",
  "/github-workspace-write.css",
  "/connector-hub.css",
  "/model-preferences.css",
  "/workspace-backup.css",
  "/settings-privacy.css",
  "/agent-platform.css",
  "/typed-build/rich-content.js",
  "/typed-build/platform-panel.js",
  "/typed-build/auth.js",
  "/typed-build/app-shell.js",
  "/typed-build/image-generation-visual.js",
  "/typed-build/chat-history-management.js",
  "/typed-build/chat-composer-features.js",
  "/typed-build/markdown-renderer.js",
  "/typed-build/conversation-workspace.js",
  "/typed-build/conversation-forks.js",
  "/typed-build/message-workspace.js",
  "/typed-build/prompt-library.js",
  "/typed-build/prompt-library-smart-fill.js",
  "/typed-build/prompt-library-command-palette.js",
  "/typed-build/github-workspace.js",
  "/typed-build/github-app-ci-panel.js",
  "/typed-build/hafize-mirror.js",
  "/typed-build/github-workspace-extra.js",
  "/typed-build/github-workspace-actions.js",
  "/typed-build/github-workspace-details.js",
  "/typed-build/github-workspace-write.js",
  "/typed-build/prompt-library-smart-fill-hints.js",
  "/typed-build/scheduled-tasks.js",
  "/typed-build/scheduled-tasks-countdown.js",
  "/typed-build/voice-input.js",
  "/typed-build/voice-output.js",
  "/typed-build/nim-voice.js",
  "/typed-build/voice-visual.js",
  "/typed-build/voice-mode.js",
  "/typed-build/voice-settings.js",
  "/typed-build/task-notifications.js",
  "/typed-build/proactive-watch-ui.js",
  "/typed-build/watch-push-ui.js",
  "/typed-build/live-screen.js",
  "/typed-build/app-install.js",
  "/typed-build/hands-free.js",
  "/typed-build/hands-free-background-guard.js",
  "/typed-build/ui-shell.js",
  "/typed-build/app-runtime.js",
  "/typed-build/workspace-backup.js",
  "/typed-build/system-readiness-panel.js",
  "/typed-build/legacy-app.js",
  "/advanced-workspace.css",
  "/design-system.css",
  "/clean-ui.css",
  "/chat-markdown.css",
  "/polish.css",
  "/pwa-layout.css",
  "/account-console.css",
  "/studio.css",
  "/world-countries-110m.geojson",
  "/map-region-50m.geojson",
  "/map-places-50m.json",
  "/voice-mode.css",
  "/voice-settings.css",
  "/task-notifications.css",
  "/live-screen.css",
  "/desktop-agenda.css",
  "/stream-status.css",
  "/typed-build/chat-markdown.js",
  "/typed-build/chat-history-search.js",
  "/typed-build/settings-privacy.js",
  "/typed-build/workspace-navigation.js",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/piper-voices.json",
  "/theme-init.js",
  "/deferred-styles.js",
  "/composer-focus-guard.js",
  "/manifest.webmanifest",
  "/hafize.jpeg",
  "/original-hero.js",
  "/original-hero-pixels.js",
  "/original-hero-bootstrap.js",
  "/home-voice-luminous-core.js",
  "/typed-build/animal-avatar-settings.js",
  "/animal-avatar.css",
  "/avatars/realistic-v1/pack-0.webp",
  "/avatars/realistic-v1/pack-1.webp",
  "/avatars/realistic-v1/pack-2.webp",
  "/hafize-self-portrait.json",
  "/hero-donus.bin"
]);
const SHELL_PATHS = new Set(SHELL_ASSETS);

function readHeader(headers: Headers | Record<string, string> | undefined, name: string): string {
  if (!headers) return '';
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) || '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === target) return String(value ?? '');
  return '';
}

export function isSameOriginUrl(url: string, origin: string): boolean {
  if (!origin) return false;
  try { return new URL(url, origin).origin === origin; } catch { return false; }
}

export function pathnameFor(url: string, origin: string): string {
  try { return new URL(url, origin).pathname; } catch { return ''; }
}

export type CacheStrategy = 'ignore' | 'network-only' | 'navigation' | 'shell';

export function classifyRequest(request: Pick<Request, 'method'|'url'|'mode'|'headers'>, origin: string): CacheStrategy {
  if (!request || String(request.method || 'GET').toUpperCase() !== 'GET') return 'ignore';
  if (!isSameOriginUrl(request.url, origin)) return 'ignore';
  if (readHeader(request.headers, 'range')) return 'ignore';
  const pathname = pathnameFor(request.url, origin);
  if (!pathname) return 'ignore';
  if (pathname.startsWith('/api/') || pathname==='/release.json') return 'network-only';
  if (request.mode === 'navigate' || readHeader(request.headers, 'accept').toLowerCase().includes('text/html')) return 'navigation';
  if (SHELL_PATHS.has(pathname)) return 'shell';
  return 'network-only';
}

export function shouldDeleteCache(cacheName: unknown): boolean {
  return typeof cacheName === 'string' && cacheName.startsWith(CACHE_PREFIX) && cacheName !== CURRENT_CACHE;
}

export const SW_POLICY_LIMITS = Object.freeze({ cacheVersion: CURRENT_CACHE, assetCount: SHELL_ASSETS.length });

/** Only the app's own notice route may be opened from a notification. */
export function safeNoticeLink(raw:unknown,origin:string):string{
  if(typeof raw!=='string')return '/?bildirim=1';
  try{const u=new URL(raw,origin);const id=u.searchParams.get('bildirim')||'';if(u.origin===origin&&u.pathname==='/'&&(id==='1'||/^bildirim-[A-Za-z0-9_-]{1,100}$/.test(id)))return '/?bildirim='+encodeURIComponent(id);}catch{}
  return '/?bildirim=1';
}
