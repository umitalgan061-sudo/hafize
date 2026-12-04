import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { cpSync, mkdirSync } from 'node:fs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

const typedDevEntryPlugin = (): Plugin => ({
  name: 'hafize-typed-dev-entries',
  transformIndexHtml(html, context) {
    if (!context.server) return html;
    return html
      .replaceAll('/typed-build/file-analysis.js', '/typed/file-analysis.ts')
      .replaceAll('/typed-build/analysis-draft.js', '/typed/analysis-draft.ts')
      .replaceAll('/typed-build/task-plan.js', '/typed/task-plan.ts')
      .replaceAll('/typed-build/studio.js', '/typed/studio.ts')
      .replaceAll('/typed-build/auth.js', '/typed/auth.ts')
      .replaceAll('/typed-build/app-shell.js', '/typed/app-shell.ts')
      .replaceAll('/typed-build/ui-shell.js', '/typed/ui-shell.ts')
      .replaceAll('/typed-build/voice-input.js', '/typed/voice-input.ts')
      .replaceAll('/typed-build/markdown-renderer.js', '/markdown-renderer.ts')
      .replaceAll('/typed-build/conversation-workspace.js', '/conversation-workspace.ts')
      .replaceAll('/typed-build/conversation-forks.js', '/typed/conversation-forks.ts')
      .replaceAll('/typed-build/message-workspace.js', '/typed/message-workspace.ts')
      .replaceAll('/typed-build/prompt-library.js', '/typed/prompt-library.ts')
      .replaceAll('/typed-build/scheduled-tasks.js', '/typed/scheduled-tasks.ts')
      .replaceAll('/typed-build/voice-output.js', '/typed/voice-output.ts')
      .replaceAll('/typed-build/voice-visual.js', '/typed/voice-visual.ts')
      .replaceAll('/typed-build/voice-mode.js', '/typed/voice-mode.ts')
      .replaceAll('/typed-build/voice-settings.js', '/typed/voice-settings.ts')
      .replaceAll('/typed-build/animal-avatar-settings.js', '/typed/animal-avatar-settings.ts')
      .replaceAll('/typed-build/task-notifications.js', '/typed/task-notifications.ts')
      .replaceAll('/typed-build/live-screen.js', '/typed/live-screen.ts')
      .replaceAll('/typed-build/app-install.js', '/typed/app-install.ts')
      .replaceAll('/typed-build/release-update.js', '/typed/release-update.ts')
      .replaceAll('/typed-build/app-runtime.js', '/typed/app-runtime.ts')
      .replaceAll('/typed-build/prompt-library-smart-fill.js', '/prompt-library-smart-fill.ts')
      .replaceAll('/typed-build/prompt-library-command-palette.js', '/prompt-library-command-palette.ts')
      .replaceAll('/typed-build/scheduled-tasks-countdown.js', '/scheduled-tasks-countdown.ts')
      .replaceAll('/typed-build/prompt-library-smart-fill-hints.js', '/prompt-library-smart-fill-hints.ts')
      .replaceAll('/typed-build/github-workspace.js', '/github-workspace.ts')
      .replaceAll('/typed-build/github-workspace-extra.js', '/github-workspace-extra.ts')
      .replaceAll('/typed-build/github-workspace-actions.js', '/github-workspace-actions.ts')
      .replaceAll('/typed-build/github-workspace-details.js', '/github-workspace-details.ts')
      .replaceAll('/typed-build/github-workspace-write.js', '/github-workspace-write.ts')
      .replaceAll('/typed-build/workspace-backup.js', '/typed/workspace-backup.ts')
      .replaceAll('/typed-build/system-readiness-panel.js', '/system-readiness-panel.ts')
      .replaceAll('/typed-build/chat-composer-features.js', '/typed/chat-composer-features.ts')
      .replaceAll('/typed-build/chat-history-search.js', '/typed/chat-history-search.ts')
      .replaceAll('/typed-build/chat-history-management.js', '/typed/chat-history-management.ts')
      .replaceAll('/typed-build/hands-free-background-guard.js', '/typed/hands-free-background-guard.ts')
      .replaceAll('/typed-build/workspace-navigation.js', '/typed/workspace-navigation.ts')
      .replaceAll('/typed-build/rich-content.js', '/typed/rich-content.ts')
      .replaceAll('/typed-build/platform-panel.js', '/typed/platform-panel.ts')
      .replaceAll('/typed-build/hafize-mirror.js', '/typed/hafize-mirror.ts');
  }
});

// Files the browser loads by URL at runtime (KaTeX stylesheet + fonts, the pdf.js worker) are
// copied next to the build output instead of being bundled.
const vendorAssetsPlugin = (): Plugin => ({
  name: 'hafize-vendor-assets',
  apply: 'build',
  closeBundle() {
    const out = resolve(ROOT, 'public/typed-build/vendor');
    mkdirSync(resolve(out, 'katex'), { recursive: true });
    cpSync(resolve(ROOT, 'node_modules/katex/dist/katex.min.css'), resolve(out, 'katex/katex.min.css'));
    cpSync(resolve(ROOT, 'node_modules/katex/dist/fonts'), resolve(out, 'katex/fonts'), { recursive: true });
    cpSync(resolve(ROOT, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), resolve(out, 'pdf.worker.min.mjs'));
    // Piper voices run on the ONNX runtime, loaded by the worker only when such a voice speaks.
    mkdirSync(resolve(out, 'ort'), { recursive: true });
    for (const file of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) cpSync(resolve(ROOT, 'node_modules/onnxruntime-web/dist', file), resolve(out, 'ort', file));
  }
});

