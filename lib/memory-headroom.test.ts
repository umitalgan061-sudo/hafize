import { describe, expect, it } from 'vitest';
import { browserStartMinFreeBytes, containerMemoryHeadroom, DEFAULT_BROWSER_START_MIN_FREE_MB } from './memory-headroom.ts';
import { createHeadlessBrowser } from './headless-browser.ts';

const MB = 1024 * 1024;
const files = (map: Record<string, string>) => (path: string) => { if (path in map) return map[path]!; throw new Error('ENOENT'); };

describe('container memory headroom', () => {
  it('reads cgroup v2 limits', () => {
    expect(containerMemoryHeadroom(files({ '/sys/fs/cgroup/memory.max': String(512 * MB), '/sys/fs/cgroup/memory.current': String(400 * MB) })))
      .toEqual({ limitBytes: 512 * MB, usedBytes: 400 * MB, freeBytes: 112 * MB });
  });
  it('falls back to cgroup v1 and treats unlimited as unknown', () => {
    expect(containerMemoryHeadroom(files({ '/sys/fs/cgroup/memory.max': 'max', '/sys/fs/cgroup/memory/memory.limit_in_bytes': String(512 * MB), '/sys/fs/cgroup/memory/memory.usage_in_bytes': String(100 * MB) }))?.freeBytes).toBe(412 * MB);
    expect(containerMemoryHeadroom(files({ '/sys/fs/cgroup/memory.max': 'max', '/sys/fs/cgroup/memory.current': '1000' }))).toBeNull();
    expect(containerMemoryHeadroom(files({}))).toBeNull();
  });
  it('bounds the configured minimum', () => {
    expect(browserStartMinFreeBytes('200')).toBe(200 * MB);
    expect(browserStartMinFreeBytes('10')).toBe(DEFAULT_BROWSER_START_MIN_FREE_MB * MB);
  });
});

it('refuses to start Chromium in a full container instead of risking the API process', async () => {
  const browser = createHeadlessBrowser({ headroom: () => ({ limitBytes: 512 * MB, usedBytes: 420 * MB, freeBytes: 92 * MB }), minFreeBytes: 160 * MB });
  await expect(browser.openPage()).rejects.toMatchObject({ code: 'BROWSER_MEMORY_PRESSURE', status: 503 });
  // nothing was left running; a later attempt checks again
  await expect(browser.openPage()).rejects.toMatchObject({ code: 'BROWSER_MEMORY_PRESSURE' });
  browser.shutdown();
});
