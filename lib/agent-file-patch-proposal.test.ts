import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {explicitFileEditPath,exactFileSnapshot,validatedFilePatch,inspectFilePatch,inspectFileEdit,prepareVerifiedFileProposal,createFileProposalContext,patchRepairInstruction,patchCompletionAccepted,retakeRuntimeMetaPreserved} from './agent-file-patch-proposal.ts';
const target={repository:'umitalgan061-sudo/hafize',branch:'hafize/auto-example',path:'public/home-voice-luminous-core.js'};
const source='const glow = 0.3;\nconst radius = 20;\n';
const sha=createHash('sha1').update('blob '+Buffer.byteLength(source)+'\0').update(source).digest('hex');
const value={repository:target.repository,path:target.path,ref:target.branch,sha,content:source,truncated:false,size:Buffer.byteLength(source)};
describe('explicit file patch proposal',()=>{
 it('selects exactly one explicit source path',()=>{
  expect(explicitFileEditPath('Hafize, güncel main dalından yeni bir geliştirme dalı oluştur. public/home-voice-luminous-core.js dosyasını kendi yaratıcılığınla geliştir ve commit et.')).toBe(target.path);
  expect(explicitFileEditPath('public/a.js ve public/b.js dosyalarını düzenle')).toBeNull();
  expect(explicitFileEditPath('Kaldığın yerden devam et.')).toBeNull();
  expect(explicitFileEditPath('https://github.com/a/b/blob/main/public/a.js')).toBeNull();
  expect(explicitFileEditPath('.github/workflows/deploy.js')).toBeNull();
 });
 it('requires an exact complete branch snapshot',()=>{
  expect(exactFileSnapshot(target,value)).toEqual({sha,content:source});
  for(const changes of [{ref:'main'},{path:'public/other.js'},{repository:'other/repo'},{truncated:true},{sha:'bad'},{sha:'a'.repeat(40)},{content:source.replace('0.3','0.4')},{size:1},{startLine:1},{endLine:2}])expect(exactFileSnapshot(target,{...value,...changes})).toBeNull();
 });
 it('validates a real unique edit and constructs only the scoped file operation',()=>{
  const snapshot={sha,content:source};
  const answer=JSON.stringify({find:'const glow = 0.3;',replace:'const glow = 0.7;'});
  expect(validatedFilePatch(target,snapshot,answer)).toEqual({operation:'file',...target,existingSha:sha,message:'Implement requested source improvement',find:'const glow = 0.3;',replace:'const glow = 0.7;'});
  expect(validatedFilePatch(target,snapshot,'<think>draft</think>\n'+answer)).not.toBeNull();
  for(const invalid of ['null','not json',JSON.stringify({find:'absent',replace:'new'}),JSON.stringify({find:'const',replace:'let'}),JSON.stringify({find:'0.3',replace:'0.3'}),JSON.stringify({find:'0.3',replace:''}),JSON.stringify({find:'0.3',replace:'0.7',branch:'main'})])expect(validatedFilePatch(target,snapshot,invalid)).toBeNull();
 });
});

it('rejects incomplete model generations and binary edit candidates',()=>{
 for(const reason of ['length','content_filter','tool_calls','error',null,undefined])expect(patchCompletionAccepted(reason)).toBe(false);
 for(const reason of ['','stop','end_turn'])expect(patchCompletionAccepted(reason)).toBe(true);
 expect(validatedFilePatch(target,{sha,content:source},JSON.stringify({find:'0.3',replace:'0.4\0'}))).toBeNull();
});

it('resolves explicit root files and rejects mixed root/nested or unsafe paths',()=>{
 expect(explicitFileEditPath('app.js dosyasını düzenle ve commit et')).toBe('app.js');
 expect(explicitFileEditPath('app.js ve public/a.js dosyalarını düzenle')).toBeNull();
 expect(explicitFileEditPath('C:\\public\\app.js dosyasını düzenle')).toBeNull();
 expect(explicitFileEditPath('https://example.org/app.js dosyasını düzenle')).toBeNull();
 expect(explicitFileEditPath('../app.js dosyasını düzenle')).toBeNull();
 expect(explicitFileEditPath('public/a.js, public/a.js dosyasını düzenle')).toBe('public/a.js');
});
it('diagnoses model output without exposing source or running generated code',()=>{
 const snapshot={sha,content:source};
 const result=(find:string,replace:string)=>inspectFilePatch(target,snapshot,JSON.stringify({find,replace}));
 expect(inspectFilePatch(target,snapshot,'null').reason).toBe('no_proposal');
 expect(inspectFilePatch(target,snapshot,'broken JSON').reason).toBe('invalid_json');
 expect(inspectFilePatch(target,snapshot,'{"find":"0.3","replace":1}').reason).toBe('invalid_shape');
 expect(result('0.3','0.3').reason).toBe('invalid_block');
 expect(result('not in source','new').reason).toBe('missing_anchor');
 expect(result('const','let').reason).toBe('ambiguous_anchor');
 expect(result('0.3','(').reason).toBe('invalid_syntax');
 expect(result('0.3','0.7').reason).toBeNull();
 expect(result('const glow = 0.3;','throw new Error("not executed");').patch).not.toBeNull();
 const moduleSource='export const glow = 0.3;';
 expect(inspectFilePatch(target,{sha,content:moduleSource},JSON.stringify({find:'0.3',replace:'0.7'})).patch).not.toBeNull();
 expect(patchRepairInstruction('missing_anchor')).toContain('verbatim');
 expect(patchRepairInstruction('invalid_syntax')).not.toContain(source);
});

