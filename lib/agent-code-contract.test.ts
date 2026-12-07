import {describe,it,expect} from 'vitest';
import {codeContract,contractInstruction,contractSource,normalizeCodeProposal} from './agent-code-contract.ts';
import {prepareVerifiedFileProposal} from './agent-file-patch-proposal.ts';
const source='export const x = 1;\nexport const y = 2;\n';
describe('code proposal contract',()=>{
 it('alternates one exact grammar per attempt',()=>{
  expect(codeContract(0,null)).toBe('hunks_json');
  expect(codeContract(1,'invalid_shape')).toBe('hunks_text');
  expect(codeContract(2,'invalid_shape')).toBe('hunks_json');
  expect(contractInstruction('hunks_text')).toContain('DONE');
  expect(contractSource('hunks_text',source)).toContain('1: export const x');
 });
 it('normalizes raw edits and keeps source quoting intact',async()=>{
  const raw='EDITS\n@@ 1:1 @@\nexport const x = "a\\nb";\n@@ END @@\n@@ 2:2 @@\nexport const y = 3;\n@@ END @@\nDONE';
  const answer=normalizeCodeProposal('hunks_text',raw,source);
  expect(answer).not.toBeNull();
  const result=await prepareVerifiedFileProposal({repository:'owner/repo',branch:'hafize/auto-test',path:'src/a.js'},{sha:'a'.repeat(40),content:source},answer);
  expect(result.patch?.content).toBe('export const x = "a\\nb";\nexport const y = 3;\n');
 });
 it('rejects truncated, malformed, overlapping and unrelated output',()=>{
  const raw='EDITS\n@@ 1:1 @@\nexport const x = 3;\n@@ END @@\nDONE';
  for(const bad of [raw.replace('\nDONE',''),raw.replace('@@ END @@',''),raw.replace('1:1','0:1'),raw.replace('1:1','1:100'),raw.replace('DONE','@@ 1:1 @@\nexport const x=4;\n@@ END @@\nDONE'),'explanation\n'+raw,raw+'\nextra'])expect(normalizeCodeProposal('hunks_text',bad,source)).toBeNull();
  expect(normalizeCodeProposal('hunks_text','NONE',source)).toBe('null');
  expect(normalizeCodeProposal('hunks_json',JSON.stringify({content:source}),source)).toBeNull();
  expect(normalizeCodeProposal('hunks_json',JSON.stringify({edits:[],path:'other.js'}),source)).toBeNull();
  expect(normalizeCodeProposal('hunks_json',raw,source)).toBeNull();
 });
});

it('uses bounded full source as a separate grammar and rejects incomplete envelopes',()=>{
 expect(codeContract(2,'invalid_shape',8000)).toBe('full_text');
 expect(codeContract(2,'invalid_shape',48000)).toBe('hunks_json');
 expect(contractSource('full_text',source)).toBe(source);
 const raw='SOURCE\nexport const x=3;\nexport const y=4;\n\nEND_SOURCE';
 expect(JSON.parse(normalizeCodeProposal('full_text',raw,source)!)).toEqual({content:'export const x=3;\nexport const y=4;\n'});
 expect(normalizeCodeProposal('full_text',raw.replace('\nEND_SOURCE',''),source)).toBeNull();
 expect(normalizeCodeProposal('full_text',raw+'\nextra',source)).toBeNull();
});

it('chooses complete bounded Python source for initial and malformed-edit retries',()=>{
 expect(codeContract(0,null,4000,'tests/test_core.py')).toBe('full_text');
 expect(codeContract(1,'invalid_block',4000,'tests/test_core.py')).toBe('full_json');
 expect(codeContract(2,'invalid_shape',4000,'tests/test_core.py')).toBe('full_text');
 expect(codeContract(0,null,48000,'tests/test_core.py')).toBe('hunks_json');
});

it('uses the successful dedicated probe contract and diversifies independent candidates',async()=>{
 const {deliveryCodeContract,retakeSourceGoal}=await import('./agent-code-contract.ts');
 expect(deliveryCodeContract('openai/gpt-oss-120b',0,null,4500,'src/engine.js',true)).toBe('full_json');
 expect(deliveryCodeContract('nvidia/lightning',0,null,4500,'src/engine.js',true)).toBe('hunks_json');
 expect(deliveryCodeContract('openai/gpt-oss-120b',0,null,18000,'src/diagnostics.js',true)).toBe('anchor_json');
 expect(deliveryCodeContract('other',1,'invalid_shape',18000,'src/diagnostics.js',false)).toBe('anchor_json');
 const target={repository:'owner/repo',branch:'hafize/auto-test',path:'src/a.js'};
 const raw=JSON.stringify({find:'export const x = 1;',replace:'export const x = 3;'});
 expect(contractSource('anchor_json',source)).toBe(source);
 const result=await prepareVerifiedFileProposal(target,{sha:'a'.repeat(40),content:source},normalizeCodeProposal('anchor_json',raw,source));
 expect(result.patch?.content).toBe(source.replace('x = 1','x = 3'));
 expect(normalizeCodeProposal('anchor_json',JSON.stringify({find:'x',replace:'y',path:'other.js'}),source)).toBeNull();
 expect(normalizeCodeProposal('anchor_json',JSON.stringify({content:source}),source)).toBeNull();
 expect(retakeSourceGoal('umitalgan061-sudo/retake','src/depth.js','export function normalizeDepth(value){}; return minutes;')).toContain('valid supported depth');
 expect(retakeSourceGoal('other/repo','src/depth.js','export function normalizeDepth(value){}; return minutes;')).toBe('');
 expect(retakeSourceGoal('umitalgan061-sudo/retake','src/depth.js','unrelated')).toBe('');
});

it('allows only one bounded alternate-contract retry after a responsive dedicated model',async()=>{
 const {deliveryCodeContract,mayRetryDedicatedCode}=await import('./agent-code-contract.ts');
 expect(mayRetryDedicatedCode('no_proposal','openai/gpt-oss-120b',true,true,false)).toBe(true);
 for(const reason of ['generation_incomplete','review_unavailable','requirement_not_met',null])expect(mayRetryDedicatedCode(reason,'openai/gpt-oss-120b',true,true,false)).toBe(false);
 expect(mayRetryDedicatedCode('invalid_shape','openai/gpt-oss-120b',true,true,true)).toBe(false);
 expect(mayRetryDedicatedCode('invalid_shape','openai/gpt-oss-120b',true,false,false)).toBe(false);
 expect(deliveryCodeContract('openai/gpt-oss-120b',1,'no_proposal',4500,'src/engine.js',true)).toBe('anchor_json');
 expect(deliveryCodeContract('openai/gpt-oss-120b',1,'invalid_shape',18000,'src/diagnostics.js',true)).toBe('hunks_json');
});
