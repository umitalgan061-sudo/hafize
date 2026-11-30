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
