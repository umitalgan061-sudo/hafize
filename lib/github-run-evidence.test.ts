import { describe, expect, it } from 'vitest';
import {scopedDevelopmentRead,preWriteArgumentRepairTarget,requestedFileList,missingRequestedFiles,shouldRecoverMissingFiles,nextRequestedFileRecovery,initialRequestedFileTarget,incompleteFileReleaseGate,explicitDevelopmentRepository,pullDeliveryInstruction,namedReadTarget, githubWorkRequested, githubReceipt, formatGitHubRunEvidence, explicitPatchRecoveryTarget, shouldRecoverReadOnlyWrite, requestedExistingFeatureBranch, violatesExistingFeatureBranch, continuationDevelopmentRequest, explicitPullRequested, shouldRecoverMissingPull, verifiedCreatedFeatureBranch, bareDevelopmentContinuation, resolveNamedBroadDevelopmentRequest, naturalBroadDevelopmentRepository } from './github-run-evidence.ts';
const repository='umitalgan061-sudo/retake', commit='a'.repeat(40), blob='b'.repeat(40);
describe('GitHub run evidence',()=>{
 it('rejects imagined operations in arbitrary prose and failed tool results',()=>{
  const receipts=githubReceipt('github_develop',{ok:false,error:'GITHUB_WRITE_FAILED',status:403,value:{repository,action:'pull',number:73}});
  const report=formatGitHubRunEvidence(receipts);
  expect(report).toContain('GITHUB_WRITE_FAILED');
  expect(report).not.toContain('PR #73');
  expect(report).toContain('doğrulanmış dosya değişikliği');
  expect(githubReceipt('shell_run',{ok:true,value:{repository,action:'pull',number:73}})).toEqual([]);
 });
 it('does not transform a read into a successful file update',()=>{
  const rows=githubReceipt('github_read_file',{ok:true,value:{repository,path:'app.js',sha:blob,content:'PR #73 merged',truncated:true}});
  expect(rows[0]?.kind).toBe('read');
  expect(formatGitHubRunEvidence(rows)).not.toContain('PR #73');
 });
 it('requires read-back evidence for a commit',()=>{
  const value={repository,action:'file',branch:'hafize/auto-test',path:'app.js',commitSha:commit,blobSha:blob};
  expect(githubReceipt('github_develop',{ok:true,value})[0]?.kind).toBe('error');
  const verified=githubReceipt('github_develop',{ok:true,value:{...value,verified:true}});
  expect(verified[0]?.kind).toBe('file');
  expect(formatGitHubRunEvidence(verified)).toContain('/commit/'+commit);
 });
 it('distinguishes a genuine draft PR and a queued deploy from merge and live release',()=>{
  const draft=githubReceipt('github_develop',{ok:true,value:{repository,action:'pull',number:73,draft:true}});
  const dispatch=githubReceipt('github_release',{ok:true,value:{repository,action:'publish',dispatchAccepted:true,requestedSha:commit,published:false}});
  expect(formatGitHubRunEvidence([...draft,...dispatch])).toContain('PR #73');
  expect(formatGitHubRunEvidence([...draft,...dispatch])).toContain('Canlı yayın doğrulanmadı');
  expect(githubReceipt('github_release',{ok:true,value:{repository,action:'merge',number:73,merged:false,mergeCommitSha:commit}})[0]?.kind).toBe('error');
 });
 it('only reports CI runs tied to the exact SHA',()=>{
  const rows=githubReceipt('github_inspect',{ok:true,value:{repository,sha:commit,runs:[{id:1,headSha:blob,status:'completed',conclusion:'success'},{id:2,headSha:commit,status:'in_progress',conclusion:null}]}});
  const report=formatGitHubRunEvidence(rows);
  expect(report).not.toContain('CI #1');
  expect(report).toContain('CI #2');
  expect(report).toContain('in_progress / pending');
 });
 it('recognizes GitHub development and continuation without hijacking ordinary questions',()=>{
  expect(githubWorkRequested('Retake uygulamasını geliştir')).toBe(true);
  expect(githubWorkRequested('Kaldığın yerden devam et',['GitHub üzerinde kodu güncelle'])).toBe(true);
  expect(githubWorkRequested('GitHub nedir?')).toBe(false);
  expect(githubWorkRequested('Bugün hava nasıl?')).toBe(false);
  // Explicit write-tool names and 'open' phrasings must count as GitHub work,
  // otherwise the owner's write tools get stripped from the turn.
  expect(githubWorkRequested('github_release aracını action=open ile çağır: repository=umitalgan061-sudo/hafize')).toBe(true);
  expect(githubWorkRequested('umitalgan061-sudo/hafize deposunda bu daldan main\'e PR\'ı aç')).toBe(true);
  expect(githubWorkRequested('hafize deposunda PR aç')).toBe(true);
  expect(githubWorkRequested('github_develop ile dosyayı yaz')).toBe(true);
  // Plain questions about GitHub stay non-work.
  expect(githubWorkRequested('GitHub açık mı bugün?')).toBe(false);
 });
});

it('recovers an explicit file edit once after read-only progress but never retries an attempted mutation',()=>{
 const request='GitHub hafize/auto-example dalında public/typed/example.ts dosyasını düzenle, commit et ve doğrula. Yeni dal veya PR oluşturma.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/typed/example.ts',sha:blob}});
 expect(shouldRecoverReadOnlyWrite(request,read,[{name:'github_read_file',ok:true}])).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request+' Commit etme.',read,[])).toBe(false);
 expect(shouldRecoverReadOnlyWrite('GitHub hafize/auto-example dalında dosyayı sadece oku.',read,[])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,[],[])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,read,[{name:'github_develop',ok:false}])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,read,[{name:'github_release',ok:true}])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request.replace('hafize/auto-example','main'),read,[])).toBe(false);
});

it('distinguishes a reconciled existing merge from a new merge performed this turn',()=>{
 const rows=githubReceipt('github_release',{ok:true,value:{repository,action:'merge',number:73,merged:true,existing:true,mergeCommitSha:commit}});
 expect(formatGitHubRunEvidence(rows)).toContain('daha önce birleştirilmiş; GitHub üzerinden doğrulandı');
});

it('keeps the explicitly requested Retake branch and recovers after read-only development progress',()=>{
 const branch='hafize/auto-7cd111b639fb452aae94371609d77339';
 const request='Kaldığın yerden devam et. Retake deposundaki '+branch+' geliştirme dalını kontrol et. Önceki üç commit’i koru. Yarım kalan geliştirmeleri tamamla. Gerçek algoritma iyileştirmeleri yap, regresyon testleri ekle ve PR oluştur.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'tools/ultra_mode.py',sha:blob}});
 expect(requestedExistingFeatureBranch(request)).toBe(branch);
 expect(violatesExistingFeatureBranch(branch,'github_develop',{operation:'branch',repository})).toBe(true);
 expect(violatesExistingFeatureBranch(branch,'github_develop',{operation:'file',repository,branch:'hafize/auto-other'})).toBe(true);
 expect(violatesExistingFeatureBranch(branch,'github_develop',{operation:'file',repository,branch})).toBe(false);
 expect(violatesExistingFeatureBranch(branch,'github_develop',{operation:'pull',repository,branch})).toBe(false);
 expect(violatesExistingFeatureBranch(branch,'github_release',{action:'open',repository,branch:'hafize/auto-other'})).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,read,[])).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,[...read,...githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}})],[{name:'github_develop',operation:'branch',ok:true}])).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,read,[{name:'github_develop',operation:'file',ok:false}])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request+' Sadece incele.',read,[])).toBe(false);
 expect(requestedExistingFeatureBranch('Retake '+branch+' dalında çalış, yeni dal oluştur.')).toBeNull();
 expect(requestedExistingFeatureBranch('Retake '+branch+' dalında çalış, hafize/auto-other dalını kullan.')).toBeNull();
});

it('recovers from a blocked wrong-branch call without retrying uncertain writes',()=>{const request='Retake hafize/auto-example dalında dosyayı düzenle ve commit et.';const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'app.js',sha:blob}});const blocked=githubReceipt('github_develop',{ok:false,error:'GITHUB_REQUESTED_BRANCH_MISMATCH',status:400});expect(shouldRecoverReadOnlyWrite(request,[...read,...blocked],[{name:'github_develop',operation:'branch',ok:false,error:'GITHUB_REQUESTED_BRANCH_MISMATCH'}])).toBe(true);expect(shouldRecoverReadOnlyWrite(request,read,[{name:'github_develop',operation:'file',ok:false,error:'GITHUB_HEAD_MOVED'}])).toBe(false);});

it('reports exact live Render evidence and safe fixed error guidance',()=>{const rows=githubReceipt('github_release',{ok:true,value:{action:'publish',repository,target:'render',requestedSha:commit,published:true,existing:true}});expect(rows[0]?.kind).toBe('read');expect(formatGitHubRunEvidence(rows)).toContain('Yeni yayın isteği gönderilmedi');expect(formatGitHubRunEvidence(githubReceipt('github_develop',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',reason:'GITHUB_ARGS_FILE'}))).toContain('Dosya parametreleri');expect(formatGitHubRunEvidence(githubReceipt('github_develop',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',reason:'SECRET_EXAMPLE'}))).not.toContain('SECRET_EXAMPLE');});

it('inherits only an explicit existing branch from the preceding substantive user task',()=>{const prior='Retake hafize/auto-example dalında dosyayı düzenle ve commit et.';expect(continuationDevelopmentRequest('Kaldığın yerden devam et.',[prior,'Devam et.'])).toBe(prior);expect(continuationDevelopmentRequest('Devam et',[prior,'Bugün hava nasıl?'])).toBe('Devam et');expect(continuationDevelopmentRequest('Yeni dal oluştur',[prior])).toBe('Yeni dal oluştur');});

it('detects a requested PR missing after a verified code change without replaying a pull attempt',()=>{const request='Retake hafize/auto-example dalında kodu geliştir ve PR oluştur.';const rows=githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch:'hafize/auto-example',path:'app.js',commitSha:commit,blobSha:blob,verified:true}});const calls=[{name:'github_develop',operation:'file',ok:true}];expect(explicitPullRequested(request)).toBe(true);expect(shouldRecoverMissingPull(request,rows,calls)).toBe(true);expect(shouldRecoverMissingPull(request+' PR oluşturma.',rows,calls)).toBe(false);expect(shouldRecoverMissingPull(request,rows,[...calls,{name:'github_develop',operation:'pull',ok:false}])).toBe(false);expect(shouldRecoverMissingPull(request,[...rows,...githubReceipt('github_develop',{ok:true,value:{action:'pull',repository,number:8,draft:true}})],calls)).toBe(false);expect(shouldRecoverMissingPull(request,[],calls)).toBe(false);});

