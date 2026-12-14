// Short read cache for the member device panel. The panel polls GET /api/account/device every
// 30 seconds while visible; each poll was one Upstash command. Only successful reads are cached,
// every change for a member drops that member's entries, and a read that started before a change
// is never stored, so a write is visible on the next poll. Writes are never served from here.
export type DeviceStateCache = ReturnType<typeof createDeviceStateCache>;

export function createDeviceStateCache(options: { ttlMs?: number; maxEntries?: number; now?: () => number } = {}) {
  const ttlMs = Math.max(1000, Math.min(options.ttlMs ?? 60_000, 300_000));
  const maxEntries = Math.max(1, Math.min(options.maxEntries ?? 2000, 20_000));
  const now = options.now ?? Date.now;
  const entries = new Map<string, { at: number; value: unknown }>();
  const generations = new Map<string, number>();
  const key = (sub: string, ref: string) => sub + ':' + ref;
  return {
    get(sub: string, ref: string) {
      const k = key(sub, ref), entry = entries.get(k);
      if (!entry) return undefined;
      if (now() - entry.at >= ttlMs) { entries.delete(k); return undefined; }
      return entry.value;
    },
    // Call before reading the store; pass the token to set().
    begin(sub: string) { return generations.get(sub) ?? 0; },
    set(sub: string, ref: string, value: unknown, token: number) {
      if ((generations.get(sub) ?? 0) !== token) return false;
      const k = key(sub, ref);
      entries.delete(k);
      while (entries.size >= maxEntries) entries.delete(entries.keys().next().value as string);
      entries.set(k, { at: now(), value });
      return true;
    },
    invalidate(sub: string) {
      generations.set(sub, (generations.get(sub) ?? 0) + 1);
      if (generations.size > maxEntries * 4) generations.clear(); // tokens only need to differ from in-flight reads
      const prefix = sub + ':';
      for (const k of [...entries.keys()]) if (k.startsWith(prefix)) entries.delete(k);
    },
    size() { return entries.size; },
  };
}
