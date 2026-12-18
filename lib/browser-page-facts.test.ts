import {describe,expect,it} from 'vitest';
import {pageFacts} from '../browser-worker/shared-tab.mjs';
import {validPageFacts,type SharedView} from '../public/typed/local-browser-client.ts';
import {rememberPage,researchNote,type AgentState} from '../public/typed/browser-agent-driver.ts';
import {buildStepPayload,parseStepRequest,StepInputError} from './browser-agent-step.ts';

// Tables a reader can see and the site's own schema.org offers reach the model
// as structured page data. Every layer checks the shape again: the worker,
// the panel and the server. A price shown only in a table counts as read.

const table={caption:'Tarifeler',headers:['Paket','Fiyat'],rows:[['Temel','199 TL'],['Pro','349 TL']]};
const offer={name:'Kulaklık',price:'1299.90',currency:'TRY',availability:'in_stock'};

describe('worker page facts',()=>{
 it('keeps the expected shape and trims sizes',()=>{
  const long='x'.repeat(100);
  const out=pageFacts({tables:[{...table,caption:long,headers:Array(9).fill('h'),rows:Array(12).fill(Array(9).fill(long)),extra:1},table,table],offers:Array(9).fill(offer)});
  expect(out.tables).toHaveLength(2);
  expect(out.tables[0].caption).toHaveLength(80);
  expect(out.tables[0].headers).toHaveLength(6);
  expect(out.tables[0].rows).toHaveLength(8);
  expect(out.tables[0].rows[0]).toHaveLength(6);
  expect(out.tables[0].rows[0][0]).toHaveLength(40);
  expect(out.tables[0]).not.toHaveProperty('extra');
  expect(out.offers).toHaveLength(6);
 });
 it('drops offers whose price is not a plain number and cleans the rest',()=>{
  const out=pageFacts({offers:[{...offer,price:'ücretsiz'},{...offer,price:'1e9'},{...offer,currency:'tl',availability:'sat beni'},{name:5,price:'10'}]});
  expect(out.offers).toEqual([{...offer,currency:'',availability:'unknown'},{name:'',price:'10',currency:'',availability:'unknown'}]);
 });
 it('returns nothing for anything that is not the shape',()=>{
  expect(pageFacts(null)).toEqual({tables:[],offers:[]});
  expect(pageFacts({tables:'x',offers:{}})).toEqual({tables:[],offers:[]});
  expect(pageFacts({tables:[{rows:[['','']]}]})).toEqual({tables:[],offers:[]});
 });
});

describe('panel check',()=>{
 it('accepts the worker shape on the general web only',()=>{
  expect(validPageFacts({tables:[table],offers:[offer]},true)).toBe(true);
  expect(validPageFacts({},false)).toBe(true);
  expect(validPageFacts({tables:[table],offers:[offer]},false)).toBe(false);
 });
 it('refuses oversized or malformed facts',()=>{
  expect(validPageFacts({tables:[table,table,table],offers:[]},true)).toBe(false);
  expect(validPageFacts({tables:[{...table,rows:[['x'.repeat(41)]]}],offers:[]},true)).toBe(false);
  expect(validPageFacts({tables:[],offers:[{...offer,price:'<b>1</b>'}]},true)).toBe(false);
  expect(validPageFacts({tables:[],offers:[{...offer,availability:'yes'}]},true)).toBe(false);
  expect(validPageFacts({tables:[]},true)).toBe(false);
 });
});

describe('server step request',()=>{
 const base=(page:Record<string,unknown>,web=true)=>({goal:'En ucuz paketi bul',step:0,...(web?{web:true}:{}),page:{title:'Fiyatlar',headings:[],elements:[],url:'https://example.com/',...page},changes:[],history:[]});
 it('passes tables and offers to the model as page data',()=>{
  const req=parseStepRequest(base({tables:[table],offers:[offer]}));
  expect(req.page.tables).toEqual([table]);
  expect(req.page.offers).toEqual([offer]);
  const text=buildStepPayload(req).messages[1].content as string;
  expect(text).toContain('"tables":[{"caption":"Tarifeler"');
  expect(text).toContain('"offers":[{"name":"Kulaklık","price":"1299.90"');
  expect(buildStepPayload(req).messages[0].content).toMatch(/tables sayfadaki görünür veri tablolarıdır/);
 });
 it('refuses them off the general web and when malformed',()=>{
  expect(()=>parseStepRequest({...base({}, false),page:{title:'x',headings:[],elements:[{ref:'e0',role:'button',name:'a'}],tables:[table]}})).toThrow(StepInputError);
  for(const bad of [{tables:[table,table,table]},{tables:[{...table,note:'x'}]},{tables:[{...table,rows:[]}]},{offers:[{...offer,price:'bedava'}]},{offers:[{...offer,currency:'TL'}]},{offers:[{...offer,availability:'var'}]},{offers:[{...offer,extra:1}]}])
   expect(()=>parseStepRequest(base(bad)),JSON.stringify(bad)).toThrow(StepInputError);
 });
});

describe('research note with structured data',()=>{
 const at=Date.UTC(2026,11,17,12,5);
 const view=(extra:Partial<SharedView>)=>({url:'https://example.com/fiyat',title:'Fiyatlar',text:'Paketlerimizi inceleyin.',...extra} as SharedView);
 it('counts a price shown only in a table or the site offer as read',()=>{
  const state:AgentState={goal:'g',steps:0,history:[],web:true};
  rememberPage(state,view({tables:[table],offers:[offer]}),at);
  expect(researchNote('En ucuzu Temel, 199 TL.',state.seen!).caution).toMatch(/itibarıyla example\.com sayfasında görüldü/);
  expect(researchNote('Kulaklık 1.299,90 TL.',state.seen!).caution).toMatch(/itibarıyla/);
  expect(researchNote('Pro 399 TL.',state.seen!).caution).toMatch(/doğrulanamadı: 399 TL/);
 });
});