it('keeps the current named project and branch for repeated Turkish improvement follow-ups without reaching across unrelated topics',()=>{const prior='Retake hafize/auto-example dalında kodu geliştir, test ekle ve PR oluştur.';const short='Gerekli geliştirmeleri kapsamlı şekilde yap lütfen';expect(bareDevelopmentContinuation(short)).toBe(true);expect(githubWorkRequested(short,[prior,short,short])).toBe(true);expect(continuationDevelopmentRequest(short,[prior,short,short])).toBe(prior);expect(githubWorkRequested(short,[prior,'Bugün hava nasıl?',short])).toBe(false);expect(continuationDevelopmentRequest(short,[prior,'Bugün hava nasıl?'])).toBe(short);expect(githubWorkRequested('Bu tarifi geliştirmeye devam et',[prior])).toBe(false);expect(githubWorkRequested(short,[])).toBe(false);});

it('distinguishes an existing verified PR from a newly opened PR',()=>{const rows=githubReceipt('github_develop',{ok:true,value:{repository,action:'pull',number:73,draft:true,existing:true}});expect(formatGitHubRunEvidence(rows)).toContain('yeni PR açılmadı');});

it('continues a newly created verified branch for the Hafize design request without needing the user to name a branch',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-cb902070982141b585079bbb7a45016a';
 const request='Hafize ana ekranındaki Sesli asistan küresini yeniden tasarla. GitHub main dalının güncel halinden ilerle. Gerçek kod değişikliklerini yap, test et, commit oluştur, PR aç, merge et ve Render üzerinden canlıya al.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/design-system.css',sha:blob}});
 const created=githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}});
 const rows=[...read,...created],calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'branch',ok:true}];
 expect(verifiedCreatedFeatureBranch(rows)).toEqual({repository,branch});
 expect(shouldRecoverReadOnlyWrite(request,rows,calls)).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,read,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request+' Sadece oku.',rows,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,rows,[...calls,{name:'github_develop',operation:'file',ok:false}])).toBe(false);
 expect(verifiedCreatedFeatureBranch([...rows,...githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch:'hafize/auto-other',fromSha:commit}})])).toBeNull();
 expect(verifiedCreatedFeatureBranch([...rows,...githubReceipt('github_read_file',{ok:true,value:{repository:'other/repo',path:'app.js',sha:blob}})])).toBeNull();
 const file=githubReceipt('github_develop',{ok:true,value:{repository,action:'file',branch,path:'public/design-system.css',commitSha:commit,blobSha:blob,verified:true}});
 const written=[...rows,...file],writes=[...calls,{name:'github_develop',operation:'file',ok:true}];
 expect(shouldRecoverReadOnlyWrite(request,written,writes)).toBe(false);
 expect(shouldRecoverMissingPull(request,written,writes)).toBe(true);
 expect(shouldRecoverMissingPull(request+' PR açma.',written,writes)).toBe(false);
 expect(shouldRecoverMissingPull(request,written,[...writes,{name:'github_develop',operation:'pull',ok:false}])).toBe(false);
 expect(shouldRecoverMissingPull(request,[...written,...githubReceipt('github_develop',{ok:true,value:{repository,action:'pull',number:9}})],writes)).toBe(false);
});

it('recognizes the exact branch-then-edit Turkish instruction from the home assistant regression',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-8deb40907a8342a489e925e700e4727d';
 const request='Hafize, incelemelerini tamamladın. Şimdi gerçek geliştirme aşamasına geç. GitHub main dalının güncel sürümünden bir geliştirme dalı oluştur. public/home-voice-luminous-core.js ve gerekli CSS dosyasını düzenle, kendi özgün premium Sesli asistan tasarımını oluştur ve commit et. Ana ekrandaki küreyi geliştir. Tam ekran sesli sohbet küresini koru. Test et, PR aç, merge et ve Render üzerinden canlıya al. Görevi doğrulanmış sonuçlarla tamamla.';
 const rows=[...githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/home-voice-luminous-core.js',sha:blob}}),...githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}})];
 const calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'branch',ok:true}];
 expect(shouldRecoverReadOnlyWrite(request,rows,calls)).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,rows,[...calls,{name:'github_develop',operation:'file',ok:false}])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request+' Sadece incele.',rows,calls)).toBe(false);
});

it('does not confuse a completed read-only recovery with a new read-only restriction',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-8deb40907a8342a489e925e700e4727d';
 const history='Hafize, salt okunur kurtarma turunu tamamladın. Şimdi ';
 const instruction='mevcut '+branch+' dalında public/home-voice-luminous-core.js dosyasını düzenle ve commit et. github_develop operation=file aracını kullan. Yeni dal oluşturma. Gerçek kod değişikliğini tamamla.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/home-voice-luminous-core.js',sha:blob}});
 const calls=[{name:'github_read_file',ok:true}];
 expect(shouldRecoverReadOnlyWrite(history+instruction,read,calls)).toBe(true);
 expect(shouldRecoverReadOnlyWrite(history+instruction+' Sadece oku.',read,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(history+instruction+' Salt okunur çalış.',read,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(history+instruction+' Commit etme.',read,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite('Hafize, salt okunur çalış. '+instruction,read,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(history+instruction,read,[...calls,{name:'github_develop',operation:'file',ok:false}])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(history+instruction,[],calls)).toBe(false);
 const file=githubReceipt('github_develop',{ok:true,value:{repository,action:'file',branch,path:'public/home-voice-luminous-core.js',commitSha:commit,blobSha:blob,verified:true}});
 expect(shouldRecoverMissingPull(history+instruction+' PR oluştur.',[...read,...file],[...calls,{name:'github_develop',operation:'file',ok:true}])).toBe(true);
 expect(shouldRecoverMissingPull(history+instruction+' PR oluştur. PR açma.',[...read,...file],[...calls,{name:'github_develop',operation:'file',ok:true}])).toBe(false);
});

it('recovers from duplicate read rejection after verified branch creation in the image animation task',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-bebc5db5712e40bb8842665af169ad62';
 const request='Hafize, kendi GitHub depondaki #1114 numaralı görevi baştan sona kendin gerçekleştir. Kendi kaynak kodunu incele, görsel oluşturma animasyonunu geliştir, gerekli dosyaları değiştir, testlerini yaz ve çalıştır, PR oluştur, başarılı CI kontrollerinden sonra birleştir ve canlıya yayınla.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/design-system.css',sha:blob}});
 const duplicate=githubReceipt('github_inspect',{ok:false,error:'REPEATED_TOOL_CALL'});
 const created=githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}});
 const rows=[...read,...duplicate,...created];
 const calls=[{name:'github_read_file',ok:true},{name:'github_inspect',ok:false,error:'REPEATED_TOOL_CALL'},{name:'github_develop',operation:'branch',ok:true}];
 expect(shouldRecoverReadOnlyWrite(request,rows,calls)).toBe(true);
 expect(formatGitHubRunEvidence(rows)).toContain('REPEATED_TOOL_CALL');
 expect(shouldRecoverReadOnlyWrite(request+' Sadece oku.',rows,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,[...rows,...githubReceipt('github_inspect',{ok:false,error:'GITHUB_READ_FORBIDDEN',status:403})],calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,[...rows,...githubReceipt('github_develop',{ok:false,error:'REPEATED_TOOL_CALL'})],[...calls,{name:'github_develop',operation:'file',ok:false,error:'REPEATED_TOOL_CALL'}])).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request, [...duplicate,...created],calls)).toBe(false);
 const file=githubReceipt('github_develop',{ok:true,value:{repository,action:'file',branch,path:'public/design-system.css',commitSha:commit,blobSha:blob,verified:true}});
 expect(shouldRecoverMissingPull(request,[...rows,...file],[...calls,{name:'github_develop',operation:'file',ok:true}])).toBe(true);
 expect(shouldRecoverMissingPull(request,[...rows,...file,...githubReceipt('github_release',{ok:false,error:'REPEATED_TOOL_CALL'})],[...calls,{name:'github_release',ok:false}])).toBe(false);
});