it('binds full-file edits to the verified scope and rejects untrusted metadata or unchanged content',()=>{
 const snapshot={sha,content:source};
 const content='const glow = 0.8;\nconst radius = 20;\n';
 expect(inspectFileEdit(target,snapshot,JSON.stringify({content}))).toEqual({patch:{operation:'file',...target,existingSha:sha,message:'Implement requested source improvement',content},reason:null});
 for(const candidate of [{content,branch:'main'},{content,existingSha:'a'.repeat(40)},{content:source},{content:'const x = ('},{content:'bad\0'},{content:''}])expect(inspectFileEdit(target,snapshot,JSON.stringify(candidate)).patch).toBeNull();
 expect(inspectFileEdit(target,snapshot,JSON.stringify({find:'0.3',replace:'0.8'})).patch).not.toBeNull();
});

it('keeps only complete related snapshots and invalidates verified changed files',()=>{
 const ctx=createFileProposalContext();
 const sibling={...value,path:'public/related.js'};
 ctx.observeRead(sibling);
 ctx.observeRead({...sibling,path:'public/truncated.js',truncated:true});
 ctx.observeRead({...sibling,path:'other/file.js'});
 ctx.observeRead({...sibling,path:'public/other-ref.js',ref:'main'});
 ctx.observeRead({...sibling,path:'public/other-repo.js',repository:'other/repo'});
 expect(ctx.related(target)).toEqual([{path:sibling.path,sha,content:source}]);
 ctx.observeWrite({repository:target.repository,branch:target.branch,path:sibling.path,action:'file',verified:true});
 expect(ctx.related(target)).toEqual([]);
});

it('preflights complete ESM source and materializes long anchors without sending patch metadata',async()=>{
 const content='export const initial = 1;\n'+'// '+ 'a'.repeat(13000)+'\n';
 const snapshot={sha,content};
 const proposal=await prepareVerifiedFileProposal(target,snapshot,JSON.stringify({find:content,replace:'export const initial = 2;\n'}));
 expect(proposal.patch).toMatchObject({existingSha:sha,content:'export const initial = 2;\n'});
 expect(proposal.patch).not.toHaveProperty('find');
 const broken='export class ARManager { setVideoStream(s) { await s.play(); } }';
 expect((await prepareVerifiedFileProposal(target,snapshot,JSON.stringify({content:broken}))).reason).toBe('invalid_syntax');
 expect((await prepareVerifiedFileProposal(target,snapshot,JSON.stringify({content:'export class ARManager { async setVideoStream(s) { await s.play(); } }'}))).patch).not.toBeNull();
});
it('retains new sibling content only after exact immutable blob evidence',()=>{
 const ctx=createFileProposalContext();
 const path='public/related.js',content='export const updated = 2;';
 const payload={...target,path,content};
 const bytes=Buffer.from(content);
 const blobSha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 const receipt={...target,path,action:'file',verified:true,blobSha};
 ctx.observeWrite({...receipt,blobSha:'b'.repeat(40)},payload);
 expect(ctx.related(target)).toEqual([]);
 ctx.observeWrite(receipt,{...payload,branch:'main'});
 expect(ctx.related(target)).toEqual([]);
 ctx.observeWrite(receipt,payload);
 expect(ctx.related(target)).toEqual([{path,sha:blobSha,content}]);
});

it('retains invalid drafts only for local correction and binds repaired source back to the original SHA',async()=>{
 const original={sha,content:'export class Tracker { start() {} }'};
 const broken='export class Tracker { start() { await this.camera.play(); } }';
 const candidate=await prepareVerifiedFileProposal(target,original,JSON.stringify({content:broken}));
 expect(candidate).toMatchObject({patch:null,reason:'invalid_syntax',invalidCandidate:broken});
 if(!('invalidCandidate' in candidate)||!candidate.invalidCandidate)throw Error('missing candidate');
 const fixed=await prepareVerifiedFileProposal(target,{sha,content:candidate.invalidCandidate},JSON.stringify({find:'start() { await',replace:'async start() { await'}));
 expect(fixed.patch).not.toBeNull();
 const final=await prepareVerifiedFileProposal(target,original,JSON.stringify({content:fixed.patch!.content}));
 expect(final.patch).toMatchObject({existingSha:sha,content:'export class Tracker { async start() { await this.camera.play(); } }'});
 expect((await prepareVerifiedFileProposal(target,original,JSON.stringify({content:original.content}))).patch).toBeNull();
});

it('rejects the observed Retake runtime metadata regression even if a model review accepts it',async()=>{
 const t={repository:'umitalgan061-sudo/retake',branch:'hafize/auto-example',path:'index.html'};
 const original='<html><head><meta name="description" content="Retake"><meta name="retake-facefusion-base" content="http://127.0.0.1:8765"></head><body>Retake</body></html>';
 const broken=original.replace('<meta name="retake-facefusion-base" content="http://127.0.0.1:8765">','<meta name="description" content="Other">');
 expect(retakeRuntimeMetaPreserved(t,original,broken)).toBe(false);
 expect(await prepareVerifiedFileProposal(t,{sha:'a'.repeat(40),content:original},JSON.stringify({content:broken}))).toMatchObject({patch:null,reason:'requirement_not_met'});
 expect(retakeRuntimeMetaPreserved(t,original,original.replace('<body>Retake</body>','<body><main>Retake Studio</main></body>'))).toBe(true);
 expect(retakeRuntimeMetaPreserved(t,original,original.replace('127.0.0.1:8765','127.0.0.1:9000'))).toBe(false);
});
