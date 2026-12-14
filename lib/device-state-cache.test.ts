import { describe, expect, it } from 'vitest';
import { createDeviceStateCache } from './device-state-cache.ts';

describe('device state cache', () => {
  it('serves a fresh read and expires it after the ttl', () => {
    let t = 0;
    const cache = createDeviceStateCache({ ttlMs: 60_000, now: () => t });
    expect(cache.set('1', 'a', { code: 'OK' }, cache.begin('1'))).toBe(true);
    t = 59_999;
    expect(cache.get('1', 'a')).toEqual({ code: 'OK' });
    t = 60_000;
    expect(cache.get('1', 'a')).toBeUndefined();
  });

  it('drops every entry of a member on a change and keeps other members', () => {
    const cache = createDeviceStateCache();
    cache.set('1', 'a', 1, cache.begin('1'));
    cache.set('1', 'b', 2, cache.begin('1'));
    cache.set('2', 'a', 3, cache.begin('2'));
    cache.invalidate('1');
    expect(cache.get('1', 'a')).toBeUndefined();
    expect(cache.get('1', 'b')).toBeUndefined();
    expect(cache.get('2', 'a')).toBe(3);
  });

  it('does not store a read that started before a change', () => {
    const cache = createDeviceStateCache();
    const token = cache.begin('1');
    cache.invalidate('1');
    expect(cache.set('1', 'a', 'stale', token)).toBe(false);
    expect(cache.get('1', 'a')).toBeUndefined();
  });

  it('does not let member ids run into each other', () => {
    const cache = createDeviceStateCache();
    cache.set('11', 'a', 'x', cache.begin('11'));
    cache.invalidate('1');
    expect(cache.get('11', 'a')).toBe('x');
  });

  it('stays within its entry limit', () => {
    const cache = createDeviceStateCache({ maxEntries: 3 });
    for (let i = 0; i < 10; i++) cache.set(String(i), 'a', i, cache.begin(String(i)));
    expect(cache.size()).toBe(3);
    expect(cache.get('9', 'a')).toBe(9);
    expect(cache.get('0', 'a')).toBeUndefined();
  });
});
