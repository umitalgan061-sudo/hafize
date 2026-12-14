import {describe,it,expect} from 'vitest';
import {normalizeWatch,verifyWatchEvidence,checkPublicWatch,watchName} from './proactive-watch.ts';
const spec={condition:'Hizmetin yeniden açıldığı resmi kaynaktan doğrulanmalı.',urls:['https://example.com/status']};
const page={url:spec.urls[0],readable:true,content:'Service restored. All systems are now operational.'};
describe('public condition watch',()=>{
 it('validates sources, strips no secret silently and deduplicates normalized input',()=>{
   expect(watchName(normalizeWatch(spec))).toBe(watchName(normalizeWatch({...spec,urls:[spec.urls[0],spec.urls[0]]})));
   for(const url of ['https://127.0.0.1/','https://user:pass@example.com/','https://example.com/?token=test','http://example.com/'])expect(()=>normalizeWatch({...spec,urls:[url]})).toThrow();
 });
 it('requires positive exact evidence from an observed source',()=>{
   expect(verifyWatchEvidence({matched:true,source:0,quote:page.content},[page])?.quote).toBe(page.content);
   expect(verifyWatchEvidence({matched:false,source:0,quote:page.content},[page])).toBeNull();
   expect(verifyWatchEvidence({matched:true,source:0,quote:'This claim is not present in the source.'},[page])).toBeNull();
   expect(verifyWatchEvidence({matched:true,source:1,quote:page.content},[page])).toBeNull();
 });
 it('does not classify unreadable pages or off-origin redirects',async()=>{
   let calls=0;
   expect(await checkPublicWatch(spec,{readPage:async()=>({...page,url:'https://elsewhere.example/status'}),classify:async()=>{calls++;return {};}})).toBeNull();
   expect(calls).toBe(0);
 });
 it('notifies only on a positive verified observation',async()=>{
   expect(await checkPublicWatch(spec,{readPage:async()=>page,classify:async()=>({matched:true,source:0,quote:page.content})})).toMatchObject({url:page.url,quote:page.content});
   expect(await checkPublicWatch(spec,{readPage:async()=>page,classify:async()=>({matched:false})})).toBeNull();
 });
});