export default defineConfig({
  root: resolve(ROOT, 'public'),
  publicDir: false,
  plugins: [typedDevEntryPlugin(), vendorAssetsPlugin()],
  server: {
    host: '127.0.0.1',
    fs: { strict: true },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4173',
        changeOrigin: false
      }
    }
  },
  build: {
    lib: {
      entry: {
        'auth': resolve(ROOT, 'public/typed/auth.ts'),
        'admin-console': resolve(ROOT, 'public/typed/admin-console.ts'),
        'member-chat': resolve(ROOT, 'public/typed/member-chat.ts'),
        'app-shell': resolve(ROOT, 'public/typed/app-shell.ts'),
        'image-generation-visual': resolve(ROOT, 'public/typed/image-generation-visual.ts'),
        'ui-shell': resolve(ROOT, 'public/typed/ui-shell.ts'),
        'voice-input': resolve(ROOT, 'public/typed/voice-input.ts'),
        'voice-output': resolve(ROOT, 'public/typed/voice-output.ts'),
        'voice-visual': resolve(ROOT, 'public/typed/voice-visual.ts'),
        'voice-mode': resolve(ROOT, 'public/typed/voice-mode.ts'),
        'voice-settings': resolve(ROOT, 'public/typed/voice-settings.ts'),
        'animal-avatar-settings': resolve(ROOT, 'public/typed/animal-avatar-settings.ts'),
        'task-notifications': resolve(ROOT, 'public/typed/task-notifications.ts'),
        'live-screen': resolve(ROOT, 'public/typed/live-screen.ts'),
        'app-install': resolve(ROOT, 'public/typed/app-install.ts'),
        'release-update': resolve(ROOT, 'public/typed/release-update.ts'),
        'supertonic-worker': resolve(ROOT, 'public/typed/supertonic-worker.js'),
        'piper-worker': resolve(ROOT, 'public/typed/piper-worker.ts'),
        'zerre-worker': resolve(ROOT, 'public/typed/zerre-worker.ts'),
        'okur-worker': resolve(ROOT, 'public/typed/okur-worker.ts'),
        'app-runtime': resolve(ROOT, 'public/typed/app-runtime.ts'),
        'prompt-library-smart-fill': resolve(ROOT, 'public/prompt-library-smart-fill.ts'),
        'prompt-library-command-palette': resolve(ROOT, 'public/prompt-library-command-palette.ts'),
        'scheduled-tasks-countdown': resolve(ROOT, 'public/scheduled-tasks-countdown.ts'),
        'prompt-library-smart-fill-hints': resolve(ROOT, 'public/prompt-library-smart-fill-hints.ts'),
        'conversation-forks': resolve(ROOT, 'public/typed/conversation-forks.ts'),
        'github-workspace': resolve(ROOT, 'public/github-workspace.ts'),
        'github-app-ci-panel': resolve(ROOT, 'public/github-app-ci-panel.ts'),
        'github-workspace-extra': resolve(ROOT, 'public/github-workspace-extra.ts'),
        'github-workspace-actions': resolve(ROOT, 'public/github-workspace-actions.ts'),
        'github-workspace-details': resolve(ROOT, 'public/github-workspace-details.ts'),
        'github-workspace-write': resolve(ROOT, 'public/github-workspace-write.ts'),
        'workspace-backup': resolve(ROOT, 'public/typed/workspace-backup.ts'),
        'system-readiness-panel': resolve(ROOT, 'public/system-readiness-panel.ts'),
        'legacy-app': resolve(ROOT, 'public/typed/legacy-app.ts'),
        'sw': resolve(ROOT, 'public/sw.ts'),
        'analysis-draft': resolve(ROOT, 'public/typed/analysis-draft.ts'),
        'file-analysis': resolve(ROOT, 'public/typed/file-analysis.ts'),
        'adobe-pdf': resolve(ROOT, 'public/typed/adobe-pdf.ts'),
        'task-plan': resolve(ROOT, 'public/typed/task-plan.ts'),
        'studio': resolve(ROOT, 'public/typed/studio.ts'),
        'chat-composer-features': resolve(ROOT, 'public/typed/chat-composer-features.ts'),
        'chat-history-search': resolve(ROOT, 'public/typed/chat-history-search.ts'),
        'chat-history-management': resolve(ROOT, 'public/typed/chat-history-management.ts'),
        'hands-free-background-guard': resolve(ROOT, 'public/typed/hands-free-background-guard.ts'),
        'workspace-navigation': resolve(ROOT, 'public/typed/workspace-navigation.ts'),
        'hands-free': resolve(ROOT, 'public/typed/hands-free.ts'),
        'settings-privacy': resolve(ROOT, 'public/typed/settings-privacy.ts'),
        'markdown-renderer': resolve(ROOT, 'public/markdown-renderer.ts'),
        'chat-markdown': resolve(ROOT, 'public/chat-markdown.ts'),
        'conversation-workspace': resolve(ROOT, 'public/conversation-workspace.ts'),
        'message-workspace': resolve(ROOT, 'public/typed/message-workspace.ts'),
        'prompt-library': resolve(ROOT, 'public/typed/prompt-library.ts'),
        'scheduled-tasks': resolve(ROOT, 'public/typed/scheduled-tasks.ts'),
        'rich-content': resolve(ROOT, 'public/typed/rich-content.ts'),
        'platform-panel': resolve(ROOT, 'public/typed/platform-panel.ts'),
        'hafize-mirror': resolve(ROOT, 'public/typed/hafize-mirror.ts')
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    outDir: resolve(ROOT, 'public/typed-build'),
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022',
    rollupOptions: {
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name]-[hash][extname]'
      }
    }
  }
});
