import {it,expect,vi} from 'vitest';
import {raceCandidates} from './agent-candidate-race.ts';
it('selects the first valid distinct proposal and aborts the slower generation',async()=>{
 let losingSignal:AbortSignal|undefined;
 const generate=vi.fn((model:string,signal:AbortSignal)=>model==='fast'?Promise.resolve({valid:true}):new Promise<{valid:boolean}>((_,reject)=>{losingSignal=signal;signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});}));
 const result=await raceCandidates(['slow','fast','ignored'],new AbortController().signal,generate,x=>x.valid);
 expect(result.winner?.model).toBe('fast');expect(generate).toHaveBeenCalledTimes(2);expect(losingSignal?.aborted).toBe(true);
});
it('retains invalid output for bounded repair and distinguishes model failures',async()=>{
 const result=await raceCandidates(['a','b'],new AbortController().signal,async model=>{if(model==='b')throw Error('failed');return {valid:false};},x=>x.valid);
 expect(result.winner?.model).toBe('a');expect(result.failures).toEqual(['b']);expect(result.winner?.result.valid).toBe(false);
});
it('does not select a valid-looking output after cancellation',async()=>{
 const controller=new AbortController();
 const result=await raceCandidates(['a'],controller.signal,async()=>{controller.abort();return {valid:true};},x=>x.valid);
 expect(result.winner).toBeNull();
});

it('records a real deadline separately and never selects a previously invalid draft after cancellation',async()=>{
 const controller=new AbortController();
 const result=await raceCandidates(['invalid','slow'],controller.signal,async(model,signal)=>{
  if(model==='invalid')return {valid:false};
  return new Promise<{valid:boolean}>((_,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});queueMicrotask(()=>controller.abort(new DOMException('deadline','TimeoutError')));});
 },x=>x.valid);
 expect(result.winner).toBeNull();expect(result.timedOut).toContain('slow');expect(result.failures).toEqual([]);
});

it('settles promptly on cancellation even when the generation transport ignores abort',async()=>{
 const controller=new AbortController();
 let late!:(value:{valid:boolean})=>void;
 const running=raceCandidates(['slow'],controller.signal,()=>new Promise<{valid:boolean}>(resolve=>{late=resolve;}),x=>x.valid);
 controller.abort(new DOMException('deadline','TimeoutError'));
 const result=await running;
 expect(result.winner).toBeNull();expect(result.timedOut).toEqual(['slow']);
 late({valid:true});await Promise.resolve();
 expect(result.results).toEqual([]);expect(result.failures).toEqual([]);
});
it('never dispatches generation for an already cancelled task',async()=>{
 const controller=new AbortController();controller.abort();
 const generate=vi.fn(async()=>({valid:true}));
 const result=await raceCandidates(['a','b'],controller.signal,generate,x=>x.valid);
 expect(result.winner).toBeNull();expect(generate).not.toHaveBeenCalled();
});
