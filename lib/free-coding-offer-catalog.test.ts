import {describe,expect,it,vi} from 'vitest';
import {createFreeCodingOfferCatalog,freeCodingCatalogCommand,formatFreeCodingCatalog,validateFreeCodingCatalog,FREE_CODING_CATALOG_MAX_BYTES} from './free-coding-offer-catalog.ts';
const now=Date.parse('2026-12-24T00:00:00.000Z');
const entry=(overrides:Record<string,unknown>={})=>({id:'example-api',name:'Example API',category:'api-free-tier',url:'https://example.com',page:'https://catalog.example/provider/example-api/',card_required:false,offering:'Free model allowance for developers.',limits:'100 requests per day.',last_verified:'2026-12-23',models:[{family:'example-coder'}],api:{base_url:'https://api.example.com/v1',key_url:'https://example.com/keys',openai_compatible:true,model_ids:['example-coder-free']},data_use:{trains:'no'},...overrides});
const fixture=(entries=[entry()])=>({generated:'2026-12-23',source:'https://github.com/mvalentsev/awesome-free-ai-coding',site:'https://mvalentsev.github.io/awesome-free-ai-coding',entries});
describe('Awesome Free AI Coding catalog',()=>{
 it('validates current entries and distinguishes callable API offers from other categories',()=>{
  const snapshot=validateFreeCodingCatalog(fixture([entry(),entry({id:'agent-tool',name:'Agent Tool',category:'agent-cli',api:undefined})]),{now});
  expect(snapshot.offers).toHaveLength(2);
  expect(snapshot.offers[0]).toMatchObject({openAiCompatible:true,cardRequired:false,modelIds:['example-coder-free'],dataUse:'no'});
  expect(snapshot.offers[1]).toMatchObject({openAiCompatible:false,category:'agent-cli'});
 });
 it('rejects spoofed sources, stale/future snapshots, duplicate ids and unsafe provider URLs',()=>{
  expect(()=>validateFreeCodingCatalog({...fixture(),source:'https://attacker.example'},{now})).toThrow('FREE_CODING_CATALOG_SCHEMA_INVALID');
  expect(()=>validateFreeCodingCatalog({...fixture(),generated:'2026-01-01'},{now})).toThrow('FREE_CODING_CATALOG_STALE_OR_FUTURE');
  expect(()=>validateFreeCodingCatalog({...fixture(),generated:'2027-01-01'},{now})).toThrow('FREE_CODING_CATALOG_STALE_OR_FUTURE');
  expect(()=>validateFreeCodingCatalog(fixture([entry(),entry()]),{now})).toThrow('FREE_CODING_CATALOG_DUPLICATE_ID');
  expect(()=>validateFreeCodingCatalog(fixture([entry({url:'http://example.com'})]),{now})).toThrow('FREE_CODING_CATALOG_URL_INVALID');
  expect(()=>validateFreeCodingCatalog(fixture([entry({api:{base_url:'http://127.0.0.1/v1',openai_compatible:true}})]),{now})).toThrow('FREE_CODING_CATALOG_URL_INVALID');
 });
 it('excludes archived and delisted offers',()=>{
  const snapshot=validateFreeCodingCatalog(fixture([entry(),entry({id:'old',archived:true}),entry({id:'removed',delisted:{on:'2026-12-20'}})]),{now});
  expect(snapshot.offers.map(row=>row.id)).toEqual(['example-api']);
 });
 it('fetches a bounded snapshot lazily, deduplicates concurrent refresh and caches it',async()=>{
  const fetchImpl=vi.fn(async()=>Response.json(fixture([entry(),entry({id:'agent-tool',category:'agent-cli',api:undefined})])));
  const catalog=createFreeCodingOfferCatalog({fetchImpl,now:()=>now});
  expect(catalog.status().freshness).toBe('unavailable');
  const [a,b]=await Promise.all([catalog.refresh(),catalog.refresh()]);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(a.totalOffers).toBe(2);
  expect(a.openAiCompatibleOffers).toBe(1);
  expect(b.providersEnabled).toBe(false);
  await catalog.refresh();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
 });
 it('keeps last-known-good data when a refresh fails',async()=>{
  let fail=false,clock=now;
  const fetchImpl=vi.fn(async()=>fail?new Response('broken',{status:503}):Response.json(fixture()));
  const catalog=createFreeCodingOfferCatalog({fetchImpl,now:()=>clock});
  const first=await catalog.refresh();
  expect(first.freshness).toBe('fresh');
  clock+=13*60*60_000;fail=true;
  const stale=await catalog.refresh();
  expect(stale.totalOffers).toBe(1);
  expect(stale.lastError).toBe('FREE_CODING_CATALOG_FETCH_FAILED');
 });
 it('bounds response payloads',async()=>{
  const fetchImpl=vi.fn(async()=>new Response('x'.repeat(FREE_CODING_CATALOG_MAX_BYTES+1),{headers:{'content-type':'application/json'}}));
  const catalog=createFreeCodingOfferCatalog({fetchImpl,now:()=>now});
  await expect(catalog.refresh()).rejects.toThrow('FREE_CODING_CATALOG_TOO_LARGE');
 });
 it('recognizes only explicit whole-message catalog commands',()=>{
  expect(freeCodingCatalogCommand('Ücretsiz kodlama kataloğu')).toBe('summary');
  expect(freeCodingCatalogCommand('Ücretsiz kodlama APIleri')).toBe('apis');
  expect(freeCodingCatalogCommand('Ücretsiz yapay zeka kodlama ajanları')).toBe('agents');
  expect(freeCodingCatalogCommand('  ÜCRETSİZ YAPAY ZEKA KODLAMA AJANLARI?  ')).toBe('agents');
  expect(freeCodingCatalogCommand('Ücretsiz kodlama kart istemeyenler')).toBe('no-card');
  expect(freeCodingCatalogCommand('Bana ücretsiz kodlama servisleri anlat')).toBeNull();
 });
 it('formats source and cautions without suggesting that an offer is already enabled',async()=>{
  const catalog=createFreeCodingOfferCatalog({fetchImpl:async()=>Response.json(fixture()),now:()=>now});
  const text=formatFreeCodingCatalog(await catalog.refresh(),'apis');
  expect(text).toContain('example-api');
  expect(text).toContain('hiçbir sağlayıcı etkinleştirilmedi');
  expect(text).toContain('https://api.example.com/v1');
 });
});