it('repairs the exact image animation continuation after malformed inspection and duplicate read, without relaxing mutation fences',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-bebc5db5712e40bb8842665af169ad62';
 const request='umitalgan061-sudo/hafize deposunda '+branch+' dalında geliştirmeye devam et. Mevcut dalı kullan. public/typed/image-generation-dither.ts dosyasını düzenle ve animasyonu gerçek görsel oluşturma sürecine entegre et. Görsel kaliteyi, performansı, mobil uyumluluğu ve hata yönetimini geliştir. Gerekli regresyon testlerini ekle. github_develop aracını kullanarak kod değişikliklerini gerçekleştir ve commit et. PR oluştur, CI testlerini doğrula, merge et ve Render üzerinden canlıya al.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/typed/image-generation-dither.ts',sha:blob}});
 const malformed=githubReceipt('github_inspect',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',status:400});
 const duplicate=githubReceipt('github_inspect',{ok:false,error:'REPEATED_TOOL_CALL'});
 const receipts=[...read,...malformed,...duplicate];
 const calls=[{name:'github_read_file',ok:true},{name:'github_inspect',ok:false,error:'INVALID_GITHUB_ARGUMENTS'},{name:'github_inspect',ok:false,error:'REPEATED_TOOL_CALL'}];
 expect(namedReadTarget(request,receipts)).toEqual({repository,branch});
 expect(shouldRecoverReadOnlyWrite(request,receipts,calls)).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request+' Sadece incele.',receipts,calls)).toBe(false);
 expect(shouldRecoverReadOnlyWrite(request,malformed,calls)).toBe(false);
 for(const status of [401,403,404,500]){
  expect(shouldRecoverReadOnlyWrite(request,[...read,...githubReceipt('github_inspect',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',status})],calls)).toBe(false);
 }
 expect(shouldRecoverReadOnlyWrite(request,[...receipts,...githubReceipt('github_develop',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',status:400})],[...calls,{name:'github_develop',operation:'file',ok:false}])).toBe(false);
 expect(namedReadTarget(request,[...read,...githubReceipt('github_read_file',{ok:true,value:{repository:'other/repo',path:'app.js',sha:blob}})])).toBeNull();
 const file=githubReceipt('github_develop',{ok:true,value:{repository,action:'file',branch,path:'public/typed/image-generation-dither.ts',commitSha:commit,blobSha:blob,verified:true}});
 expect(shouldRecoverMissingPull(request,[...receipts,...file],[...calls,{name:'github_develop',operation:'file',ok:true}])).toBe(true);
 expect(shouldRecoverMissingPull(request,[...receipts,...file],[...calls,{name:'github_develop',operation:'pull',ok:false}])).toBe(false);
});

it('selects ready PR guidance only for an advertised, explicitly authorized release scope',()=>{
 const repository='umitalgan061-sudo/hafize';
 const auth={repositories:[repository],actions:['open','merge','publish']};
 expect(pullDeliveryInstruction(auth,['github_develop','github_release'],repository)).toContain('github_release action=open');
 for(const [scope,tools,repo] of [[undefined,['github_release'],repository],[{...auth,actions:['open']},['github_release'],repository],[auth,['github_develop'],repository],[auth,['github_release'],'other/repo']] as const){
  expect(pullDeliveryInstruction(scope,tools,repo)).not.toContain('github_release action=open');
 }
});

it('recovers a locally rejected file argument only with pre-write proof, never generic mutation errors',()=>{
 const request='Retake hafize/auto-example dalında app.js dosyasını düzenle ve commit et.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'app.js',sha:blob}});
 const failure={ok:false,error:'INVALID_GITHUB_ARGUMENTS',status:400,reason:'GITHUB_ARGS_FILE_PRE_WRITE'};
 const call={name:'github_develop',operation:'file',...failure};
 const rejected=githubReceipt('github_develop',failure);
 expect(rejected[0]?.preWriteRejected).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,[...read,...rejected],[call])).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request+' Commit etme.',[...read,...rejected],[call])).toBe(false);
 for(const other of [{...failure,reason:'GITHUB_ARGS_FILE'},{...failure,status:502},{...failure,error:'GITHUB_WRITE_FAILED'}]){
  expect(shouldRecoverReadOnlyWrite(request,[...read,...githubReceipt('github_develop',other)],[{name:'github_develop',operation:'file',...other}])).toBe(false);
 }
 expect(shouldRecoverReadOnlyWrite(request,[...read,...rejected],[{...call,reason:undefined}])).toBe(false);
});

it('starts exact scoped editing after a verified read even if exploratory file reads hit 404',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-56bb84ffefb24aaf9a93594a70ed6036';
 const request='Hafize, mevcut '+branch+' dalında public/home-voice-luminous-core.js dosyasını kendi yaratıcılığınla geliştir ve commit et. Tam ekran sesli sohbet tasarımını koru.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'public/home-voice-luminous-core.js',sha:blob}});
 const notFound=githubReceipt('github_read_file',{ok:false,error:'GITHUB_READ_FAILED',status:404});
 const calls=[{name:'github_read_file',ok:true},{name:'github_read_file',ok:false,error:'GITHUB_READ_FAILED',status:404}];
 expect(shouldRecoverReadOnlyWrite(request,read,calls)).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,[...read,...notFound],calls)).toBe(false);
 expect(explicitPatchRecoveryTarget(request,[...read,...notFound],calls)).toEqual({repository,branch});
 const directory=githubReceipt('github_read_file',{ok:false,error:'GITHUB_PATH_NOT_FILE',status:400});
 expect(shouldRecoverReadOnlyWrite(request,[...read,...directory],calls)).toBe(false);
 expect(explicitPatchRecoveryTarget(request,[...read,...directory],calls)).toEqual({repository,branch});
 expect(explicitPatchRecoveryTarget(request,directory,calls)).toBeNull();
 expect(explicitPatchRecoveryTarget(request,[...read,...directory],[...calls,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_WRITE_FAILED',status:502}])).toBeNull();
 expect(explicitPatchRecoveryTarget(request,notFound,calls)).toBeNull();
 expect(explicitPatchRecoveryTarget(request+' Commit etme.',[...read,...notFound],calls)).toBeNull();
 for(const status of [401,403,429,500,502]){
  const failure=githubReceipt('github_read_file',{ok:false,error:'GITHUB_READ_FAILED',status});
  expect(explicitPatchRecoveryTarget(request,[...read,...failure],calls)).toBeNull();
 }
 expect(explicitPatchRecoveryTarget(request,[...read,...notFound],[...calls,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_WRITE_FAILED',status:502}])).toBeNull();
 expect(explicitPatchRecoveryTarget(request,[...read,...notFound],[...calls,{name:'github_release',ok:false}])).toBeNull();
 expect(explicitPatchRecoveryTarget(request,[...read,...githubReceipt('github_read_file',{ok:true,value:{repository:'other/repo',path:'app.js',sha:blob}})],calls)).toBeNull();
});

it('preserves the explicit existing branch across compound Turkish follow-ups',()=>{
 const prior='Hafize mevcut hafize/auto-example dalında public/app.js dosyasını geliştir ve commit et.';
 const follow="Artık Claude'dan daha iyi geliştirme yapmanı istiyorum. Devam et, gerekli geliştirmeleri kapsamlı şekilde yap lütfen";
 for(const value of [follow,follow.replace("'","’"),'Devam et, gerekli geliştirmeleri kapsamlı şekilde yap lütfen','Kaldığın yerden devam et. Tüm geliştirmeleri yap lütfen']){
  expect(bareDevelopmentContinuation(value)).toBe(true);
  expect(githubWorkRequested(value,[prior])).toBe(true);
  expect(continuationDevelopmentRequest(value,[prior])).toBe(prior);
  expect(githubWorkRequested(value,[])).toBe(false);
 }
 expect(continuationDevelopmentRequest(follow,[prior,...Array(24).fill(follow)])).toBe(prior);
 expect(continuationDevelopmentRequest(follow,[prior,'Bugün hava nasıl?',follow])).toBe(follow);
 expect(githubWorkRequested(follow,[prior,'Bugün hava nasıl?',follow])).toBe(false);
 for(const value of [follow+' Yeni dal oluştur.',follow+' Sadece oku.',follow+' Render üzerinden yayınla.','Claude’dan daha iyi bir tarif yap. Devam et','Yeni proje oluştur, devam et','Artık Claude’dan daha iyi geliştirme yapmanı istiyorum.']){
  expect(bareDevelopmentContinuation(value)).toBe(false);
  expect(continuationDevelopmentRequest(value,[prior])).toBe(value);
 }
});

describe('Kale Muhafızı existing branch delivery regression',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-403fd121791f46ee85ed2af8b24a010d';
 const request='GitHub deposu: '+repository+'\nMevcut '+branch+' dalında kale-muhafizi-ar projesini geliştir, kaynak dosyalarını düzenle, eksik dosyaları oluştur ve commit et.\nÖncelikle runtime_status aracını kullan.\nSalt okunur inceleme ile görevi sonlandırma. Kullanılabilir uzman ajanlarını çalıştır.\nGerçek kod değişiklikleri gerçekleştir, commit oluştur. Testler başarılı olduğunda PR oluştur.';
 const reads=['src/main.js','package.json','src/ar/ARManager.js','src/ar/HandTracker.js','src/ar/SurfaceTracker.js'].flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path:'kale-muhafizi-ar/'+path,sha:blob}}));
 const calls=reads.map(()=>({name:'github_read_file',ok:true}));
 const written=githubReceipt('github_develop',{ok:true,value:{repository,branch,action:'file',path:'kale-muhafizi-ar/src/engine/GameEngine.js',commitSha:commit,blobSha:blob,verified:true}});
 it('recovers from the reported five reads and recognizes the affirmative PR request',()=>{
   expect(requestedExistingFeatureBranch(request)).toBe(branch);
   expect(namedReadTarget(request,reads)).toEqual({repository,branch});
   expect(shouldRecoverReadOnlyWrite(request,reads,calls)).toBe(true);
   expect(explicitPullRequested(request)).toBe(true);
   expect(shouldRecoverMissingPull(request,[...reads,...written],[...calls,{name:'github_develop',operation:'file',ok:true}])).toBe(true);
 });
 it.each(['Salt okunur çalış.','Sadece oku.','Commit etme.','Kod yazma.','Yalnızca incele.','Dosyaları değiştirme.'])('retains real write prohibitions: %s',restriction=>{
   expect(shouldRecoverReadOnlyWrite(request+'\n'+restriction,reads,calls)).toBe(false);
 });
 it('retains actual read-only restrictions for PR and does not treat quoted examples as commands',()=>{
   expect(explicitPullRequested(request+' Salt okunur çalış.')).toBe(false);
   expect(explicitPullRequested(request+' PR oluşturma.')).toBe(false);
   const quoted=request.replace('Salt okunur inceleme ile görevi sonlandırma.','Örnek: "Salt okunur inceleme ile görevi sonlandırma."');
   expect(shouldRecoverReadOnlyWrite(quoted,reads,calls)).toBe(false);
 });
 it('does not infer write intent from a negative stop sentence or repeat ambiguous writes',()=>{
   expect(shouldRecoverReadOnlyWrite('GitHub '+branch+' dalında salt okunur inceleme ile görevi sonlandırma.',reads,calls)).toBe(false);
   expect(shouldRecoverReadOnlyWrite(request,[],calls)).toBe(false);
   expect(shouldRecoverReadOnlyWrite(request,reads,[...calls,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_WRITE_FAILED'}])).toBe(false);
   expect(shouldRecoverReadOnlyWrite(request,[...reads,...githubReceipt('github_read_file',{ok:false,error:'GITHUB_READ_FAILED',status:403})],calls)).toBe(false);
 });
});

describe('explicit multi-file delivery evidence',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-403fd121791f46ee85ed2af8b24a010d';
 const paths=['kale-muhafizi-ar/src/engine/GameEngine.js','kale-muhafizi-ar/src/game/EnemyManager.js','kale-muhafizi-ar/src/game/Castle.js'];
 const request='GitHub deposu: '+repository+'\nMevcut '+branch+' dalında projeyi geliştir, dosyaları oluştur ve commit et.\nAşağıdaki dosyaları gerçek, işlevsel kodlarla oluştur:\n'+paths.map((p,i)=>(i+1)+'. '+p).join('\n')+'\n\nTest et, PR oluştur.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'kale-muhafizi-ar/src/main.js',sha:blob}});
 const write=(path:string,target=branch,repo=repository)=>githubReceipt('github_develop',{ok:true,value:{repository:repo,branch:target,action:'file',path,commitSha:commit,blobSha:blob,verified:true}});
 const calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'file',ok:true}];
 it('tracks only verified file writes in the exact requested branch and repository',()=>{
  expect(requestedFileList(request)).toEqual(paths);
  expect(requestedFileList(request.replace('Aşağıdaki dosyaları','Ardından github_develop aracının operation=file işlemini kullanarak aşağıdaki dosyaları'))).toEqual(paths);
  expect(requestedFileList(request.replace('Aşağıdaki dosyaları','```text\nAşağıdaki dosyaları')+'\n```')).toEqual([]);
  expect(missingRequestedFiles(request,read)).toEqual(paths);
  const partial=[...read,...write(paths[0]!)];
  expect(missingRequestedFiles(request,partial)).toEqual(paths.slice(1));
  expect(missingRequestedFiles(request,[...partial,...write(paths[1]!,'hafize/auto-other')])).toEqual(paths.slice(1));
  expect(shouldRecoverMissingFiles(request,partial,calls)).toBe(true);
  expect(shouldRecoverMissingPull(request,partial,calls)).toBe(false);
  const complete=[...read,...paths.flatMap(p=>write(p))];
  expect(missingRequestedFiles(request,complete)).toEqual([]);
  expect(shouldRecoverMissingFiles(request,complete,calls)).toBe(false);
  expect(shouldRecoverMissingPull(request,complete,calls)).toBe(true);
 });
 it('does not repair after a real write failure, release or explicit restriction',()=>{
  const partial=[...read,...write(paths[0]!)];
  expect(shouldRecoverMissingFiles(request,partial,[...calls,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_WRITE_FAILED'}])).toBe(false);
  expect(shouldRecoverMissingFiles(request,partial,[...calls,{name:'github_release',ok:true}])).toBe(false);
  expect(requestedFileList(request+'\nCommit etme.')).toEqual([]);
  expect(requestedFileList(request.replace('Aşağıdaki dosyaları gerçek, işlevsel kodlarla oluştur:','Örnek kaynak dosyaları:'))).toEqual([]);
  expect(requestedFileList(request.replace(paths[1]!,'../secret.js'))).toEqual([]);
 });
 it('recognizes a deferred sibling as not yet sent, not an ambiguous write',()=>{
  const partial=[...read,...write(paths[0]!),...githubReceipt('github_develop',{ok:false,error:'GITHUB_MUTATION_DEFERRED'})];
  expect(shouldRecoverMissingFiles(request,partial,[...calls,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_MUTATION_DEFERRED'}])).toBe(true);
  expect(formatGitHubRunEvidence(partial)).toContain('İşlem henüz gönderilmedi');
 });
});

it('repairs the actual local pre-write rejection independently from ordinary read-only repair',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-403fd121791f46ee85ed2af8b24a010d';
 const request='GitHub '+repository+' mevcut '+branch+' dalında dosyaları düzenle, eksik dosyaları oluştur ve commit et.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'kale-muhafizi-ar/src/main.js',sha:blob}});
 const rejected=githubReceipt('github_develop',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',status:400,reason:'GITHUB_ARGS_FILE_PRE_WRITE',detailCode:'AMBIGUOUS_WRITE_MODE'});
 const failed={name:'github_develop',operation:'file',ok:false,error:'INVALID_GITHUB_ARGUMENTS',status:400,reason:'GITHUB_ARGS_FILE_PRE_WRITE'};
 const calls=[{name:'github_read_file',ok:true},failed];
 expect(preWriteArgumentRepairTarget(request,[...read,...rejected],calls)).toEqual({repository,branch});
 expect(preWriteArgumentRepairTarget(request,[...read,...rejected],[...calls,{...failed,reason:'GITHUB_ARGS_FILE'}])).toBeNull();
 expect(preWriteArgumentRepairTarget(request,read,calls)).toBeNull();
 expect(preWriteArgumentRepairTarget(request+' Sadece oku.',[...read,...rejected],calls)).toBeNull();
 expect(preWriteArgumentRepairTarget(request,[...read,...rejected],[...calls,{name:'github_release',ok:false}])).toBeNull();
 expect(formatGitHubRunEvidence(rejected)).toContain('content ile find/replace');
 expect(formatGitHubRunEvidence(githubReceipt('github_develop',{ok:false,error:'INVALID_GITHUB_ARGUMENTS',status:400,reason:'GITHUB_ARGS_FILE_PRE_WRITE',detailCode:'PRIVATE_DATA'}))).not.toContain('PRIVATE_DATA');
});

it('repairs proven pre-commit syntax rejection but not parser infrastructure failure',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-403fd121791f46ee85ed2af8b24a010d';
 const request='GitHub '+repository+' mevcut '+branch+' dalında dosyaları düzenle ve commit et.';
 const read=githubReceipt('github_read_file',{ok:true,value:{repository,path:'kale-muhafizi-ar/src/ar/ARManager.js',sha:blob}});
 const error={ok:false,error:'GITHUB_SOURCE_SYNTAX_INVALID',status:400};
 const rejected=githubReceipt('github_develop',error);
 const calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'file',...error}];
 expect(rejected[0]?.preWriteRejected).toBe(true);
 expect(preWriteArgumentRepairTarget(request,[...read,...rejected],calls)).toEqual({repository,branch});
 expect(formatGitHubRunEvidence(rejected)).toContain('commit gönderilmedi');
 const unavailable={ok:false,error:'GITHUB_SOURCE_SYNTAX_UNAVAILABLE',status:503};
 expect(preWriteArgumentRepairTarget(request,[...read,...githubReceipt('github_develop',unavailable)],[calls[0]!,{name:'github_develop',operation:'file',...unavailable}])).toBeNull();
});

it('continues multi-file delivery after a proven local rejection even with an earlier successful commit',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-example';
 const paths=['src/main.js','src/ar/ARManager.js','src/ar/HandTracker.js'];
 const request='GitHub '+repository+' mevcut '+branch+' dalında dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n'+paths.map((p,i)=>(i+1)+'. '+p).join('\n');
 const reads=githubReceipt('github_read_file',{ok:true,value:{repository,path:paths[0],sha:blob}});
 const written=githubReceipt('github_develop',{ok:true,value:{repository,branch,action:'file',path:paths[0],commitSha:commit,blobSha:blob,verified:true}});
 const calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'file',ok:true}];
 for(const failure of [{error:'GITHUB_PATCH_ANCHOR_NOT_UNIQUE',status:409},{error:'GITHUB_SOURCE_SYNTAX_INVALID',status:400},{error:'GITHUB_FILE_UNCHANGED',status:400},{error:'INVALID_GITHUB_ARGUMENTS',status:400,reason:'GITHUB_ARGS_FILE_PRE_WRITE'}]){
  const result={ok:false,...failure};
  const receipts=[...reads,...written,...githubReceipt('github_develop',result)];
  const history=[...calls,{name:'github_develop',operation:'file',...result}];
  expect(shouldRecoverMissingFiles(request,receipts,history)).toBe(true);
  expect(preWriteArgumentRepairTarget(request,receipts,history)).toEqual({repository,branch});
  expect(preWriteArgumentRepairTarget(request+'\nSadece oku.',receipts,history)).toBeNull();
  expect(preWriteArgumentRepairTarget(request,receipts,[...history,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_WRITE_FAILED',status:422}])).toBeNull();
 }
 for(const failure of [{error:'GITHUB_WRITE_FAILED',status:422},{error:'GITHUB_HEAD_MOVED',status:409},{error:'GITHUB_SOURCE_SYNTAX_UNAVAILABLE',status:503},{error:'GITHUB_COMMIT_VERIFICATION_FAILED',status:502}]){
  const result={ok:false,...failure};
  expect(shouldRecoverMissingFiles(request,[...reads,...written,...githubReceipt('github_develop',result)],[...calls,{name:'github_develop',operation:'file',...result}])).toBe(false);
 }
});

it('continues the six missing game files after diagnosed SHA rejection and a verified corrected commit',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-403fd121791f46ee85ed2af8b24a010d';
 const paths=['ar/ARManager.js','ar/SurfaceTracker.js','physics/PhysicsWorld.js','input/InputManager.js','main.js','engine/GameEngine.js','ar/HandTracker.js'].map(p=>'kale-muhafizi-ar/src/'+p);
 const request='GitHub deposu: '+repository+'\nMevcut '+branch+' dalında projeyi geliştir, dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n'+paths.map((p,i)=>(i+1)+'. '+p).join('\n')+'\nMevcut PR #1151 üzerinden ilerle. Yeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
 const reads=paths.flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path,sha:blob}}));
 const refused={ok:false,error:'GITHUB_FILE_SHA_REQUIRED',status:409};
 const rejected=githubReceipt('github_develop',refused);
 const calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'file',...refused}];
 expect(rejected[0]?.writeRejected).toBe(true);
 expect(rejected[0]?.preWriteRejected).toBeUndefined();
 expect(preWriteArgumentRepairTarget(request,[...reads,...rejected],calls)).toEqual({repository,branch});
 const written=githubReceipt('github_develop',{ok:true,value:{repository,branch,action:'file',path:paths[0],commitSha:commit,blobSha:blob,verified:true}});
 const evidence=[...reads,...rejected,...written];
 const history=[...calls,{name:'github_develop',operation:'file',ok:true}];
 expect(missingRequestedFiles(request,evidence)).toEqual(paths.slice(1));
 expect(shouldRecoverMissingFiles(request,evidence,history)).toBe(true);
 expect(shouldRecoverMissingFiles(request+' Sadece oku.',evidence,history)).toBe(false);
 expect(explicitPullRequested(request)).toBe(false);
 expect(shouldRecoverMissingPull(request,evidence,history)).toBe(false);
 for(const failure of [{error:'GITHUB_WRITE_FAILED',status:422},{error:'GITHUB_HEAD_MOVED',status:409},{error:'GITHUB_COMMIT_VERIFICATION_FAILED',status:502},{error:'GITHUB_FILE_SHA_REQUIRED',status:403}]){
  const result={ok:false,...failure};
  expect(shouldRecoverMissingFiles(request,[...evidence,...githubReceipt('github_develop',result)],[...history,{name:'github_develop',operation:'file',...result}])).toBe(false);
 }
});

