import { readFileSync } from 'node:fs';

/**
 * How much memory is left for this container before the kernel kills it. Render Free gives the
 * whole service 512 MB; starting Chromium inside the API process without checking can take the
 * API down with it. Reads cgroup v2 (then v1) limits; outside a limited container returns null.
 */
export interface MemoryHeadroom { readonly limitBytes: number; readonly usedBytes: number; readonly freeBytes: number }

const UNLIMITED = 2 ** 50;
const readNumber = (read: (path: string) => string, path: string): number | null => {
  try { const raw = read(path).trim(); if (raw === 'max') return null; const n = Number(raw); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
};

// The cgroup also charges page cache that the kernel reclaims before it kills anything
// (for example Chromium's binary, read once at start). Count the working set the way
// container runtimes do: usage minus inactive file pages.
const inactiveFile = (read: (path: string) => string, path: string): number => {
  try { const text = read(path); const m = /^total_inactive_file (\d+)$/m.exec(text) || /^inactive_file (\d+)$/m.exec(text); return m ? Number(m[1]) : 0; } catch { return 0; }
};
const workingSet = (used: number, inactive: number): number => Math.max(0, used - Math.min(used, inactive));

export function containerMemoryHeadroom(read: (path: string) => string = (path) => readFileSync(path, 'utf8')): MemoryHeadroom | null {
  const v2Limit = readNumber(read, '/sys/fs/cgroup/memory.max');
  const v2Raw = readNumber(read, '/sys/fs/cgroup/memory.current');
  if (v2Limit && v2Raw && v2Limit < UNLIMITED) { const v2Used = workingSet(v2Raw, inactiveFile(read, '/sys/fs/cgroup/memory.stat')); return { limitBytes: v2Limit, usedBytes: v2Used, freeBytes: Math.max(0, v2Limit - v2Used) }; }
  const v1Limit = readNumber(read, '/sys/fs/cgroup/memory/memory.limit_in_bytes');
  const v1Raw = readNumber(read, '/sys/fs/cgroup/memory/memory.usage_in_bytes');
  if (v1Limit && v1Raw && v1Limit < UNLIMITED) { const v1Used = workingSet(v1Raw, inactiveFile(read, '/sys/fs/cgroup/memory/memory.stat')); return { limitBytes: v1Limit, usedBytes: v1Used, freeBytes: Math.max(0, v1Limit - v1Used) }; }
  return null;
}

/** Minimum free container memory before a headless Chromium may start (env 64..1024 MB). */
export const DEFAULT_BROWSER_START_MIN_FREE_MB = 160;
export function browserStartMinFreeBytes(value: unknown): number {
  const n = Number(value);
  return (Number.isInteger(n) && n >= 64 && n <= 1024 ? n : DEFAULT_BROWSER_START_MIN_FREE_MB) * 1024 * 1024;
}
