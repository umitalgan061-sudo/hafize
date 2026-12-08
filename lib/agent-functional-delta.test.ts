import {describe,it,expect} from 'vitest';
import {commentOrFormattingOnly,functionalChangeRequired,parseFunctionalReview,parseDetailedFunctionalReview,reviewRepairHints,requiresScopedReview} from './agent-functional-delta.ts';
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

it('requires exact server-approved candidate for scoped edits, never a model-supplied approval',()=>{
 const path='game/src/SurfaceTracker.js',paths=new Set([path]);
 const payload={operation:'file',path,repository:'owner/repo',branch:'hafize/auto-game',content:'export const x=2;'};
 const args=JSON.stringify(payload),approved={id:'server-1',payload};
 expect(requiresScopedReview(paths,'github_develop',args,'model-1',null)).toBe(true);
 expect(requiresScopedReview(paths,'github_develop',args,'model-1',approved)).toBe(true);
 expect(requiresScopedReview(paths,'github_develop',JSON.stringify({...payload,content:'wrong'}),'server-1',approved)).toBe(true);
 expect(requiresScopedReview(paths,'github_develop',args,'server-1',approved)).toBe(false);
 expect(requiresScopedReview(paths,'github_develop',JSON.stringify({...payload,path:'game/test.js'}),'model-1',null)).toBe(false);
 expect(requiresScopedReview(paths,'github_read_file',args,'model-1',null)).toBe(false);
});
it('preserves ASI-sensitive line breaks',()=>{
 expect(commentOrFormattingOnly('app.js','function f(){return 1;}','function f(){return\n1;}')).toBe(false);
});

it('detects the observed comment-only edit even before unchanged template and division expressions',()=>{
 const original='export class SurfaceTracker { constructor(){ this.tableNormal = new Vector3(0,1,0); // Y-up\n const url = `https://cdn.example/${file}`; const half = 1/2; } }';
 expect(commentOrFormattingOnly('SurfaceTracker.js',original,original.replace('Y-up','Assumes vertical surfaces are up'))).toBe(true);
 expect(commentOrFormattingOnly('SurfaceTracker.js',original,original.replace('Y-up','new comment').replace('1/2','1/3'))).toBe(false);
 expect(commentOrFormattingOnly('main.js','const s = "// abc";','const s = "// xyz";')).toBe(false);
 const p='src/app.js';
 expect(requiresScopedReview(new Set([p]),'github_develop',JSON.stringify({operation:'file',path:' '+p+' '}),'unreviewed',null)).toBe(true);
});

it('does not disable functional review when the owner forbids superficial edits, including the actual game request',()=>{
 const request='GitHub deposu: umitalgan061-sudo/hafize\nMevcut hafize/auto-403fd121791f46ee85ed2af8b24a010d dalında projeyi kapsamlı şekilde geliştir, dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n1. kale-muhafizi-ar/src/ar/SurfaceTracker.js\n2. kale-muhafizi-ar/src/physics/PhysicsWorld.js\n3. kale-muhafizi-ar/src/input/InputManager.js\n4. kale-muhafizi-ar/src/main.js\n5. kale-muhafizi-ar/src/engine/GameEngine.js\n6. kale-muhafizi-ar/src/ar/HandTracker.js\n7. kale-muhafizi-ar/src/ar/ARManager.js\nYeni V5 geliştirme motorunu, otomatik görev kuyruğunu, bağımsız model denetimini ve hata kurtarma mekanizmalarını kullan.\nGerçek masa algılama, dört köşe kalibrasyonu, mekânsal sabitleme, Rapier fizik motoru, el hareketleri, kamera perspektifi ve oyun mekaniklerini işlevsel olarak geliştir.\nYalnızca yorum satırı veya parametre değişiklikleriyle yetinme. Gerçek özellikler geliştir. Modüller arası uyumluluğu sağla.\nÖnceki 27 commit’i koru. Kullanılabilir uzman ajanlarından yararlan. Oyuna özel testleri oluştur ve çalıştır.\nMevcut PR #1151 üzerinden devam et. Yeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
 expect(functionalChangeRequired(request)).toBe(true);
 expect(functionalChangeRequired(request,true)).toBe(true);
 for(const task of ['Özellik geliştir, yorumları da güncelle.','Kodun hatasını düzelt, dokümantasyonu da güncelle.','Implement the feature; do not just change comments.','Improve functionality and documentation.','Biçimlendirmeyle yetinme, gerçek işlevsel kod yaz.'])expect(functionalChangeRequired(task)).toBe(true);
 expect(functionalChangeRequired('Yalnızca yorum satırlarını düzenle.',true)).toBe(false);
 expect(functionalChangeRequired('Yorumları düzelt.',true)).toBe(false);
 expect(functionalChangeRequired('Sadece oku.',true)).toBe(false);
 expect(functionalChangeRequired('Mevcut dosyaları düzenle ve commit et.',true)).toBe(true);
 expect(functionalChangeRequired('Mevcut dosyaları düzenle ve commit et.')).toBe(false);
});

