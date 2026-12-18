import { defineConfig } from 'vitest/config';

// Test files that start a real Chromium. In the full suite they used to run among hundreds of parallel
// files, and a cold Chromium then missed its 5 s DevTools socket limit (BROWSER_CONNECT_TIMEOUT, seen in
// CI with the test taking 19.7 s). They now run after the rest, one file at a time, so the measured stage
// gets the CPU it needs; the production limit is unchanged.
export const REAL_CHROMIUM_TESTS = [
  'lib/animal-3d-browser.test.ts',
  'lib/browser-e2e-check.test.ts',
  'lib/browser-panel-browser.test.ts',
  'lib/luminous-animal-browser.test.ts',
  'lib/natural-animal-browser.test.ts',
  'lib/page-inspection.test.ts',
  'lib/realistic-animal-browser.test.ts',
  'lib/realistic-animal-rig-browser.test.ts',
  'lib/remote-browser-chromium-recovery.test.ts',
  'lib/single-living-animal-browser.test.ts',
  'lib/web-browse-session-dom.test.ts'
];
const include = ['src/**/*.test.ts', 'public/typed/**/*.test.ts', 'lib/**/*.test.ts', 'ops/dedicated-gpu/benchmark.test.mjs'];
const shared = { environment: 'node' as const, globals: true, clearMocks: true, restoreMocks: true, testTimeout: 10_000 };

export default defineConfig({
  test: {
    passWithNoTests: false,
    reporters: process.env.CI ? ['github-actions', 'default'] : ['default'],
    projects: [
      { test: { ...shared, name: 'unit', include, exclude: [...REAL_CHROMIUM_TESTS, '**/node_modules/**'], sequence: { groupOrder: 0 } } },
      { test: { ...shared, name: 'real-chromium', include: REAL_CHROMIUM_TESTS, globalSetup: ['scripts/real-chromium-warmup.ts'], fileParallelism: false, maxWorkers: 1, sequence: { groupOrder: 1 } } }
    ]
  }
});