it('selects only unattempted owner-listed files in the proven repository and branch',()=>{
 const branch='hafize/auto-game',repository='owner/game';
 const paths=['game/src/a.js','game/src/b.js','game/src/c.js'];
 const request='GitHub '+repository+' mevcut '+branch+' dalında dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n'+paths.map((p,i)=>(i+1)+'. '+p).join('\n');
 const reads=githubReceipt('github_read_file',{ok:true,value:{repository,path:paths[0],sha:blob}});
 const calls=[{name:'github_read_file',ok:true}];
 expect(nextRequestedFileRecovery(request,reads,calls,new Set())).toEqual({repository,branch,path:paths[0]});
 const written=githubReceipt('github_develop',{ok:true,value:{repository,branch,path:paths[0],action:'file',verified:true,commitSha:commit,blobSha:blob}});
 const history=[...calls,{name:'github_develop',operation:'file',ok:true}];
 expect(nextRequestedFileRecovery(request,[...reads,...written],history,new Set([paths[1]!]))).toEqual({repository,branch,path:paths[2]});
 expect(nextRequestedFileRecovery(request,[...reads,...written],history,new Set(paths))).toBeNull();
 expect(nextRequestedFileRecovery(request+' Commit etme.',reads,calls,new Set())).toBeNull();
 expect(nextRequestedFileRecovery(request,reads,[...calls,{name:'github_develop',operation:'file',ok:false,error:'GITHUB_WRITE_FAILED',status:502}],new Set())).toBeNull();
 expect(nextRequestedFileRecovery(request,[...reads,...githubReceipt('github_read_file',{ok:true,value:{repository:'other/game',path:paths[1],sha:blob}})],calls,new Set())).toBeNull();
});