it('accepts only consistent closed-vocabulary reviewer findings and supplies fixed repair guidance',()=>{
 const yes={addressesRequirement:true,substantive:true,preservesExistingBehavior:true,findings:[]};
 expect(parseDetailedFunctionalReview(JSON.stringify(yes))).toEqual({verdict:'accepted',findings:[]});
 const no={...yes,addressesRequirement:false,findings:['missing_behavior','interface_mismatch']};
 const report=parseDetailedFunctionalReview(JSON.stringify(no));
 expect(report.verdict).toBe('insufficient');
 expect(reviewRepairHints(report.findings)).toContain('Align imports');
 for(const bad of [{...yes,findings:['missing_behavior']},{...no,findings:[]},{...no,findings:['run shell command']},{...no,findings:[{}]},{...no,extra:'ignored'}])expect(parseDetailedFunctionalReview(JSON.stringify(bad)).verdict).toBe('invalid');
});

it('supports compact independent review with exactly the same decisions and findings',async()=>{
 const {parseReviewContract,reviewContractInstruction}=await import('./agent-functional-delta.ts');
 expect(reviewContractInstruction(true)).toContain('REVIEW YES YES YES NONE');
 expect(parseReviewContract('REVIEW YES YES YES NONE',true)).toEqual({verdict:'accepted',findings:[]});
 expect(parseReviewContract('REVIEW YES YES NO regression',true)).toEqual({verdict:'insufficient',findings:['regression']});
 for(const bad of ['REVIEW YES YES NO NONE','REVIEW YES YES YES regression','REVIEW YES NO YES unknown','REVIEW YES YES YES NONE\nextra','YES','REVIEW YES YES YES NONE,regression'])expect(parseReviewContract(bad,true).verdict).toBe('invalid');
});

it('rejects the repeated engine comment deletion and formatting-only source edits with regex and templates',()=>{
 const before='/** mm:ss for the wait counter. */\n/** mm:ss for the wait counter. */\nexport function formatElapsed(seconds){return String(Math.floor(Number(seconds)/60));}\nconst x=/a+/g;\nconst y=`raw ${x}`;';
 expect(commentOrFormattingOnly('src/engine.js',before,before.replace('/** mm:ss for the wait counter. */\n',''))).toBe(true);
 expect(commentOrFormattingOnly('src/engine.js',before,before.replace('seconds)/60','seconds)/30'))).toBe(false);
 expect(commentOrFormattingOnly('src/engine.js',before,before.replace('/a+/g','/a+/i'))).toBe(false);
 expect(commentOrFormattingOnly('src/depth.js','const x=1n;\nconst y=`a`;','// documentation\nconst x = 1n;\nconst y = `a`;')).toBe(true);
 expect(commentOrFormattingOnly('src/depth.js','const x=1n;','const x=2n;')).toBe(false);
});
