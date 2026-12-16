// @vitest-environment node
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {similarIntent} from './intent-similarity.ts';

describe('intent similarity fallback',()=>{
  it('is built only from the training sets and is up to date',async()=>{
    const {prototypes}=await import('../scripts/build-intent-prototypes.mjs');
    const stored=JSON.parse(readFileSync(new URL('./intent-prototypes.json',import.meta.url),'utf8'));
    const splits=JSON.parse(readFileSync(new URL('../evals/intent/splits.json',import.meta.url),'utf8'));
    expect(stored).toEqual(prototypes());
    expect(stored.sources).toEqual(splits.train);
  });
  it('finds the intent of a close paraphrase of a known request',()=>{
    const known=JSON.parse(readFileSync(new URL('./intent-prototypes.json',import.meta.url),'utf8')).rows as Array<[string,string]>;
    const [text,intent]=known.find(([,i])=>i==='weather')!;
    expect(similarIntent(text)?.intent).toBe(intent);
  });
  it('stays silent for unrelated text instead of guessing',()=>{
    expect(similarIntent('Bugün çok güzel bir gündü teşekkürler')).toBeNull();
    expect(similarIntent('merhaba')).toBeNull();
  });
});