it('starts owner-declared multi-file edits directly, but never treats mismatched reads as branch evidence',()=>{
 const repository='owner/game',branch='hafize/auto-game',paths=['game/a.js','game/b.js'];
 const request='GitHub deposu: '+repository+'\nMevcut '+branch+' dalında dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n1. '+paths[0]+'\n2. '+paths[1];
 expect(explicitDevelopmentRepository(request)).toBe(repository);
 expect(initialRequestedFileTarget(request,new Set())).toEqual({repository,branch,path:paths[0]});
 expect(initialRequestedFileTarget(request,new Set([paths[0]!]))).toEqual({repository,branch,path:paths[1]});
 expect(initialRequestedFileTarget(request+'\nCommit etme.',new Set())).toBeNull();
 expect(initialRequestedFileTarget(request.replace('düzenle:','oluştur:'),new Set())).toBeNull();
 const read=(repo:string,ref:string)=>githubReceipt('github_read_file',{ok:true,value:{repository:repo,ref,path:paths[0],sha:blob}});
 expect(namedReadTarget(request,read(repository,'main'))).toBeNull();
 expect(namedReadTarget(request,read('other/game',branch))).toBeNull();
 expect(namedReadTarget(request,read(repository,branch))).toEqual({repository,branch});
});
it('defers premature PR and release calls and allows verified file delivery to resume',()=>{
 const repository='owner/game',branch='hafize/auto-game',paths=['game/a.js','game/b.js'];
 const request='GitHub deposu: '+repository+'\nMevcut '+branch+' dalında dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n1. '+paths[0]+'\n2. '+paths[1]+'\nPR oluştur.';
 const reads=githubReceipt('github_read_file',{ok:true,value:{repository,ref:branch,path:paths[0],sha:blob}});
 const pull={operation:'pull',repository,branch};
 expect(incompleteFileReleaseGate(request,reads,'github_develop',pull)).toBe(true);
 expect(incompleteFileReleaseGate(request,reads,'github_release',{action:'merge',repository,number:1})).toBe(true);
 expect(incompleteFileReleaseGate(request,reads,'github_develop',{...pull,operation:'file'})).toBe(false);
 const refused={ok:false,error:'GITHUB_FILES_INCOMPLETE'};
 const evidence=[...reads,...githubReceipt('github_develop',refused)];
 const calls=[{name:'github_read_file',ok:true},{name:'github_develop',operation:'pull',...refused}];
 expect(nextRequestedFileRecovery(request,evidence,calls,new Set())).toEqual({repository,branch,path:paths[0]});
 const written=paths.flatMap(path=>githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path,commitSha:commit,blobSha:blob,verified:true}}));
 expect(incompleteFileReleaseGate(request,[...evidence,...written],'github_develop',pull)).toBe(false);
 expect(shouldRecoverMissingPull(request,[...evidence,...written],[...calls,{name:'github_develop',operation:'file',ok:true}])).toBe(true);
});

it('uses the same explicit plan parser for Markdown, root files and edit-versus-create intent',()=>{
 const request='GitHub deposu: owner/game\nMevcut hafize/auto-game dalında dosyaları düzenle ve commit et.\n**Aşağıdaki dosyaları düzenle:**\n- `package.json`\n- **src/main.mts**';
 expect(requestedFileList(request)).toEqual(['package.json','src/main.mts']);
 expect(initialRequestedFileTarget(request,new Set())).toEqual({repository:'owner/game',branch:'hafize/auto-game',path:'package.json'});
 expect(explicitDevelopmentRepository('~~~text\nGitHub deposu: other/repo\n~~~\n'+request)).toBe('owner/game');
 expect(initialRequestedFileTarget(request.replace('GitHub deposu: owner/game','```text\nGitHub deposu: owner/game\n```'),new Set())).toBeNull();
 expect(requestedFileList(request+'\n- ../outside.js')).toEqual([]);
 expect(initialRequestedFileTarget(request.replace('düzenle:**','oluştur:**')+'\n\n```text\nAşağıdaki dosyaları düzenle:\n```',new Set())).toBeNull();
});

it('recognizes only the explicitly scoped existing game import branch and fills missing read refs without granting authority',()=>{
 const game='umitalgan061-sudo/kale-muhafizi-ar',branch='import/pr-1151';
 const request='GitHub deposu: '+game+'\nPR #1 mevcut '+branch+' dalında çalış, geliştir ve commit et.';
 expect(requestedExistingFeatureBranch(request)).toBe(branch);
 expect(requestedExistingFeatureBranch(request.replace(game,repository))).toBeNull();
 expect(requestedExistingFeatureBranch('import/pr-1151 dalında çalış')).toBeNull();
 expect(violatesExistingFeatureBranch(branch,'github_develop',{operation:'file',branch:'main'})).toBe(true);
 expect(violatesExistingFeatureBranch(branch,'github_develop',{operation:'file',branch})).toBe(false);
 expect(scopedDevelopmentRead({repository:game,path:'src/main.js'},game,branch,'file')).toEqual({repository:game,path:'src/main.js',ref:branch});
 const conflicting={repository:game,path:'src/main.js',ref:'main'};
 expect(scopedDevelopmentRead(conflicting,game,branch,'file')).toBe(conflicting);
 const other={repository,path:'app.js'};
 expect(scopedDevelopmentRead(other,game,branch,'file')).toBe(other);
 const pr={repository:game,action:'project',number:1};
 expect(scopedDevelopmentRead(pr,game,branch,'inspect')).toBe(pr);
 expect(scopedDevelopmentRead({repository:game,action:'project',path:'.'},game,branch,'inspect')).toEqual({repository:game,action:'project',path:'.',ref:branch});
});

it('uses a standalone repository URL without treating arbitrary links as a repository',()=>{
 expect(explicitDevelopmentRepository('https://github.com/owner/repo\nKodu geliştir.')).toBe('owner/repo');
 expect(explicitDevelopmentRepository('https://github.com/owner/repo/pull/1')).toBeNull();
 expect(explicitDevelopmentRepository('https://github.com/owner/repo\nGitHub deposu: other/repo')).toBeNull();
 expect(explicitDevelopmentRepository('> https://github.com/owner/repo')).toBeNull();
 expect(bareDevelopmentContinuation('Bütün işlemleri yap')).toBe(true);
});
it('builds a bounded delivery plan only from current authorized request and verified branch/read receipts',async()=>{
 const {broadBranchTarget,verifiedBroadDevelopmentPlan,missingBroadFiles,broadPlanMutationGate,broadPullRequested}=await import('./github-run-evidence.ts');
 const request='https://github.com/owner/repo\nGörünür alıştırma modunu kapsamlı şekilde geliştir. Geliştirme dalı oluştur, kodları güncelle, test et, commit at ve PR oluştur.';
 const repository='owner/repo',branch='hafize/auto-example';
 const reads=['core.py','app.py','tests/test_core.py','README.md','.github/secret.js','dist/output.js'].flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path,ref:'main',sha:blob}}));
 const calls=reads.map(()=>({name:'github_read_file',ok:true}));
 expect(broadBranchTarget(request,reads,calls)).toBe(repository);
 expect(broadBranchTarget(request+'\nCommit etme.',reads,calls)).toBeNull();
 expect(broadBranchTarget(request,[],[])).toBeNull();
 expect(broadBranchTarget(request,reads.slice(0,1),calls.slice(0,1))).toBeNull();
 expect(broadBranchTarget(request+'\nYeni dal veya PR oluşturma.',reads,calls)).toBeNull();
 expect(broadBranchTarget(request+'\ncore.py dosyasını düzenle.',reads,calls)).toBeNull();
 expect(broadBranchTarget(request,reads,[...calls,{name:'github_develop',operation:'branch',ok:false}])).toBeNull();
 const branchRows=githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}});
 const receipts=[...reads,...branchRows],after=[...calls,{name:'github_develop',operation:'branch',ok:true}];
 const plan=verifiedBroadDevelopmentPlan(request,receipts,after);
 expect(plan).toEqual({repository,branch,paths:['core.py','app.py','tests/test_core.py']});
 expect(verifiedBroadDevelopmentPlan(request+'\nSadece oku.',receipts,after)).toBeNull();
 expect(verifiedBroadDevelopmentPlan(request,[...receipts,...githubReceipt('github_read_file',{ok:true,value:{repository:'other/repo',path:'app.py',sha:blob}})],after)).toBeNull();
 expect(broadPlanMutationGate(plan,receipts,'github_develop',{operation:'pull',repository,branch})).toBe('GITHUB_FILES_INCOMPLETE');
 expect(broadPlanMutationGate(plan,receipts,'github_develop',{operation:'file',repository,branch,path:'unread.py'})).toBe('GITHUB_BROAD_PLAN_SCOPE');
 const written=githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path:'core.py',commitSha:commit,blobSha:blob,verified:true}});
 expect(missingBroadFiles(plan,[...receipts,...written])).toEqual(['app.py','tests/test_core.py']);
 expect(broadPullRequested(request)).toBe(true);
});

