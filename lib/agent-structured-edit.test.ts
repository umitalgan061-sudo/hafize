import {describe,it,expect} from 'vitest';
import {applyStructuredEdit,numberedSource} from './agent-structured-edit.ts';
import {prepareVerifiedFileProposal} from './agent-file-patch-proposal.ts';
describe('verified numbered source edit protocol',()=>{
 const source='import {A} from "./a.js";\nconst x=1;\nexport function f(){\n return x;\n}\n';
 it('applies multiple original coordinates atomically and preserves unrelated lines',()=>{
  expect(numberedSource(source)).toContain('4:  return x;');
  const result=applyStructuredEdit(source,{edits:[{startLine:4,endLine:4,replacement:' return x*2;'},{startLine:2,endLine:2,replacement:'const x=5;'},{startLine:1,endLine:0,replacement:'// header'}]});
  expect(result).toEqual({content:'// header\nimport {A} from "./a.js";\nconst x=5;\nexport function f(){\n return x*2;\n}\n',reason:null});
 });
 it('validates every hunk before changing any content',()=>{
  const edit={startLine:2,endLine:2,replacement:'const x=7;'};
  for(const edits of [[edit,{...edit,replacement:'bad'}],[{...edit,startLine:0}],[{...edit,endLine:999}],[{...edit,startLine:1.5}],[{...edit,path:'other.js'}],[{...edit,replacement:'\0'}],Array.from({length:17},()=>edit)])expect(applyStructuredEdit(source,{edits}).content).toBeNull();
  expect(applyStructuredEdit(source,{edits:[edit],repository:'other/repo'}).content).toBeNull();
  expect(applyStructuredEdit(source,{edits:[{...edit,replacement:'const x=1;'}]}).content).toBeNull();
  expect(applyStructuredEdit(source,{edits:[{...edit,replacement:''}]}).content).toBe(source.replace('const x=1;\n',''));
 });
 it('preserves immutable SHA and validates complete final source',async()=>{
  const target={repository:'owner/repo',branch:'hafize/auto-edit',path:'src/main.js'},snapshot={sha:'a'.repeat(40),content:source};
  const valid=await prepareVerifiedFileProposal(target,snapshot,JSON.stringify({edits:[{startLine:2,endLine:2,replacement:'const x=2;'},{startLine:4,endLine:4,replacement:' return x+1;'}]}));
  expect(valid.patch).toMatchObject({...target,existingSha:snapshot.sha,content:source.replace('x=1','x=2').replace('return x;','return x+1;')});
  const invalid=await prepareVerifiedFileProposal(target,snapshot,JSON.stringify({edits:[{startLine:4,endLine:4,replacement:' await x;'}]}));
  expect(invalid.reason).toBe('invalid_syntax');
 });
});
