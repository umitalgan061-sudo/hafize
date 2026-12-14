import {describe,it,expect} from 'vitest';
import {createScreenWatch,SCREEN_LIMITS} from './screen-watch.ts';
const frame={ownerId:'session-a',bytes:Buffer.from('x'),mime:'image/jpeg'};
function deferredVision(){
 const pending:Array<(text:string)=>void>=[];
 const watch=createScreenWatch({vision:()=>new Promise<{text:string}>(resolve=>pending.push(text=>resolve({text})))});
 return {watch,pending};
}
describe('screen observation admission and evidence',()=>{
 it('keeps capture order when a question completes before a background frame',async()=>{
  const {watch,pending}=deferredVision();
  const background=watch.observe(frame);
  const question=watch.observe({...frame,question:'Ekranda ne var?'});
  pending[1]!('Yeni görüntü');await question;
  expect(await watch.observe(frame)).toEqual({observed:false});
  pending[0]!('Eski görüntü');await background;
  const text=watch.contextFor(frame.ownerId);
  expect(text.indexOf('Eski görüntü')).toBeLessThan(text.indexOf('Yeni görüntü'));
 });
 it('bounds question concurrency and flags a rejected fresh question',async()=>{
  const {watch,pending}=deferredVision();
  const a=watch.observe(frame), b=watch.observe({...frame,question:'1'});
  expect(await watch.observe({...frame,question:'2'})).toEqual({observed:false});
  expect(pending).toHaveLength(2);
  pending[1]!('Birinci soru');pending[0]!('Eski');await Promise.all([a,b]);
  expect(watch.contextFor(frame.ownerId)).toContain('Son soru için yeni görüntü doğrulanamadı');
 });
 it('does not accept late observations after stop or source change',async()=>{
  const {watch,pending}=deferredVision();
  const a=watch.observe(frame);watch.end(frame.ownerId);
  const b=watch.observe({...frame,source:'camera'});
  pending[0]!('Eski ekran');expect(await a).toEqual({observed:false});
  pending[1]!('Kamera');await b;
  expect(watch.contextFor(frame.ownerId)).not.toContain('Eski ekran');
  const c=watch.observe({...frame,source:'camera'});
  const d=watch.observe(frame);
  pending[2]!('Eski kamera');expect(await c).toEqual({observed:false});
  pending[3]!('Yeni ekran');await d;
  expect(watch.contextFor(frame.ownerId)).not.toContain('Eski kamera');
 });
 it('bounds global admission, including in-flight calls after stop',async()=>{
  const {watch,pending}=deferredVision();
  const jobs=Array.from({length:SCREEN_LIMITS.maxConcurrent},(_,i)=>watch.observe({...frame,ownerId:'s'+i}));
  watch.end('s0');
  expect(await watch.observe({...frame,ownerId:'extra',question:'test'})).toEqual({observed:false});
  expect(pending).toHaveLength(SCREEN_LIMITS.maxConcurrent);
  pending.forEach(done=>done('ok'));await Promise.all(jobs);
 });
 it('prunes expired sessions and rejects stale or aborted model output',async()=>{
  let clock=0;
  let finish!:(v:{text:string})=>void;
  const watch=createScreenWatch({now:()=>clock,vision:()=>new Promise(resolve=>{finish=resolve;})});
  const task=watch.observe(frame);clock=SCREEN_LIMITS.sessionTtlMs+1;finish({text:'expired'});
  expect(await task).toEqual({observed:false});expect(watch.contextFor(frame.ownerId)).toBe('');
  const ctrl=new AbortController();const second=watch.observe({...frame,signal:ctrl.signal});ctrl.abort();finish({text:'aborted'});
  expect(await second).toEqual({observed:false});expect(watch.contextFor(frame.ownerId)).not.toContain('aborted');
 });
 it('keeps separate session scopes independent and caps retained sessions',async()=>{
  let clock=0;const watch=createScreenWatch({now:()=>clock,vision:async()=>({text:'evidence'})});
  for(let i=0;i<SCREEN_LIMITS.maxSessions;i++)await watch.observe({...frame,ownerId:'s'+i});
  expect(await watch.observe({...frame,ownerId:'overflow'})).toEqual({observed:false});
  expect(watch.contextFor('overflow')).toBe('');
  clock=SCREEN_LIMITS.sessionTtlMs+1;
  expect(await watch.observe({...frame,ownerId:'overflow'})).toEqual({observed:true});
  expect(watch.contextFor('s0')).toBe('');
 });
});

describe('capture cancellation',()=>{
 it('aborts the upstream signal when a capture ends and rejects late evidence',async()=>{
   let finish!:(value:{text:string})=>void;
   let signal:AbortSignal|undefined;
   const watch=createScreenWatch({vision:input=>{signal=input.signal;return new Promise(resolve=>{finish=resolve;});}});
   const job=watch.observe(frame);
   expect(signal?.aborted).toBe(false);
   watch.end(frame.ownerId);
   expect(signal?.aborted).toBe(true);
   finish({text:'late'});
   expect(await job).toEqual({observed:false});
   expect(watch.contextFor(frame.ownerId)).toBe('');
 });
 it('periodically discards expired sessions without needing another request',async()=>{
   let now=0;
   const watch=createScreenWatch({now:()=>now,vision:async()=>({text:'evidence'})});
   await watch.observe(frame);now=SCREEN_LIMITS.sessionTtlMs+1;watch.prune();
   expect(watch.status(frame.ownerId)).toEqual({active:false,events:0});
   watch.close();
 });
});

describe('explicit per-turn evidence freshness',()=>{
 it('does not label old data now when the browser failed to upload its current frame',async()=>{
  const watch=createScreenWatch({vision:async()=>({text:'prior frame'})});
  await watch.observe(frame);
  const context=watch.contextFor(frame.ownerId,false);
  expect(context).toContain('Son soru için yeni görüntü doğrulanamadı');
  expect(context).not.toContain('[şimdi]');
 });
});