it('routes the exact natural Turkish game repair request to the scoped editor rather than repeated inspection',()=>{
 const game='umitalgan061-sudo/kale-muhafizi-ar',branch='import/pr-1151';
 const request='GitHub deposu: '+game+'\n\nMevcut '+branch+' dalında çalış.\n\nDüzenlenecek dosyalar:\n1. src/ar/HandTracker.js\n2. src/main.js\n\nCI #46665019553 mobil tarayıcı testi, browser-smoke.mjs satır 27’de el takibi zaman aşımına uğruyor. Hatanın gerçek nedenini gider. Yerel MediaPipe modelinin başlatılmasını ve kamera yaşam döngüsünü düzelt. Testi devre dışı bırakma. Gerçek commit oluştur ve yeni CI sonucunu doğrula.';
 expect(requestedFileList(request)).toEqual(['src/ar/HandTracker.js','src/main.js']);
 expect(initialRequestedFileTarget(request,new Set())).toEqual({repository:game,branch,path:'src/ar/HandTracker.js'});
 expect(initialRequestedFileTarget(request,new Set(['src/ar/HandTracker.js']))).toEqual({repository:game,branch,path:'src/main.js'});
 expect(initialRequestedFileTarget(request.replace('Düzenlenecek dosyalar:','Örnek dosyalar:'),new Set())).toBeNull();
 expect(initialRequestedFileTarget(request+'\nCommit etme.',new Set())).toBeNull();
 expect(initialRequestedFileTarget(request.replace(game,'owner/other'),new Set())).toBeNull();
 const read=githubReceipt('github_read_file',{ok:true,value:{repository:game,path:'src/ar/HandTracker.js',ref:branch,sha:blob}});
 const badRef=githubReceipt('github_inspect',{ok:false,error:'INVALID_GITHUB_REF',status:400});
 expect(shouldRecoverReadOnlyWrite(request,[...read,...badRef],[{name:'github_inspect',ok:false,error:'INVALID_GITHUB_REF',status:400}])).toBe(true);
 expect(shouldRecoverReadOnlyWrite(request,[...read,...githubReceipt('github_read_file',{ok:false,error:'GITHUB_READ_FAILED',status:403})],[])).toBe(false);
});

it('starts scoped broad development from the actual Turkish game request without requiring commit or branch keywords',async()=>{
 const {broadBranchTarget,verifiedBroadDevelopmentPlan,broadPullRequested}=await import('./github-run-evidence.ts');
 const repository='umitalgan061-sudo/kale-muhafizi-ar',branch='hafize/auto-example';
 const request='Bu oyunu çok kapsamlı geliştir, aklına ne geliyorsa çok daha kapsamlı ve yazılımsal olarak son teknolojiyle en iyi hale getir;\n\nhttps://kale-muhafizi-ar.onrender.com/\n\nhttps://github.com/'+repository;
 const reads=['src/main.js','src/ar/HandTracker.js'].flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path,ref:'main',sha:blob}}));
 const calls=reads.map(()=>({name:'github_read_file',ok:true}));
 expect(broadBranchTarget(request,reads,calls)).toBe(repository);
 const receipts=[...reads,...githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}})];
 const after=[...calls,{name:'github_develop',operation:'branch',ok:true}];
 expect(verifiedBroadDevelopmentPlan(request,receipts,after)).toEqual({repository,branch,paths:['src/main.js','src/ar/HandTracker.js']});
 expect(broadPullRequested(request)).toBe(false);
 for(const restriction of ['Sadece oku.','Commit etme.','Yeni dal oluşturma.','Değişiklik yapma.']){
  expect(broadBranchTarget(request+'\n'+restriction,reads,calls)).toBeNull();
 }
 expect(broadBranchTarget('Bu oyunu nasıl kapsamlı geliştir?\nhttps://github.com/'+repository,reads,calls)).toBeNull();
 expect(broadBranchTarget(request,reads,[...calls,{name:'github_develop',operation:'branch',ok:false}])).toBeNull();
 expect(broadBranchTarget(request.replace('github.com/'+repository,'github.com/other/repo'),reads,calls)).toBeNull();
});

it('recovers the reported Kale Muhafizi inspection with two real source reads and an optional 404',async()=>{
 const {broadBranchTarget,verifiedBroadDevelopmentPlan,optionalBroadReadFailure}=await import('./github-run-evidence.ts');
 const repository='umitalgan061-sudo/kale-muhafizi-ar',branch='hafize/auto-example';
 const request='Bu oyunu çok kapsamlı geliştir, aklına ne geliyorsa çok daha kapsamlı ve yazılımsal olarak son teknolojiyle en iyi hale getir;\n\nhttps://kale-muhafizi-ar.onrender.com/\n\nhttps://github.com/'+repository;
 const reads=['package.json','index.html','src/main.js'].flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path,ref:'main',sha:blob}}));
 const missing=githubReceipt('github_read_file',{ok:false,error:'GITHUB_READ_FAILED',status:404});
 const directory=githubReceipt('github_read_file',{ok:false,error:'GITHUB_PATH_NOT_FILE',status:400});
 const calls=[...reads.map(()=>({name:'github_read_file',ok:true})),{name:'github_read_file',ok:false,error:'GITHUB_READ_FAILED',status:404}];
 const evidence=[...reads,...missing];
 expect(missing.every(optionalBroadReadFailure)).toBe(true);
 expect(directory.every(optionalBroadReadFailure)).toBe(true);
 expect(broadBranchTarget(request,evidence,calls)).toBe(repository);
 expect(broadBranchTarget(request,[...evidence,...directory],calls)).toBe(repository);
 expect(broadBranchTarget(request,[reads[0]!,reads[1]!,...missing],calls)).toBe(repository);
 expect(broadBranchTarget(request,[reads[0]!,...missing],calls)).toBeNull();
 const created=githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}});
 const after=[...calls,{name:'github_develop',operation:'branch',ok:true}];
 expect(verifiedBroadDevelopmentPlan(request,[...evidence,...created],after)).toEqual({repository,branch,paths:['package.json','index.html','src/main.js']});
 for(const [tool,error,status] of [['github_read_file','GITHUB_READ_FAILED',403],['github_read_file','GITHUB_READ_FAILED',401],['github_read_file','GITHUB_READ_FAILED',502],['github_inspect','GITHUB_READ_FAILED',404],['github_develop','GITHUB_WRITE_FAILED',404]] as const){
  const bad=githubReceipt(tool,{ok:false,error,status});
  expect(bad.some(optionalBroadReadFailure)).toBe(false);
  expect(broadBranchTarget(request,[...evidence,...bad],calls)).toBeNull();
  expect(verifiedBroadDevelopmentPlan(request,[...evidence,...created,...bad],after)).toBeNull();
 }
 expect(broadBranchTarget(request,[...evidence,...githubReceipt('github_read_file',{ok:true,value:{repository:'other/repo',path:'other.js',ref:'main',sha:blob}})],calls)).toBeNull();
 expect(broadBranchTarget(request+'\nSadece oku.',evidence,calls)).toBeNull();
 expect(broadBranchTarget(request,evidence,[...calls,{name:'github_develop',operation:'file',ok:false}])).toBeNull();
});

it('keeps broad Kale development within writable source scope despite skipped read batches',async()=>{
 const {broadBranchTarget,verifiedBroadDevelopmentPlan,optionalBroadReadFailure}=await import('./github-run-evidence.ts');
 const repository='umitalgan061-sudo/kale-muhafizi-ar',branch='hafize/auto-example';
 const request='Bu oyunu çok kapsamlı geliştir.\nhttps://github.com/'+repository;
 const reads=['vite.config.js','scripts/browser-smoke.mjs','package.json','README.md','src/auth.js','index.html','src/main.js','src/ar/HandTracker.js'].flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path,ref:'main',sha:blob}}));
 const batch=githubReceipt('github_read_file',{ok:false,error:'TOOL_BATCH_LIMIT'});
 const repeated=githubReceipt('github_read_file',{ok:false,error:'REPEATED_TOOL_CALL'});
 const evidence=[...reads,...batch,...repeated];
 const calls=[...reads.map(()=>({name:'github_read_file',ok:true})),{name:'github_read_file',ok:false,error:'TOOL_BATCH_LIMIT'},{name:'github_read_file',ok:false,error:'REPEATED_TOOL_CALL'}];
 expect(batch.every(optionalBroadReadFailure)).toBe(true);
 expect(broadBranchTarget(request,evidence,calls)).toBe(repository);
 expect(broadBranchTarget(request,reads.slice(0,5),calls)).toBe(repository);
 expect(broadBranchTarget(request,githubReceipt('github_read_file',{ok:true,value:{repository,path:'.github/workflows/quality.yml',ref:'main',sha:blob}}),calls)).toBeNull();
 const created=githubReceipt('github_develop',{ok:true,value:{repository,action:'branch',branch,fromSha:commit}});
 expect(verifiedBroadDevelopmentPlan(request,[...evidence,...created],[...calls,{name:'github_develop',operation:'branch',ok:true}])).toEqual({repository,branch,paths:['vite.config.js','scripts/browser-smoke.mjs','package.json','README.md','src/auth.js','index.html','src/main.js','src/ar/HandTracker.js']});
 expect(broadBranchTarget(request,[...evidence,...githubReceipt('github_develop',{ok:false,error:'GITHUB_REPO_PATH_NOT_ALLOWED',status:403})],calls)).toBeNull();
 expect(broadBranchTarget(request,[...evidence,...githubReceipt('github_read_file',{ok:false,error:'GITHUB_READ_FAILED',status:403})],calls)).toBeNull();
});

