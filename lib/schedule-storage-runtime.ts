// @ts-nocheck
import { createEncryptedFileScheduleAdapter } from './encrypted-file-schedule-adapter.mjs';
import { readEncryptedScheduleStorageConfig } from './encrypted-schedule-config.mjs';
import { createTaskSchedulePersistence } from './task-schedule-persistence.mjs';
import { createTaskScheduleStore } from './task-schedule-store.mjs';
import { createUpstashScheduleStore } from './upstash-schedule-store.ts';

function requireFactory(value, label) {
  if (typeof value !== 'function') throw new Error(`INVALID_SCHEDULE_STORAGE_RUNTIME:${label}`);
  return value;
}

export async function createScheduleStorageRuntime({
  env = process.env,
  storeOptions = {},
  fetchImpl = globalThis.fetch,
  readConfig = readEncryptedScheduleStorageConfig,
  createEncryptedAdapter = createEncryptedFileScheduleAdapter,
  createPersistence = createTaskSchedulePersistence,
  createMemoryStore = createTaskScheduleStore
} = {}) {
  requireFactory(readConfig, 'readConfig');
  requireFactory(createEncryptedAdapter, 'createEncryptedAdapter');
  requireFactory(createPersistence, 'createPersistence');
  requireFactory(createMemoryStore, 'createMemoryStore');
  if (!storeOptions || Array.isArray(storeOptions) || typeof storeOptions !== 'object') {
    throw new Error('INVALID_SCHEDULE_STORAGE_RUNTIME:storeOptions');
  }

  const config = readConfig({ env });
  const mode = String(env.HAFIZE_SCHEDULE_STORAGE_MODE || '').trim();
  if (mode && mode !== 'upstash') throw new Error('INVALID_SCHEDULE_STORAGE_MODE');
  if (mode === 'upstash') {
    // Never silently discard or replace an explicitly configured file store.
    if (config) throw new Error('SCHEDULE_STORAGE_MIGRATION_REQUIRED');
    const master = String(env.HAFIZE_MASTER_KEY || '').trim();
    const fallback = String(env.HAFIZE_AUTH_TOKEN || '');
    let key = master ? (/^[0-9a-f]{64}$/i.test(master) ? Buffer.from(master,'hex') : Buffer.from(master,'base64')) : Buffer.from(fallback,'utf8');
    try {
      if ((master && key.length !== 32) || key.length < 32) throw new Error('SCHEDULE_CLOUD_KEY_REQUIRED');
      const store = createUpstashScheduleStore({ env, recoveryKey:key, storeOptions, fetchImpl });
      try {
        await store.open();
      } catch (error) {
        // A transient Upstash outage (quota exhausted, network) must not crash startup: the
        // server starts with schedules unavailable and the store reconnects lazily. Every
        // schedule read or write fails loudly until then; nothing is reported as saved.
        // Configuration, initialisation and corruption errors still stop startup.
        if (error?.message === 'SCHEDULE_CLOUD_UNAVAILABLE') {
          return Object.freeze({ store, durable: true, backend: 'upstash', degraded: true });
        }
        throw error;
      }
      return Object.freeze({ store, durable: true, backend: 'upstash' });
    } catch {
      throw new Error('SCHEDULE_STORAGE_STARTUP_FAILED');
    } finally { key.fill(0); }
  }
  if (!config) {
    return Object.freeze({
      store: createMemoryStore(storeOptions),
      durable: false
    });
  }

  const key = config.key;
  try {
    const adapter = createEncryptedAdapter({ filePath: config.filePath, key });
    const store = createPersistence({ adapter, storeOptions });
    if (typeof store?.open !== 'function') throw new Error('INVALID_SCHEDULE_STORAGE_RUNTIME:persistence');
    await store.open();
    return Object.freeze({ store, durable: true });
  } catch {
    throw new Error('SCHEDULE_STORAGE_STARTUP_FAILED');
  } finally {
    if (Buffer.isBuffer(key)) key.fill(0);
  }
}
