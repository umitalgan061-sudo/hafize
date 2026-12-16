import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { createEnvelopeCrypto } from './envelope-crypto.ts';
import { CONSOLIDATE_IDLE_MS, CONSOLIDATE_TICK_MS, createMemoryBackend, tokenize } from './memory-backend.ts';

// Deterministic toy embedder: a bag of folded tokens hashed into 64 buckets.
async function fakeEmbed(texts: readonly string[]) {
  return {
    model: 'fake',
    vectors: texts.map((text) => {
      const vector = new Array(64).fill(0);
      for (const token of tokenize(text)) vector[[...token].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 64] += 1;
      return vector;
    })
  };
}

function setup() {
  const db = openHafizeDb(':memory:');
  const crypto = createEnvelopeCrypto({ db, masterKey: randomBytes(32) });
  return { db, backend: createMemoryBackend({ db, crypto, embed: fakeEmbed }) };
}

describe('memory backend', () => {
  it('stores content encrypted and finds it through hybrid search', async () => {
    const { db, backend } = setup();
    await backend.put({ ownerId: 'u1', content: 'Kullanıcı Ankara’da yaşıyor.', kind: 'semantic', tags: ['konum'] });
    await backend.put({ ownerId: 'u1', content: 'Kullanıcı kısa yanıtları seviyor.', kind: 'semantic' });
    await backend.put({ ownerId: 'u1', content: 'Python ile CSV okuma şablonu: pandas.read_csv', kind: 'procedural' });
    const raw = db.prepare('SELECT content_enc FROM memories').all() as Array<{ content_enc: string }>;
    expect(raw.every((row) => !row.content_enc.includes('Ankara'))).toBe(true);
    const fts = db.prepare('SELECT tokens FROM memory_fts').all() as Array<{ tokens: string }>;
    expect(fts.every((row) => !row.tokens.includes('ankara'))).toBe(true);

    const hits = await backend.query({ ownerId: 'u1', query: 'Ankarada mı yaşıyor?' });
    expect(hits[0]?.content).toContain('Ankara');
    expect(hits[0]?.signals.sparse).not.toBeNull();
    const procedural = await backend.query({ ownerId: 'u1', query: 'csv', kinds: ['procedural'] });
    expect(procedural).toHaveLength(1);
    const tagged = await backend.query({ ownerId: 'u1', query: '', filter: { tags: ['konum'] } });
    expect(tagged.map((item) => item.content)).toEqual(['Kullanıcı Ankara’da yaşıyor.']);
  });

  it('keeps owners apart and requires consent for shared namespaces', async () => {
    const { backend } = setup();
    await backend.put({ ownerId: 'u1', content: 'Gizli tercih: koyu tema.' });
    expect(await backend.query({ ownerId: 'u2', query: 'koyu tema' })).toHaveLength(0);
    await expect(backend.put({ ownerId: 'u1', content: 'Ekip kuralı', namespace: 'shared' })).rejects.toThrow('MEMORY_NAMESPACE_CONSENT_REQUIRED');
    await backend.put({ ownerId: 'u1', content: 'Ekip kuralı: PR’lar küçük olsun', namespace: 'shared', consentScope: 'shared' });
    expect((await backend.query({ ownerId: 'u2', query: 'ekip kuralı' }))[0]?.namespace).toBe('shared');
  });

  it('deduplicates, rejects secrets, exports, imports and purges', async () => {
    const { backend } = setup();
    const first = await backend.put({ ownerId: 'u1', content: 'Adı Deniz.' });
    const again = await backend.put({ ownerId: 'u1', content: 'adı deniz.' });
    expect(again.created).toBe(false);
    expect(again.id).toBe(first.id);
    await expect(backend.put({ ownerId: 'u1', content: 'password: hunter2hunter2' })).rejects.toThrow('MEMORY_SECRET_BLOCKED');
    const jsonl = backend.exportJsonl('u1');
    expect(jsonl.trim().split('\n')).toHaveLength(1);
    expect(backend.purge('u1')).toBe(1);
    expect(backend.list('u1')).toHaveLength(0);
    const restored = await backend.importJsonl('u1', jsonl);
    expect(restored.imported).toBe(1);
    expect(backend.list('u1')[0]?.content).toBe('Adı Deniz.');
  });

  it('expires notes with a TTL and tracks conversation turns for consolidation', async () => {
    let clock = 1_000_000;
    const db = openHafizeDb(':memory:');
    const backend = createMemoryBackend({ db, crypto: createEnvelopeCrypto({ db, masterKey: randomBytes(32) }), now: () => clock });
    await backend.put({ ownerId: 'u1', content: 'Geçici not', ttlMs: 1_000 });
    clock += 2_000;
    expect(backend.list('u1')).toHaveLength(0);
    expect(backend.pruneExpired()).toBe(1);
    backend.recordTurn({ ownerId: 'u1', conversationId: 'c1', role: 'user', content: 'Merhaba' });
    backend.recordTurn({ ownerId: 'u1', conversationId: 'c1', role: 'assistant', content: 'Selam!' });
    clock += 30 * 60 * 1000;
    const pending = backend.pendingConversations();
    expect(pending).toEqual([expect.objectContaining({ ownerId: 'u1', conversationId: 'c1', turns: 2 })]);
    const turns = backend.conversationTurns('u1', 'c1');
    expect(turns.map((turn) => turn.content)).toEqual(['Merhaba', 'Selam!']);
    backend.markConsolidated(turns.map((turn) => turn.id));
    expect(backend.pendingConversations()).toHaveLength(0);
  });

  it('consolidates a quiet conversation well before Render Free sleeps (15 minutes)', () => {
    let clock = 5_000_000;
    const db = openHafizeDb(':memory:');
    const backend = createMemoryBackend({ db, crypto: createEnvelopeCrypto({ db, masterKey: randomBytes(32) }), now: () => clock });
    backend.recordTurn({ ownerId: 'u1', conversationId: 'c1', role: 'user', content: 'Yarın toplantı var' });
    clock += 5 * 60 * 1000;
    expect(backend.pendingConversations()).toHaveLength(0);
    clock += 60 * 1000;
    expect(backend.pendingConversations()).toHaveLength(1);
    // the latest pass that can still pick it up runs before the 15 minute sleep
    expect(CONSOLIDATE_IDLE_MS + CONSOLIDATE_TICK_MS).toBeLessThan(15 * 60 * 1000);
  });
});

