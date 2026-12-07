import {describe,it,expect} from 'vitest';
import {compactToolActivities,githubActivityExplanation,recoverCloudWait,CLOUD_WAIT_TEXT,INTERRUPTED_TEXT,ORDINARY_STREAM_INTERRUPTED_TEXT,settleToolActivities,agentStreamFailure,missingCheckpointAnswer,checkpointEvidence,withCheckpointEvidence,recoveryCapsule,recoveredCheckpointAnswer} from './agent-turn-recovery.ts';
describe('agent activity and interrupted turn regression',()=>{
 it('deduplicates separated legacy badges without counters or duplicated GitHub state',()=>{
  const a=compactToolActivities([
   {label:'GitHub dosyası okunamadı',state:'failure'},
   {label:'GitHub durumu okundu',state:'success'},
   {label:'GitHub dosyası okunamadı',state:'failure'},
   {label:'GitHub durumu okundu x5',state:'success'},
   {label:'GitHub dosyası okundu',state:'success'},
   {label:'GitHub dosyası okunamadı',state:'failure'}]);
  expect(a.map(x=>x.label)).toEqual(['GitHub durumu okundu','GitHub dosyası okunamadı']);
 });
 it('uses tool identity and never replaces a different running tool',()=>{
  const a=compactToolActivities([{tool:'github_read_file',label:'GitHub dosyası okunuyor',state:'running'},{tool:'github_inspect',label:'GitHub durumu doğrulanıyor',state:'running'},{tool:'github_read_file',label:'GitHub dosyası okunamadı',state:'failure',error:'GITHUB_REPO_NOT_ALLOWED'}]);
  expect(a).toHaveLength(2);expect(a[0].state).toBe('running');expect(a[1].error).toBe('GITHUB_REPO_NOT_ALLOWED');
  expect(settleToolActivities(a).every(x=>x.state!=='running')).toBe(true);
 });
 it('never preserves an unconfirmed cloud wait forever',()=>{
  expect(recoverCloudWait(CLOUD_WAIT_TEXT,false)).toBe(INTERRUPTED_TEXT);
  expect(recoverCloudWait(CLOUD_WAIT_TEXT,true)).toBe(CLOUD_WAIT_TEXT);
  expect(recoverCloudWait('Gerçek cevap',false)).toBe('Gerçek cevap');
 });
});

it('keeps ordinary interrupted tool replies separate from GitHub recovery',()=>{
 expect(ORDINARY_STREAM_INTERRUPTED_TEXT).toContain('Yukarıdaki yanıt');
 expect(ORDINARY_STREAM_INTERRUPTED_TEXT).not.toContain('GitHub');
 expect(ORDINARY_STREAM_INTERRUPTED_TEXT).not.toContain('görev kimliği');
});

it('preserves the original error and distinguishes absent from previously confirmed checkpoints',()=>{
 const failure=agentStreamFailure({code:'AGENT_TURN_ALREADY_RUNNING',status:409},false);
 expect(failure).toContain('AGENT_TURN_ALREADY_RUNNING (HTTP 409)');
 expect(missingCheckpointAnswer(failure,false)).toContain(failure);
 expect(missingCheckpointAnswer(failure,false)).toContain('oluşturulduğu doğrulanmamıştı');
 expect(missingCheckpointAnswer('Verified partial report',true)).toContain('Verified partial report');
 expect(missingCheckpointAnswer('Verified partial report',true)).toContain('artık bulunamıyor');
 expect(missingCheckpointAnswer('Görev sunucuya gönderiliyor…',false)).not.toContain('gönderiliyor');
 expect(agentStreamFailure({code:'injected secret message',status:503},true)).not.toContain('injected');
});

it('retains bounded journal evidence across missing server checkpoints without duplicate reports',()=>{
 const evidence='- repo — verified commit abc\n\nSonucu belirsiz yazma hedefleri: PR #9';
 const failure=agentStreamFailure({code:'STREAM_INTERRUPTED'},true);
 const combined=withCheckpointEvidence(failure,evidence);
 expect(combined).toContain(evidence);
 expect(missingCheckpointAnswer(combined,true)).toContain('PR #9');
 expect(withCheckpointEvidence(combined,evidence)).toBe(combined);
 expect(checkpointEvidence('x'.repeat(40000))).toHaveLength(32000);
 expect(checkpointEvidence({secret:'never coerce objects'})).toBe('');
});

it('retains only bounded opaque encrypted recovery capsules',()=>{expect(recoveryCapsule('v1.abc.def.ghi')).toBe('v1.abc.def.ghi');expect(recoveryCapsule('v1.abc.def.'+'a'.repeat(64000))).toBe('');expect(recoveryCapsule({token:'v1.a.b.c'})).toBe('');expect(recoveryCapsule('v1.a.b.c\n')).toBe('');});

it('displays verified historical evidence without claiming the old task is live or completed',()=>{const text=recoveredCheckpointAnswer('STREAM_INTERRUPTED',{receipts:[{line:'commit abc'}],pending:[{}]},'local evidence');expect(text).toContain('STREAM_INTERRUPTED');expect(text).toContain('commit abc');expect(text).toContain('local evidence');expect(text).toContain('Sonucu belirsiz');expect(text).toContain('güncel GitHub durumu veya tamamlanmış görev anlamına gelmez');});

it('distinguishes a rejected duplicate from a missing admitted checkpoint',async()=>{
 const {busyAgentTurn}=await import('./agent-turn-recovery.ts');
 expect(busyAgentTurn({status:409,code:'AGENT_TURN_ALREADY_RUNNING',activeTurnId:'prior-turn'})).toMatchObject({activeTurnId:'prior-turn'});
 expect(busyAgentTurn({status:409,code:'AGENT_TURN_ALREADY_RUNNING',activeTurnId:'../other'})).toMatchObject({activeTurnId:null});
 expect(busyAgentTurn({status:400,code:'AGENT_TURN_ALREADY_RUNNING',activeTurnId:'prior-turn'})).toBeNull();
 expect(busyAgentTurn({status:409,code:'AGENT_TURN_ALREADY_RECORDED'})).toBeNull();
});

it('shows exact actionable GitHub failure without turning it into success',()=>{
 expect(githubActivityExplanation({tool:'github_release',state:'failure',label:'Yayın engellendi',error:'RELEASE_CI_NOT_GREEN'})).toContain('CI');
 expect(githubActivityExplanation({tool:'github_inspect',state:'failure',label:'Okunamadı',error:'GITHUB_REPO_NOT_ALLOWED'})).toContain('erişim izni');
 expect(githubActivityExplanation({tool:'github_inspect',state:'success',label:'Okundu'})).toBeUndefined();
 expect(githubActivityExplanation({tool:'github_release',state:'failure',label:'Yayın engellendi',error:'NEW_CODE'})).toContain('NEW_CODE');
});
