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
 expect(result.winner).toBeNull();expect(result.failures).toEqual(['b']);expect(result.results[0]).toEqual({model:'a',result:{valid:false}});
});
it('does not select a valid-looking output after cancellation',async()=>{
 const controller=new AbortController();
 const result=await raceCandidates(['a'],controller.signal,async()=>{controller.abort();return {valid:true};},x=>x.valid);
 expect(result.winner).toBeNull();
});

it('reports a timed-out provider even when its shared deadline expires',async()=>{
 const controller=new AbortController();
 const result=await raceCandidates(['slow'],controller.signal,async(_model,signal)=>{controller.abort();signal.throwIfAborted();return {valid:true};},x=>x.valid);
 expect(result.winner).toBeNull();expect(result.failures).toEqual(['slow']);
});

it('keeps all rejected candidates as repair data without promoting either to a winner',async()=>{
 const result=await raceCandidates(['a','b'],new AbortController().signal,async model=>({valid:false,model}),x=>x.valid);
 expect(result.winner).toBeNull();expect(result.results.map(x=>x.model).sort()).toEqual(['a','b']);
});


it('terminates on abort even when all providers ignore the cancellation signal',async()=>{
 const c=new AbortController();const pending=raceCandidates(['a','b'],c.signal,()=>new Promise<{valid:boolean}>(()=>{}),x=>x.valid);
 await Promise.resolve();c.abort();const result=await pending;
 expect(result.winner).toBeNull();expect(result.failures.sort()).toEqual(['a','b']);
});
it('does not dispatch a provider when the task was already cancelled',async()=>{
 const c=new AbortController();c.abort();const generate=vi.fn(async()=>({valid:true}));
 expect((await raceCandidates(['a'],c.signal,generate,x=>x.valid)).winner).toBeNull();
 expect(generate).not.toHaveBeenCalled();
});

it('separates candidates stopped by the deadline from providers that actually failed',async()=>{
 const c=new AbortController();
 const result=await raceCandidates(['broken','slow'],c.signal,(model,signal)=>model==='broken'?Promise.reject(Error('HTTP 500')):new Promise<{valid:boolean}>((_,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});setTimeout(()=>c.abort(new DOMException('deadline','TimeoutError')),5);}),x=>x.valid);
 expect(result.winner).toBeNull();
 expect(result.failures.sort()).toEqual(['broken','slow']);
 expect(result.interrupted).toEqual(['slow']);
});

it('trims and deduplicates model identifiers before spending either slot',async()=>{
 const generate=vi.fn(async(model:string)=>model);
 const race=await raceCandidates([' ', ' a ', 'a', 'b'],new AbortController().signal,generate,model=>model==='b');
 expect(generate.mock.calls.map(c=>c[0])).toEqual(['a','b']);
 expect(race.winner?.model).toBe('b');
});
it('rejects an otherwise valid proposal cancelled during validation',async()=>{
 const c=new AbortController();
 const race=await raceCandidates(['a'],c.signal,async()=>1,()=>{c.abort();return true;});
 expect(race.winner).toBeNull();
});