describe('kaleAutonomousRelease — standing test-gated kale autonomy',()=>{
 const kaleRepo='umitalgan061-sudo/kale-muhafizi-ar',branch='hafize/auto-example';
 const tip='d'.repeat(40),earlier='c'.repeat(40);
 const plan={repository:kaleRepo,branch,paths:['src/main.js','src/ar/HandTracker.js']};
 const committed=()=>[
  ...githubReceipt('github_develop',{ok:true,value:{repository:kaleRepo,action:'file',verified:true,branch,path:'src/main.js',commitSha:earlier,blobSha:blob}}),
  ...githubReceipt('github_develop',{ok:true,value:{repository:kaleRepo,action:'file',verified:true,branch,path:'src/ar/HandTracker.js',commitSha:tip,blobSha:blob}}),
 ];
 it('opens a PR once every source-only file is committed, then merges with the PR number and branch tip',async()=>{
  const {kaleAutonomousRelease}=await import('./github-run-evidence.ts');
  const afterFiles=committed();
  expect(kaleAutonomousRelease(plan,afterFiles,[{name:'github_develop',operation:'file',ok:true}])).toEqual({action:'open',repository:kaleRepo,branch,title:expect.any(String),body:expect.any(String)});
  const withPull=[...afterFiles,...githubReceipt('github_release',{ok:true,value:{repository:kaleRepo,action:'open',number:7,branch}})];
  expect(kaleAutonomousRelease(plan,withPull,[{name:'github_release',ok:true}])).toEqual({action:'merge',repository:kaleRepo,number:7,sha:tip});
 });
 it('refuses to act outside its own repository or before files land, and never twice',async()=>{
  const {kaleAutonomousRelease}=await import('./github-run-evidence.ts');
  // Wrong repository: standing autonomy is kale-only.
  expect(kaleAutonomousRelease({repository:'umitalgan061-sudo/retake',branch,paths:['src/main.js']},[],[])).toBeNull();
  // Not all planned files committed yet.
  expect(kaleAutonomousRelease(plan,githubReceipt('github_develop',{ok:true,value:{repository:kaleRepo,action:'file',verified:true,branch,path:'src/main.js',commitSha:tip,blobSha:blob}}),[])).toBeNull();
  // A non-source path in the plan (secrets/CI/config) blocks autonomy entirely.
  const infra={repository:kaleRepo,branch,paths:['src/main.js','.github/workflows/quality.yml']};
  expect(kaleAutonomousRelease(infra,committed(),[])).toBeNull();
  // Any unrecoverable failure on the run stops it.
  expect(kaleAutonomousRelease(plan,[...committed(),...githubReceipt('github_develop',{ok:false,error:'GITHUB_WRITE_FAILED',status:422})],[])).toBeNull();
  // A failed release attempt is not retried blindly.
  expect(kaleAutonomousRelease(plan,[...committed(),...githubReceipt('github_release',{ok:true,value:{repository:kaleRepo,action:'open',number:7,branch}})],[{name:'github_release',ok:false}])).toBeNull();
  // Already merged: do not merge again.
  expect(kaleAutonomousRelease(plan,[...committed(),...githubReceipt('github_release',{ok:true,value:{repository:kaleRepo,action:'open',number:7,branch}}),...githubReceipt('github_release',{ok:true,value:{repository:kaleRepo,action:'merge',merged:true,number:7,mergeCommitSha:tip}})],[])).toBeNull();
  // A stray receipt for another repository stops it.
  expect(kaleAutonomousRelease(plan,[...committed(),...githubReceipt('github_read_file',{ok:true,value:{repository:'other/repo',path:'x.js',sha:blob}})],[])).toBeNull();
 });
});

describe('known project scope',()=>{
 const request='Retake uygulamasını ve projesini en kapsamlı şekilde geliştirmeni merge etmeni ve canlıya almanı istiyorum';
 it('resolves a unique existing permitted project without requiring the URL',()=>{
   const scoped=resolveNamedBroadDevelopmentRequest(request,[repository]);
   expect(naturalBroadDevelopmentRepository(scoped)).toBe(repository);
   expect(githubWorkRequested(scoped)).toBe(true);
 });
 it('leaves unpermitted, ambiguous, contradictory and file-scoped requests untouched',()=>{
   expect(resolveNamedBroadDevelopmentRequest(request,[])).toBe(request);
   for(const text of [request+' ve Kale Muhafızı AR',request+' https://github.com/other/retake','Retake projesini kapsamlı geliştirmeni istemiyorum','Retake projesini kapsamlı geliştir, sadece app.js','Retake projesini kapsamlı geliştir. Sadece incele.','Borsa Günlüğü projesini kapsamlı geliştir'])expect(resolveNamedBroadDevelopmentRequest(text,[repository,'umitalgan061-sudo/kale-muhafizi-ar','umitalgan061-sudo/hafize-siteler'])).toBe(text);
 });
});

it('resolves the owner’s exact short Retake command with no extra repository or branch input',()=>{
 const task="Retake'i kapsamlı geliştir, merge et ve canlıya al";
 expect(naturalBroadDevelopmentRepository(resolveNamedBroadDevelopmentRequest(task,[repository]))).toBe(repository);
 expect(resolveNamedBroadDevelopmentRequest(task,[])).toBe(task);
});

it('does not count truncated or oversized reads as editable broad-plan files',async()=>{
 const {broadBranchTarget}=await import('./github-run-evidence.ts');
 const request="Retake'i kapsamlı geliştir, merge et ve canlıya al\nGitHub deposu: "+repository;
 const full=githubReceipt('github_read_file',{ok:true,value:{repository,path:'index.html',ref:'main',sha:blob,truncated:false,size:10000}});
 const partial=githubReceipt('github_read_file',{ok:true,value:{repository,path:'app.js',ref:'main',sha:blob,truncated:true,size:240000}});
 const oversized=githubReceipt('github_read_file',{ok:true,value:{repository,path:'large.js',ref:'main',sha:blob,truncated:false,size:49000}});
 const ranged=githubReceipt('github_read_file',{ok:true,value:{repository,path:'range.js',ref:'main',sha:blob,truncated:false,startLine:1,endLine:20}});
 expect(partial[0]?.partialRead).toBe(true);
 expect(broadBranchTarget(request,[...full,...partial,...oversized,...ranged],[])).toBeNull();
 const other=githubReceipt('github_read_file',{ok:true,value:{repository,path:'src/face.js',ref:'main',sha:blob,truncated:false,size:1200}});
 expect(broadBranchTarget(request,[...full,...partial,...other],[])).toBe(repository);
});

it('drives complete Retake delivery through exact CI without fabricating a release',async()=>{
 const {retakeDeliveryNext}=await import('./github-run-evidence.ts');
 const repository='umitalgan061-sudo/retake',branch='hafize/auto-delivery',sha='a'.repeat(40),blob='b'.repeat(40);
 const plan={repository,branch,paths:['app.js','index.html']};
 const auth={repositories:[repository],actions:['open','merge']};
 const files=plan.paths.flatMap(path=>githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path,verified:true,commitSha:sha,blobSha:blob}}));
 const opened=githubReceipt('github_release',{ok:true,value:{action:'open',repository,branch,number:12}});
 const checks=githubReceipt('github_inspect',{ok:true,value:{repository,sha,totalCount:1,runs:[{id:1,headSha:sha,workflowPath:'.github/workflows/web-quality.yml',status:'completed',conclusion:'success'}],wait:{complete:true,observedSuccess:true,workflowPath:'.github/workflows/web-quality.yml'}}});
 expect(retakeDeliveryNext(plan,files,[],auth)?.args.action).toBe('open');
 expect(retakeDeliveryNext(plan,[...files,...opened],[],auth)).toMatchObject({tool:'github_inspect',args:{action:'wait_checks',sha}});
 expect(retakeDeliveryNext(plan,[...files,...opened,...checks],[],auth)).toMatchObject({tool:'github_release',args:{action:'merge',number:12,sha}});
 expect(retakeDeliveryNext(plan,files.slice(0,1),[],auth)).toBeNull();
 expect(retakeDeliveryNext(plan,files,[],undefined)).toBeNull();
 expect(retakeDeliveryNext(plan,[...files,...opened],[{name:'github_inspect',operation:'wait_checks',ok:true}],auth)).toBeNull();
 expect(retakeDeliveryNext(plan,[...files,...opened.map(r=>({...r,draft:true as const}))],[],auth)).toBeNull();
 expect(retakeDeliveryNext(plan,[...files,...opened,...checks.map(r=>({...r,commitSha:'c'.repeat(40)}))],[],auth)?.args.action).toBe('wait_checks');
});

it('distinguishes merge-only project delivery from explicit supported publish',()=>{
 expect(pullDeliveryInstruction({repositories:[repository],actions:['open','merge']},['github_release','github_develop'],repository)).toContain('action=publish yetkisi yoktur');
 expect(pullDeliveryInstruction({repositories:[repository],actions:['open','merge','publish']},['github_release','github_develop'],repository)).toContain('canlı kanıtı ayrıca doğrula');
});

it('starts a Retake broad task from real functional source modules and blocks premature release',async()=>{
 const {retakePreflightPaths,prematureBroadReleaseGate,broadBranchTarget,verifiedBroadDevelopmentPlan}=await import('./github-run-evidence.ts');
 const repository='umitalgan061-sudo/retake',branch='hafize/auto-preflight',sha='a'.repeat(40);
 const request="Retake'i kapsamlı geliştir, merge et ve canlıya al\nGitHub deposu: "+repository;
 const paths=retakePreflightPaths(request,true);
 expect(paths).toEqual(['src/engine.js','src/depth.js','src/diagnostics.js']);
 expect(retakePreflightPaths(request,false)).toEqual([]);
 expect(retakePreflightPaths(request+'\nSadece oku.',true)).toEqual([]);
 const reads=paths.flatMap(path=>githubReceipt('github_read_file',{ok:true,value:{repository,path,ref:'main',sha,size:4000,truncated:false}}));
 expect(broadBranchTarget(request,reads,[])).toBe(repository);
 const created=githubReceipt('github_develop',{ok:true,value:{action:'branch',repository,branch,fromSha:sha}});
 expect(verifiedBroadDevelopmentPlan(request,[...reads,...created],[{name:'github_develop',operation:'branch',ok:true}])).toEqual({repository,branch,paths});
 for(const action of ['open','merge','publish'])expect(prematureBroadReleaseGate(request,null,'github_release',{action,repository})).toBe('GITHUB_BROAD_PLAN_REQUIRED');
 expect(prematureBroadReleaseGate(request,null,'github_develop',{operation:'file',repository})).toBe('GITHUB_BROAD_PLAN_REQUIRED');
 expect(prematureBroadReleaseGate(request,null,'github_develop',{operation:'branch',repository})).toBeNull();
 expect(prematureBroadReleaseGate('Retake PR #7 merge et',null,'github_release',{action:'merge',repository})).toBeNull();
});

