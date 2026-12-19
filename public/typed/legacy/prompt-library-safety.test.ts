import {beforeAll,describe,expect,it} from 'vitest';

// The safety module installs itself on globalThis and reads the prompt library API from there.
type Store=Map<string,string>;
const storage=(store:Store)=>({getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>{store.set(k,v);},removeItem:(k:string)=>{store.delete(k);}});
let safety:any;
beforeAll(async()=>{
 const g=globalThis as any;
 g.HafizePromptLibrary={
  normalizeItem:(raw:any)=>raw&&typeof raw==='object'&&typeof raw.body==='string'&&raw.body.length&&raw.body.length<=50?{id:String(raw.id||'p'),title:String(raw.title||''),body:raw.body,useCount:0}:null,
  normalizeCollection:(items:any[])=>items.map((i)=>g.HafizePromptLibrary.normalizeItem(i)).filter(Boolean)
 };
 await import('./prompt-library-safety.ts');
 safety=Object.values(g).find((v:any)=>v&&typeof v==='object'&&typeof v.analyzeLibrary==='function');
});

describe('prompt library health report',()=>{
 it('analyses a library with broken items instead of throwing, and names why each failed',()=>{
  const store:Store=new Map([['hafize.prompt-library.v1',JSON.stringify([{id:'a',body:'ok'},'metin',{id:'b',body:''},{id:'c',body:'x'.repeat(60)},{id:'a',body:'ok2'}])]]);
  const report=safety.analyzeLibrary(storage(store));
  expect(report.rawCount).toBe(5);
  expect(report.invalidIndexes).toEqual([1,2,3]);
  expect(report.invalidSamples).toEqual([{index:1,reason:'nesne değil'},{index:2,reason:'body boş'},{index:3,reason:'model sınırlarına uymuyor'}]);
  expect(report.duplicateIds).toEqual(['a']);
 });
 it('builds the safe repair on top of the report',()=>{
  const store:Store=new Map([['hafize.prompt-library.v1',JSON.stringify([{id:'a',body:'ok'},'metin'])]]);
  expect(()=>safety.buildSafeRepair(storage(store))).not.toThrow();
 });
});
