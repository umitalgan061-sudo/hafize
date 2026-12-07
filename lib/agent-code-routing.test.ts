import {describe,it,expect} from 'vitest';
import {createCodeRouting,structuredCodePayload} from './agent-code-routing.ts';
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
