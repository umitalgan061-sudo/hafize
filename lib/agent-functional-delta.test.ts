import {describe,it,expect} from 'vitest';
import {commentOrFormattingOnly,functionalChangeRequired,parseFunctionalReview} from './agent-functional-delta.ts';
describe('functional delivery quality',()=>{
 it('recognizes the superficial comment change without treating actual source edits as cosmetic',()=>{
  const a='export class SurfaceTracker { constructor(){ this.tableNormal = new Vector3(0,1,0); // Y-up\n } }';
  expect(commentOrFormattingOnly('SurfaceTracker.js',a,a.replace('Y-up','Assumes vertical surfaces are up'))).toBe(true);
  expect(commentOrFormattingOnly('SurfaceTracker.js',a,a.replace('0,1,0','0,0,1'))).toBe(false);
  expect(commentOrFormattingOnly('main.js','const url="https://a";','const url="https://b";')).toBe(false);
  expect(commentOrFormattingOnly('main.js','const x=/a/;','const x=/b/;')).toBe(false);
  expect(commentOrFormattingOnly('main.js','const a=1;','const a = 1;')).toBe(true);
  expect(commentOrFormattingOnly('README.md','old','new')).toBe(false);
 });
 it('only applies functional quality to development requests',()=>{
  expect(functionalChangeRequired('Gerçek masa algılamayı geliştir, Rapier entegre et.')).toBe(true);
  expect(functionalChangeRequired('Yorum satırlarını düzenle ve güncelle.')).toBe(false);
  expect(functionalChangeRequired('Sadece oku.')).toBe(false);
 });
 it('accepts only the exact review data contract, not claims, actions or partial output',()=>{
  const accepted={addressesRequirement:true,substantive:true,preservesExistingBehavior:true};
  expect(parseFunctionalReview(JSON.stringify(accepted))).toBe('accepted');
  expect(parseFunctionalReview(JSON.stringify({...accepted,substantive:false}))).toBe('insufficient');
  for(const x of [null,'true','{}','{"substantive":true}',JSON.stringify({...accepted,tool:'github_develop'}),JSON.stringify({...accepted,substantive:'true'})])expect(parseFunctionalReview(x)).toBe('invalid');
 });
});
