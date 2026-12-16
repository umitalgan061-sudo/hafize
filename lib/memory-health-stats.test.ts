import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { createMemoryBackend } from './memory-backend.ts';

it('counts repeated, unreadable and long-unchanged notes per owner without changing anything', async () => {
  const db = openHafizeDb(':memory:');
  const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
  let time = Date.UTC(2026, 11, 15);
  const backend = createMemoryBackend({ db, crypto, now: () => time });
  await backend.put({ ownerId: 'u1', content: 'Kahveyi şekersiz içerim.', kind: 'semantic' });
  await backend.put({ ownerId: 'u1', content: 'kahveyi ŞEKERSİZ içerim', kind: 'semantic' });
  await backend.put({ ownerId: 'u2', content: 'Kahveyi şekersiz içerim.', kind: 'semantic' });
  await backend.put({ ownerId: 'u1', content: 'Toplantılar salı günü.', kind: 'semantic' });
  const before = db.prepare('SELECT COUNT(*) AS n FROM memories').get() as { n: number };
  time += 200 * 86_400_000;
  await backend.put({ ownerId: 'u1', content: 'Yeni not.', kind: 'semantic' });
  db.prepare("UPDATE memories SET content_enc = 'bozuk' WHERE id = (SELECT id FROM memories ORDER BY rid DESC LIMIT 1)").run();
  // Only u1's second coffee note repeats; u2's identical text is another owner.
  expect(backend.healthStats()).toEqual({ notes: 5, duplicates: 1, unreadable: 1, unchanged180d: 4 });
  expect((db.prepare('SELECT COUNT(*) AS n FROM memories').get() as { n: number }).n).toBe(before.n + 1);
  expect(backend.healthStats(2)).toEqual({notes:5,duplicates:-1,unreadable:-1,unchanged180d:-1});
  expect(backend.healthStats(5)).toEqual({notes:5,duplicates:1,unreadable:1,unchanged180d:4});
  db.close();
});