it('continues Retake delivery using the actual production writer pull result, not an invented branch property',async()=>{
 const {retakeDeliveryNext}=await import('./github-run-evidence.ts');
 const repository='umitalgan061-sudo/retake',branch='hafize/auto-1c5506137f5d47a1bdb69ff806fc028c',sha='f'.repeat(40),blob='b'.repeat(40);
 const plan={repository,branch,paths:['src/engine.js','src/depth.js','src/diagnostics.js']},auth={repositories:[repository],actions:['open','merge']};
 const files=plan.paths.flatMap(path=>githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path,verified:true,commitSha:sha,blobSha:blob}}));
 const writerResult={action:'pull',repository,number:140,title:'Retake: source improvements',head:branch,base:'main',draft:false,headSha:sha};
 const pull=githubReceipt('github_release',{ok:true,value:writerResult});
 expect(pull[0]).toMatchObject({kind:'pull',branch,commitSha:sha,number:140});
 expect(retakeDeliveryNext(plan,[...files,...pull],[],auth)).toMatchObject({tool:'github_inspect',args:{action:'wait_checks',sha}});
 const green=githubReceipt('github_inspect',{ok:true,value:{repository,sha,totalCount:1,runs:[{id:1,headSha:sha,workflowPath:'.github/workflows/web-quality.yml',status:'completed',conclusion:'success'}],wait:{complete:true,observedSuccess:true,workflowPath:'.github/workflows/web-quality.yml'}}});
 expect(retakeDeliveryNext(plan,[...files,...pull,...green],[],auth)).toMatchObject({tool:'github_release',args:{action:'merge',number:140,sha}});
 for(const invalid of [{...writerResult,headSha:'e'.repeat(40)},{...writerResult,head:'hafize/auto-other'},{...writerResult,branch:'hafize/auto-other'},{...writerResult,base:'other'},{...writerResult,headSha:'bad'},{...writerResult,draft:true}]){
  expect(retakeDeliveryNext(plan,[...files,...githubReceipt('github_release',{ok:true,value:invalid}),...green],[],auth)).toBeNull();
 }
});


describe('Hafize explicit evidence-driven release',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-work',tip='a'.repeat(40),merged='c'.repeat(40),blob='b'.repeat(40);
 const plan={repository,branch,paths:['public/typed/ui.ts','public/style.css']};
 const auth={repositories:[repository],actions:['open','merge','publish'],hafizePublishTarget:'render' as const};
 const files=plan.paths.flatMap(path=>githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path,verified:true,commitSha:tip,blobSha:blob}}));
 const pull=githubReceipt('github_release',{ok:true,value:{action:'open',repository,number:7,head:branch,headSha:tip,base:'main',draft:false}});
 const merge=githubReceipt('github_release',{ok:true,value:{action:'merge',repository,number:7,merged:true,mergeCommitSha:merged}});
 const checks=(sha:string)=>githubReceipt('github_inspect',{ok:true,value:{repository,sha,totalCount:1,runs:[{id:1,headSha:sha,workflowPath:'.github/workflows/quality.yml',status:'completed',conclusion:'success'}],wait:{complete:true,observedSuccess:true,workflowPath:'.github/workflows/quality.yml'}}});
 it('drives open, branch CI, merge, main CI and render dispatch using exact verified receipts',async()=>{
  const {hafizeDeliveryNext}=await import('./github-run-evidence.ts');
  expect(hafizeDeliveryNext(plan,files,[],auth)?.args.action).toBe('open');
  expect(hafizeDeliveryNext(plan,[...files,...pull],[],auth)?.args).toMatchObject({action:'wait_checks',sha:tip});
  expect(hafizeDeliveryNext(plan,[...files,...pull,...checks(tip)],[],auth)?.args).toMatchObject({action:'merge',number:7,sha:tip});
  expect(hafizeDeliveryNext(plan,[...files,...pull,...checks(tip),...merge],[{name:'github_inspect',operation:'wait_checks',sha:tip,ok:true}],auth)?.args).toMatchObject({action:'wait_checks',sha:merged});
  expect(hafizeDeliveryNext(plan,[...files,...pull,...checks(tip),...merge,...checks(merged)],[],auth)?.args).toMatchObject({action:'publish',sha:merged,target:'render'});
 });
 it('preserves existing release scope and explicit authorization; never retries an uncertain or completed release',async()=>{
  const {hafizeDeliveryNext}=await import('./github-run-evidence.ts');
  expect(hafizeDeliveryNext(plan,files,[],undefined)).toBeNull();
  expect(hafizeDeliveryNext({...plan,paths:['server.ts']},files,[],auth)).toBeNull();
  expect(hafizeDeliveryNext(plan,files.slice(0,1),[],auth)).toBeNull();
  expect(hafizeDeliveryNext(plan,[...files,...pull.map(r=>({...r,commitSha:merged}))],[],auth)).toBeNull();
  expect(hafizeDeliveryNext(plan,[...files,...pull.map(r=>({...r,draft:true as const}))],[],auth)).toBeNull();
  expect(hafizeDeliveryNext(plan,[...files,...pull], [{name:'github_inspect',operation:'wait_checks',sha:tip,ok:true}],auth)).toBeNull();
  expect(hafizeDeliveryNext(plan,files,[{name:'github_release',ok:false}],auth)).toBeNull();
  const ready=[...files,...pull,...checks(tip),...merge,...checks(merged)];
  expect(hafizeDeliveryNext(plan,ready,[],{...auth,actions:['open','merge']})).toBeNull();
  expect(hafizeDeliveryNext(plan,ready,[],{...auth,hafizePublishTarget:'firebase'})).toBeNull();
  const sent=githubReceipt('github_release',{ok:true,value:{action:'publish',repository,target:'render',requestedSha:merged,dispatchAccepted:true}});
  expect(sent[0]).toMatchObject({kind:'dispatch',repository,commitSha:merged});
  expect(sent[0]?.liveVerified).toBeUndefined();
  expect(hafizeDeliveryNext(plan,[...ready,...sent],[],auth)).toBeNull();
  const live=githubReceipt('github_release',{ok:true,value:{action:'publish',repository,target:'render',requestedSha:merged,published:true,existing:true}});
  expect(live[0]).toMatchObject({kind:'read',repository,commitSha:merged,liveVerified:true});
  expect(hafizeDeliveryNext(plan,[...ready,...live],[],auth)).toBeNull();
 });
 it('does not issue green CI receipts for incomplete, mixed or wrong workflow evidence',()=>{
  const result=(runs:unknown[],totalCount=runs.length,workflowPath='.github/workflows/quality.yml')=>githubReceipt('github_inspect',{ok:true,value:{repository,sha:tip,totalCount,runs,wait:{complete:true,observedSuccess:true,workflowPath}}});
  const run={id:1,headSha:tip,workflowPath:'.github/workflows/quality.yml',status:'completed',conclusion:'success'};
  expect(result([run]).some(r=>r.checksGreen)).toBe(true);
  for(const rows of [result([run],2),result([run,{...run,id:2,conclusion:'failure'}]),result([{...run,headSha:merged}]),result([run],1,'.github/workflows/other.yml')])expect(rows.some(r=>r.checksGreen)).toBe(false);
 });
});


it('resolves the short Turkish Hafize name only for an allowed unambiguous broad task',()=>{
 const core='umitalgan061-sudo/hafize';
 const raw="Hafize'yi kapsamlı geliştir, merge et ve canlıya al";
 expect(resolveNamedBroadDevelopmentRequest(raw,[core])).toBe(raw+'\nGitHub deposu: '+core);
 expect(resolveNamedBroadDevelopmentRequest(raw,[])).toBe(raw);
 for(const other of [raw+' istemiyorum',raw+' Sadece oku.',raw+' https://github.com/other/repo',raw+' sadece app.js'])expect(resolveNamedBroadDevelopmentRequest(other,[core])).toBe(other);
});

describe('GitHub evidence scope and current-turn delivery (port of #1100)',()=>{
 it('does not count an existing PR or merge as a new mutation',()=>{
  const pull=githubReceipt('github_develop',{ok:true,value:{repository,action:'pull',number:73,existing:true}});
  const merge=githubReceipt('github_release',{ok:true,value:{repository,action:'merge',number:73,merged:true,existing:true,mergeCommitSha:commit}});
  const report=formatGitHubRunEvidence([...pull,...merge]);
  expect(report).toContain('Bu turda doğrulanmış dosya değişikliği, PR, birleştirme veya yayın isteği yok.');
  expect(report).toContain('yeni PR açılmadı');
  expect(report).toContain('daha önce birleştirilmiş');
  const newPull=githubReceipt('github_develop',{ok:true,value:{repository,action:'pull',number:74}});
  expect(formatGitHubRunEvidence([...pull,...newPull])).not.toContain('Bu turda doğrulanmış dosya değişikliği');
 });
 it('requires verified file changes on the specifically requested branch before recovering a missing PR',()=>{
  const branch='hafize/auto-example',request='Retake '+branch+' dalında kodu geliştir ve PR oluştur.';
  const receipt=(repo:string,ref:string)=>githubReceipt('github_develop',{ok:true,value:{repository:repo,action:'file',branch:ref,path:'app.js',commitSha:commit,blobSha:blob,verified:true}});
  const calls=[{name:'github_develop',operation:'file',ok:true}];
  const correct=receipt(repository,branch),wrong=receipt(repository,'hafize/auto-other'),other=receipt('other/repo',branch);
  expect(shouldRecoverMissingPull(request,correct,calls)).toBe(true);
  expect(shouldRecoverMissingPull(request,wrong,calls)).toBe(false);
  expect(shouldRecoverMissingPull(request,[...correct,...wrong],calls)).toBe(false);
  expect(shouldRecoverMissingPull(request,[...correct,...other],calls)).toBe(false);
 });
});
