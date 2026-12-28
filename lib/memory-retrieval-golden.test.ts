import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { openHafizeDb } from './hafize-db.ts';
import { createMemoryBackend, tokenize } from './memory-backend.ts';

type GoldenFixture = {
  schema: string;
  corpus: Array<{
    id: string;
    content: string;
    sourceRef: string;
    tags: string[];
  }>;
  queries: Array<{
    id: string;
    query: string;
    expectedSourceRefs: string[];
  }>;
};

const fixture = JSON.parse(
  readFileSync(new URL('../evals/rag/turkish-memory-golden-v1.json', import.meta.url), 'utf8')
) as GoldenFixture;
const OWNER = 'synthetic-rag-eval-owner';
const EMBED_MODEL = 'synthetic-turkish-bow-v1';

/**
 * Deterministic local test embedder. It is not a production model and makes no
 * network calls. Hash buckets make results reproducible without storing text
 * or vectors outside the in-memory test database.
 */
async function syntheticEmbed(texts: readonly string[]) {
  return {
    model: EMBED_MODEL,
    vectors: texts.map((text) => {
      const vector = new Array<number>(4096).fill(0);
      for (const token of tokenize(text)) {
        const bucket = createHash('sha256').update(token, 'utf8').digest().readUInt32BE(0) % vector.length;
        vector[bucket] += 1;
      }
      return vector;
    })
  };
}

function setup(embed: typeof syntheticEmbed | null = syntheticEmbed) {
  const db = openHafizeDb(':memory:');
  const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
  const backend = createMemoryBackend({ db, crypto, embed });
  return { db, backend };
}

describe('synthetic Turkish retrieval golden set', () => {
  it('keeps the fixture bounded, versioned, and independent of user data', () => {
    expect(fixture.schema).toBe('hafize.turkish-memory-retrieval-golden.v1');
    expect(fixture.corpus).toHaveLength(9);
    expect(fixture.queries).toHaveLength(9);
    expect(new Set(fixture.corpus.map((row) => row.id)).size).toBe(fixture.corpus.length);
    expect(new Set(fixture.corpus.map((row) => row.sourceRef)).size).toBe(fixture.corpus.length);
    expect(fixture.corpus.every((row) => row.tags.includes('synthetic'))).toBe(true);
    expect(fixture.queries.every((row) => row.expectedSourceRefs.length > 0)).toBe(true);
  });

  it('measures Recall@5 and MRR against expected source provenance', async () => {
    const { db, backend } = setup();
    try {
      for (const row of fixture.corpus) {
        await backend.put({
          ownerId: OWNER,
          id: row.id,
          content: row.content,
          kind: 'semantic',
          source: 'golden-eval',
          sourceRef: row.sourceRef,
          tags: row.tags
        });
      }

      let hitsAtFive = 0;
      let reciprocalRankTotal = 0;
      const misses: string[] = [];

      for (const sample of fixture.queries) {
        const results = await backend.query({ ownerId: OWNER, query: sample.query, topK: 5 });
        const rank = results.findIndex((item) => sample.expectedSourceRefs.includes(item.sourceRef));
        if (rank >= 0) {
          hitsAtFive += 1;
          reciprocalRankTotal += 1 / (rank + 1);
        } else {
          misses.push(sample.id);
        }
      }

      const recallAtFive = hitsAtFive / fixture.queries.length;
      const meanReciprocalRank = reciprocalRankTotal / fixture.queries.length;

      expect({ recallAtFive, meanReciprocalRank, misses }).toEqual({
        recallAtFive: 1,
        meanReciprocalRank: 1,
        misses: []
      });
    } finally {
      db.close();
    }
  });

  it('does not return another owner’s private memory', async () => {
    const { db, backend } = setup();
    try {
      await backend.put({
        ownerId: 'foreign-owner',
        id: 'foreign-private-note',
        content: 'buzyiltili galaksi anahtarı yalnız yabancı sahibin kaydı',
        source: 'golden-eval',
        sourceRef: 'golden://foreign/private',
        kind: 'semantic'
      });

      const ownResults = await backend.query({
        ownerId: OWNER,
        query: 'buzyiltili galaksi anahtarı',
        topK: 5
      });
      const foreignResults = await backend.query({
        ownerId: 'foreign-owner',
        query: 'buzyiltili galaksi anahtarı',
        topK: 5
      });

      expect(ownResults).toHaveLength(0);
      expect(foreignResults[0]?.sourceRef).toBe('golden://foreign/private');
    } finally {
      db.close();
    }
  });

  it('removes deleted source records from subsequent retrieval', async () => {
    const { db, backend } = setup();
    try {
      const sourceRef = 'golden://deletion/propagation';
      await backend.put({
        ownerId: OWNER,
        id: 'golden-delete-record',
        content: 'silme yayılımı kaynak referansı deneme içeriği',
        source: 'golden-eval',
        sourceRef,
        kind: 'semantic'
      });

      expect(await backend.query({ ownerId: OWNER, query: 'silme yayılımı kaynak referansı', topK: 5 }))
        .toHaveLength(1);
      expect(backend.removeBySourceRef(OWNER, 'golden-eval', sourceRef)).toBe(1);
      expect(await backend.query({ ownerId: OWNER, query: 'silme yayılımı kaynak referansı', topK: 5 }))
        .toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('falls back to sparse retrieval when the synthetic embedder is unavailable', async () => {
    const { db, backend } = setup(async () => {
      throw new Error('SYNTHETIC_EMBEDDER_UNAVAILABLE');
    });
    try {
      await backend.put({
        ownerId: OWNER,
        id: 'golden-sparse-fallback',
        content: 'seyrek arama yedeği hata durumunda çalışır',
        source: 'golden-eval',
        sourceRef: 'golden://fallback/sparse',
        kind: 'semantic'
      });

      const results = await backend.query({
        ownerId: OWNER,
        query: 'seyrek arama yedeği',
        topK: 5
      });

      expect(results[0]?.sourceRef).toBe('golden://fallback/sparse');
      expect(results[0]?.signals.sparse).not.toBeNull();
      expect(results[0]?.signals.dense).toBeNull();
    } finally {
      db.close();
    }
  });

  it('returns no evidence for a query absent from the corpus', async () => {
    const { db, backend } = setup();
    try {
      for (const row of fixture.corpus) {
        await backend.put({
          ownerId: OWNER,
          id: row.id,
          content: row.content,
          kind: 'semantic',
          source: 'golden-eval',
          sourceRef: row.sourceRef,
          tags: row.tags
        });
      }

      const results = await backend.query({
        ownerId: OWNER,
        query: 'kuantumkaridesi zümrütkuyruklu bilinmeyen',
        topK: 5
      });

      expect(results).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});
