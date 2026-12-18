// Vitest global setup for the real-chromium project. On a fresh CI runner the very first Chromium
// launch builds its font and shader caches; that one-time cost can exceed the 15 s DevTools start
// limit that the product (and every real-browser test) uses, and a launch killed at the limit never
// finishes the caches, so retries fail the same way. One untimed-by-the-product launch here pays the
// cost up front and prints how long it took. The product's own limits are unchanged.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowser } from '../lib/headless-browser.ts';

export default function warmUpChromium(): void {
  const chrome = findBrowser();
  if (!chrome) return;
  const profile = mkdtempSync(join(tmpdir(), 'hafize-chromium-warmup-'));
  const started = Date.now();
  try {
    execFileSync(chrome, ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--user-data-dir=' + profile, '--dump-dom', 'about:blank'], { timeout: 90_000, stdio: 'ignore' });
    console.log(`real-chromium warm-up: first launch finished in ${Date.now() - started} ms`);
  } catch (error) {
    console.log(`real-chromium warm-up: first launch did not finish (${(error as NodeJS.ErrnoException).code || 'error'}) after ${Date.now() - started} ms`);
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
