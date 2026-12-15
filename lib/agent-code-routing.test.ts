import {describe,it,expect} from 'vitest';
import {createCodeRouting,structuredCodePayload,boundedCodeCall,boundedReviewInput} from './agent-code-routing.ts';
describe('structured coding model routing',()=>{
 const chain=[{model:'nvidia/ultra',ready:true},{model:'nvidia/lightning',ready:true},{model:'nvidia/bolt',ready:true},{model:'nvidia/vision',ready:true},{model:'nvidia/coder',ready:false}];
 it('starts with a ready fast model and learns from actual source proposal outcomes',()=>{
  const router=createCodeRouting();
  expect(router.choose(chain,new Set())).toBe('nvidia/lightning');
  router.record('nvidia/lightning','truncated');
  expect(router.choose(chain,new Set())).toBe('nvidia/bolt');
  router.record('nvidia/bolt','accepted');
  expect(router.choose(chain,new Set())).toBe('nvidia/bolt');
  expect(router.choose(chain,new Set(['nvidia/bolt','nvidia/lightning']))).toBe('nvidia/ultra');
  expect(router.choose(chain,new Set(['nvidia/bolt','nvidia/lightning','nvidia/ultra']))).toBeNull();
  expect(createCodeRouting().choose(chain,new Set())).toBe('nvidia/lightning');
 });
 it('selects a distinct reviewer independently of editor quality scores',()=>{
  const router=createCodeRouting();
  router.record('nvidia/bolt','accepted');
  expect(router.choose(chain,new Set(['nvidia/bolt']),'reviewer')).toBe('nvidia/lightning');
  expect(router.choose(chain,new Set(['nvidia/lightning','nvidia/bolt']),'reviewer')).toBe('nvidia/ultra');
 });
 it('applies only the existing supported Lightning thinking flag to exact structured requests',()=>{
  const payload={model:'nvidia/ultra',max_tokens:8192,messages:[],chat_template_kwargs:{enable_thinking:true}};
  expect(structuredCodePayload(payload,'nvidia/lightning')).toEqual({...payload,model:'nvidia/lightning',chat_template_kwargs:{enable_thinking:false}});
  expect(structuredCodePayload(payload,'nvidia/bolt')).toEqual({model:'nvidia/bolt',max_tokens:8192,messages:[]});
  expect(payload.chat_template_kwargs.enable_thinking).toBe(true);
 });
});

it('prioritizes capable models for complex files and recognizes repeated timeouts without globally banning a model',()=>{
 const router=createCodeRouting();
 const chain=[{model:'nvidia/nemotron-3.5-bolt-e4b',ready:true},{model:'nvidia/nemotron-3-ultra-550b-a55b',ready:true},{model:'mistralai/mistral-large-4-1t-a52b',ready:true}];
 expect(router.choose(chain,new Set(),'editor','complex')).toBe(chain[1]!.model);
 router.record(chain[1]!.model,'timeout');router.record(chain[1]!.model,'timeout');
 expect(router.shouldAvoid(chain[1]!.model)).toBe(true);
 expect(router.choose(chain,new Set(),'editor','complex')).toBe(chain[2]!.model);
 router.record(chain[1]!.model,'accepted');
 expect(router.shouldAvoid(chain[1]!.model)).toBe(false);
 expect(createCodeRouting().shouldAvoid(chain[1]!.model)).toBe(false);
});

it('prefers the available 120B coding lane without using the same editor for review',()=>{
 const chain=[{model:'nvidia/lightning',ready:true},{model:'openai/gpt-oss-120b',ready:true},{model:'nvidia/ultra',ready:true}];
 const r=createCodeRouting();
 expect(r.choose(chain,new Set(),'editor','complex')).toBe('openai/gpt-oss-120b');
 expect(r.choose(chain,new Set(['openai/gpt-oss-120b']),'reviewer')).toBe('nvidia/lightning');
 expect(r.choose(chain.map(row=>({...row,ready:row.model!=='openai/gpt-oss-120b'})),new Set(),'editor','normal')).toBe('nvidia/lightning');
});

it('avoids a timed-out model across subsequent files in the same task',()=>{
 const r=createCodeRouting();
 r.record('nvidia/slow','timeout');
 expect(r.shouldAvoid('nvidia/slow')).toBe(true);
 expect(createCodeRouting().shouldAvoid('nvidia/slow')).toBe(false);
});
it('returns on deadline even if the provider ignores cancellation',async()=>{
 const controller=new AbortController();
 const keepAlive=setInterval(()=>{},50);
 try{await expect(boundedCodeCall(controller.signal,20,()=>new Promise(()=>{}))).rejects.toMatchObject({name:'TimeoutError'});}
 finally{clearInterval(keepAlive);}
 expect(controller.signal.aborted).toBe(false);
});
it('never removes the before or after source when limiting review context',()=>{
 const input={before:'a'.repeat(500),after:'b'.repeat(500),moduleInterfaces:['x'],relatedSources:['y'.repeat(1000),'z'.repeat(1000)]};
 const result=boundedReviewInput(input,1300);
 expect(result.before).toBe(input.before);expect(result.after).toBe(input.after);
 expect(result.moduleInterfaces).toEqual(input.moduleInterfaces);
 expect(result.relatedSources).toEqual([]);expect(input.relatedSources.length).toBe(2);
});


it('keeps editor and reviewer evidence independent and selects a stronger complex reviewer',()=>{
 const r=createCodeRouting();
 const chain=[{model:'nvidia/lightning',ready:true},{model:'nvidia/ultra',ready:true},{model:'mistralai/mistral-large',ready:true}];
 r.record('nvidia/ultra','timeout','editor');
 expect(r.shouldAvoid('nvidia/ultra','editor')).toBe(true);
 expect(r.shouldAvoid('nvidia/ultra','reviewer')).toBe(false);
 expect(r.choose(chain,new Set(),'reviewer','complex')).toBe('nvidia/ultra');
 r.record('nvidia/ultra','timeout','reviewer');
 expect(r.shouldAvoid('nvidia/ultra','reviewer')).toBe(true);
 expect(r.choose(chain,new Set(),'reviewer','complex')).toBe('mistralai/mistral-large');
 r.record('nvidia/lightning','accepted','reviewer');
 expect(r.shouldAvoid('nvidia/ultra','editor')).toBe(true);
});

it('keeps provider errors apart from deadlines when deciding which models to avoid',async()=>{
 const {modelFailureOutcome}=await import('./agent-code-routing.ts');
 const r=createCodeRouting();
 r.record('nvidia/flaky','provider_error');
 expect(r.shouldAvoid('nvidia/flaky')).toBe(false);
 r.record('nvidia/slow','timeout');
 expect(r.shouldAvoid('nvidia/slow')).toBe(true);
 const expired=new AbortController();expired.abort(new DOMException('t','TimeoutError'));
 expect(modelFailureOutcome(Error('HTTP 503'))).toBe('provider_error');
 expect(modelFailureOutcome(new DOMException('t','TimeoutError'))).toBe('timeout');
 expect(modelFailureOutcome(Error('HTTP 503'),expired.signal)).toBe('timeout');
 expect(modelFailureOutcome(Error('HTTP 503'),new AbortController().signal)).toBe('provider_error');
});