it('never compares vectors from different models even when dimensions match, including after restart',async()=>{
  const db=openHafizeDb(':memory:');const crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});
  let model='nvidia-a';
  const embed=async(texts:readonly string[])=>({model,vectors:texts.map(()=>[1,0])});
  const backend=createMemoryBackend({db,crypto,embed});
  await backend.put({ownerId:'u1',content:'Ankara kalesi'});
  expect((await backend.query({ownerId:'u1',query:'Ankara'}))[0]?.signals.dense).toBe(1);
  model='local-b';
  expect((await backend.query({ownerId:'u1',query:'Ankara'}))[0]?.signals.dense).toBeNull();
  expect(await backend.query({ownerId:'u1',query:'elma'})).toHaveLength(0);
  await backend.put({ownerId:'u1',content:'yeşil elma'});
  const restarted=createMemoryBackend({db,crypto,embed});
  expect((await restarted.query({ownerId:'u1',query:'elma'})).map(row=>row.content)).toEqual(['yeşil elma']);
  model='nvidia-a';
  expect((await restarted.query({ownerId:'u1',query:'Ankara'})).map(row=>row.content)).toEqual(['Ankara kalesi']);
});


it('does not destroy the shared owner key when purging memory',async()=>{
 const db=openHafizeDb(':memory:'),masterKey=randomBytes(32),crypto=createEnvelopeCrypto({db,masterKey});
 const backend=createMemoryBackend({db,crypto});
 const unrelated=crypto.forOwner('u1').encrypt('document content');
 await backend.put({ownerId:'u1',content:'note'});backend.purge('u1');
 expect(createEnvelopeCrypto({db,masterKey}).forOwner('u1').decrypt(unrelated)).toBe('document content');
 expect(backend.list('u1')).toEqual([]);db.close();
});
it('rejects invalid imported replacements without deleting the original note',async()=>{
 const {backend,db}=setup();const original=await backend.put({ownerId:'u1',content:'original note'});
 const result=await backend.importJsonl('u1',JSON.stringify({...original,content:' ',updatedAt:'2099-01-01T00:00:00.000Z'}));
 expect(result).toEqual({imported:0,skipped:1});expect(backend.get('u1',original.id)?.content).toBe('original note');db.close();
});
it('ignores stale embedding completion after a newer edit',async()=>{
 const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});
 let release:(v:{model:string;vectors:number[][]})=>void=()=>{};
 const embed=async(texts:readonly string[])=>texts[0]==='old text'?new Promise<{model:string;vectors:number[][]}>(r=>{release=r;}):{model:'fake',vectors:[[0,1]]};
 const backend=createMemoryBackend({db,crypto,embed});
 const pending=backend.put({ownerId:'u1',id:'note-1',content:'old text'});
 await backend.update('u1','note-1',{content:'new text'});release({model:'fake',vectors:[[1,0]]});await pending;
 const row=db.prepare('SELECT embedding_enc FROM memories WHERE id = ?').get('note-1') as {embedding_enc:string};
 expect(Array.from(crypto.forOwner('u1').decryptVector(row.embedding_enc))).toEqual([0,1]);
 expect(backend.get('u1','note-1')?.content).toBe('new text');db.close();
});

it('reports only active private memory coverage for the requested owner',async()=>{const {backend,db}=setup();await backend.put({ownerId:'alice',content:'Ankara harita'});await backend.put({ownerId:'bob',content:'İstanbul harita'});await backend.put({ownerId:'alice',content:'Ortak harita',namespace:'shared',consentScope:'shared'});expect(backend.coverage('alice')).toEqual({total:1,indexed:1,pending:0});expect(backend.coverage('bob')).toEqual({total:1,indexed:1,pending:0});expect(backend.coverage('nobody')).toEqual({total:0,indexed:0,pending:0});db.close();});

it('keeps deferred browser notes searchable without provider calls and falls back to sparse search on embedding timeout',async()=>{const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});let calls=0;const backend=createMemoryBackend({db,crypto,embed:async(_texts,opts)=>{calls++;if(opts.kind==='query')return new Promise((_resolve,reject)=>{const timer=setTimeout(()=>reject(Error('timeout')),1000);opts.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(opts.signal?.reason);},{once:true});});return {model:'test',vectors:[[1,2]]};}});await backend.put({ownerId:'u1',content:'Ankara kent rehberi',deferEmbedding:true});expect(calls).toBe(0);const rows=await backend.query({ownerId:'u1',query:'Ankara',embeddingTimeoutMs:5});expect(rows[0]?.content).toBe('Ankara kent rehberi');expect(rows[0]?.signals.dense).toBeNull();expect(await backend.backfillEmbeddings(1)).toBe(1);db.close();});

it('keeps same-model retrieval correct when a scope exceeds the decrypted vector cache budget',async()=>{const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});const vector=Array.from({length:16384},(_,i)=>i===0?1:0);const backend=createMemoryBackend({db,crypto,embed:async texts=>({model:'large',vectors:texts.map(()=>vector)})});for(let i=0;i<32;i++)await backend.put({ownerId:'owner',content:'note '+i});const hits=await backend.query({ownerId:'owner',query:'note',topK:50});expect(hits).toHaveLength(32);expect(hits.every(x=>x.signals.dense===1)).toBe(true);expect(await backend.query({ownerId:'other',query:'note'})).toEqual([]);db.close();});


it('migrates only the requesting owner private vectors, preserves old data on wrong model and resumes with exact model',async()=>{const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});let model='old';const calls:string[]=[];const backend=createMemoryBackend({db,crypto,embed:async(texts,opts)=>{if(opts.requiredModel)calls.push(opts.requiredModel);return{model,vectors:texts.map(()=>[1,2])};}});const a=await backend.put({ownerId:'alice',content:'Ankara notu'});await backend.put({ownerId:'bob',content:'Bursa notu'});await backend.put({ownerId:'alice',content:'Ortak not',namespace:'shared',consentScope:'shared'});const old=db.prepare('SELECT embedding_enc FROM memories WHERE id=?').get(a.id);expect(await backend.migrateEmbeddings('alice','new')).toMatchObject({state:'unavailable',migrated:0,remaining:1});expect(db.prepare('SELECT embedding_enc FROM memories WHERE id=?').get(a.id)).toEqual(old);model='new';expect(await backend.migrateEmbeddings('alice','new')).toMatchObject({state:'complete',migrated:1,ready:1,remaining:0});expect(backend.get('alice',a.id)?.content).toBe('Ankara notu');expect(backend.migrationCoverage('bob','new')).toEqual({total:1,ready:0,remaining:1});expect(db.prepare("SELECT embedding_model FROM memories WHERE namespace='shared'").get()).toEqual({embedding_model:'old'});expect(await backend.migrateEmbeddings('alice','new')).toMatchObject({attempted:0,migrated:0,state:'complete'});expect(calls).toEqual(['new','new']);db.close();});
it('does not overwrite a newer note or a vector on cancelled or concurrent migration',async()=>{const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});let resolve!:(v:{model:string;vectors:number[][]})=>void;let release!:()=>void;const started=new Promise<void>(r=>release=r);const backend=createMemoryBackend({db,crypto,embed:async(_texts,opts)=>opts.requiredModel?new Promise(r=>{resolve=r;release();}):{model:'old',vectors:[[1,2]]}});const note=await backend.put({ownerId:'u',content:'Old note'});const running=backend.migrateEmbeddings('u','new');await started;await backend.update('u',note.id,{content:'Updated note'});resolve({model:'new',vectors:[[3,4]]});expect(await running).toMatchObject({migrated:0,skipped:1,remaining:1});expect(backend.get('u',note.id)?.content).toBe('Updated note');expect(db.prepare('SELECT embedding_model FROM memories WHERE id=?').get(note.id)).toEqual({embedding_model:'old'});const controller=new AbortController();controller.abort();expect(await backend.migrateEmbeddings('u','new',2,controller.signal)).toMatchObject({state:'cancelled',attempted:0,migrated:0});db.close();});


it('does not let an older automatic backfill overwrite a confirmed explicit migration',async()=>{const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});let resolve!:(v:{model:string;vectors:number[][]})=>void;let release!:()=>void;const started=new Promise<void>(r=>release=r);const backend=createMemoryBackend({db,crypto,embed:async(_texts,opts)=>opts.requiredModel?{model:opts.requiredModel,vectors:[[3,4]]}:new Promise(r=>{resolve=r;release();})});const note=await backend.put({ownerId:'u',content:'Deferred note',deferEmbedding:true});const backfill=backend.backfillEmbeddings(1);await started;expect(await backend.migrateEmbeddings('u','new')).toMatchObject({state:'complete',migrated:1});resolve({model:'old',vectors:[[1,2]]});await backfill;expect(db.prepare('SELECT embedding_model FROM memories WHERE id=?').get(note.id)).toEqual({embedding_model:'new'});db.close();});
