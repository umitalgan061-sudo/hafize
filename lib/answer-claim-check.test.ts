import { describe, expect, it } from 'vitest';
import { browserActionEvidence, claimCorrection, unbackedClaims, githubTargetsHaveStage } from './answer-claim-check.ts';
import { githubReceipt, type GitHubReceipt } from './github-run-evidence.ts';

describe('answers never present an action as done without a successful tool call', () => {
  it('flags a save claim with no save call, and names a failed one as failed', () => {
    expect(unbackedClaims('Notunu kaydettim, merak etme.', [])).toEqual([{ category: 'memory_save', action: 'hafızaya kaydetme', phrase: 'kaydettim', failed: false }]);
    expect(claimCorrection('Notunu kaydettim.', [{ name: 'memory_save', ok: false, error: 'MEMORY_STORE_UNAVAILABLE' }]))
      .toBe('Doğrulama notu: "kaydettim" deniyor, ancak bu turda hafızaya kaydetme denendi ve başarısız oldu; işlem tamamlanmış sayılmamalı.');
  });
  it('accepts a claim backed by a successful call of the same kind', () => {
    expect(claimCorrection('Notunu kaydettim ve aramayla geri bulduğumu doğruladım.', [{ name: 'memory_save', ok: true }, { name: 'memory_search', ok: true }])).toBeNull();
    expect(claimCorrection('Her sabah 09.00 için hatırlatıcı kurdum.', [{ name: 'rule_create', ok: true }])).toBeNull();
    expect(claimCorrection('PR açtım ve CI geçince birleştirdim.', [{ name: 'github_release', ok: true }])).toContain('doğrulanmış yeni kanıt yok');
  });
  it('a success of another kind does not back the claim', () => {
    expect(unbackedClaims('Hatırlatıcıyı kurdum.', [{ name: 'memory_save', ok: true }]).map((c) => c.category)).toEqual(['rule']);
    expect(unbackedClaims('E-postayı gönderdim.', [{ name: 'memory_search', ok: true }]).map((c) => c.category)).toEqual(['send']);
    expect(unbackedClaims('E-postayı gönderdim.', [{ name: 'gmail_send', ok: true }])).toEqual([]);
  });
  it('ignores negations, future tense, questions, quotes and code', () => {
    for (const text of ['Notu kaydedemedim, depolama erişilemiyor.', 'İstersen kaydedeceğim.', 'Bunu kaydettim mi diye soruyorsun.', 'Örnek cevap: "Notunu kaydettim."', '`kaydettim` kelimesi geçmiş zamandır.', '> kaydettim\nBu bir alıntı.', 'Kaydetmedim.'])
      expect(unbackedClaims(text, [])).toEqual([]);
  });
  it('a verification claim needs at least one successful tool result', () => {
    expect(unbackedClaims('Kaynakları kontrol ettim, bilgi doğru.', [])).toEqual([{ category: 'verify', action: 'doğrulama', phrase: 'kontrol ettim', failed: false }]);
    expect(unbackedClaims('Kaynakları kontrol ettim.', [{ name: 'web_search', ok: true }])).toEqual([]);
  });
  it('handles Turkish capital letters and keeps the note to at most three claims', () => {
    expect(unbackedClaims('HAFIZAMA EKLEDİM.', []).map((c) => c.category)).toEqual(['memory_save']);
    const note = claimCorrection('Kaydettim. Hatırlatıcı kurdum. Görsel oluşturdum. Mesajı gönderdim. Doğruladım.', [])!;
    expect(note.match(/deniyor|desteklenmiyor/g)).toHaveLength(3);
  });
});

it('keeps a question from suppressing a later assertion and respects the latest failed write',()=>{
 const calls=[{name:'memory_save',ok:true},{name:'memory_save',ok:false}];
 expect(unbackedClaims('Kaydettim mi? Evet, kaydettim.',calls)).toMatchObject([{category:'memory_save',failed:true}]);
 expect(unbackedClaims('Kaydettim mi?',calls)).toEqual([]);
 expect(unbackedClaims('Kaydettim.',calls.reverse())).toEqual([]);
});
it('requires creation evidence, not just schedule inspection or an enable toggle',()=>{
 for(const name of ['schedule_list','rule_set_enabled','schedule_delete'])
   expect(unbackedClaims('Hatırlatıcıyı kurdum.',[{name,ok:true}])).toMatchObject([{category:'rule'}]);
});
it('requires browser interaction and online research evidence for those claims',()=>{
 expect(unbackedClaims('Web’de araştırdım. Düğmeye tıkladım.',[{name:'memory_search',ok:true}])).toHaveLength(2);
 expect(unbackedClaims('Butona tıkladım.',[{name:'web_page_render',ok:true}])).toHaveLength(1);
 expect(unbackedClaims('İnternette araştırdım.',[{name:'research_run',ok:true}])).toEqual([]);
});
it('checks actual completed steps, drops private labels and distinguishes a click from filling a form',()=>{
 const done={kind:'click',status:'done',label:'kişisel metin'};
 const check=(value:unknown)=>claimCorrection('Butona tıkladım.',[{name:'web_page_browse',ok:true,browserActions:browserActionEvidence(value)}]);
 expect(browserActionEvidence({steps:[done]})).toEqual(['click']);
 expect(check({steps:[done]})).toBeNull();
 for(const value of [{steps:[]},{steps:[{...done,kind:'type'}]},{steps:[done],stoppedBecause:'denied'},{steps:[done],verification:{found:false}},{steps:[{...done,status:'declined'}]}])
   expect(check(value)).toContain('doğrulanamadı');
});

describe('distinct browser action receipts', () => {
  const click = { name: 'web_page_browse', ok: true, browserActions: ['click'] };
  const type = { name: 'web_page_browse', ok: true, browserActions: ['type'] };
  const failed = { name: 'web_page_browse', ok: false };
  const ambiguous = { name: 'web_page_browse', ok: true };
  it('checks both click and form claims regardless of their order', () => {
    expect(unbackedClaims('Butona tıkladım. Formu doldurdum.', [click])).toMatchObject([{ phrase: 'formu doldurdum' }]);
    expect(unbackedClaims('Formu doldurdum. Butona tıkladım.', [type])).toMatchObject([{ phrase: 'butona tıkladım' }]);
    expect(unbackedClaims('Butona tıkladım. Formu doldurdum.', [click, type])).toEqual([]);
    expect(unbackedClaims('Butona tıkladım. Formu doldurdum.', [{ ...click, browserActions: ['click', 'type'] }])).toEqual([]);
  });
  it('does not inherit earlier proof across a failed or ambiguous browser attempt', () => {
    expect(unbackedClaims('Butona tıkladım. Formu doldurdum.', [click, failed, type])).toMatchObject([{ phrase: 'butona tıkladım' }]);
    expect(unbackedClaims('Butona tıkladım.', [click, ambiguous])).toHaveLength(1);
    expect(unbackedClaims('Butona tıkladım.', [click, failed])).toHaveLength(1);
  });
  it('deduplicates repeated action kinds without hiding another missing kind', () => {
    const claims = unbackedClaims('Butona tıkladım. Düğmeye tıkladım. Formu doldurdum.', []);
    expect(claims.map(c => c.phrase)).toEqual(['butona tıkladım', 'formu doldurdum']);
    expect(unbackedClaims('Butona tıkladım mı? Formu doldurdum.', [type])).toEqual([]);
  });
});

describe('GitHub claims need the exact action stage', () => {
  const repo = 'umitalgan061-sudo/hafize';
  const sha = 'a'.repeat(40);
  const tool = [{ name: 'github_release', ok: true }];
  const receipt = (value: object, name = 'github_release') => githubReceipt(name, { ok: true, value: { repository: repo, ...value } });
  const pull = receipt({ action:'open', number:12, head:'hafize/test', headSha:sha });
  const merge = receipt({ action:'merge', number:12, merged:true, mergeCommitSha:sha });
  const dispatch = receipt({ action:'publish', target:'render', requestedSha:sha, dispatchAccepted:true });
  const live = receipt({ action:'publish', target:'render', requestedSha:sha, published:true, existing:true });
  it('does not turn an opened PR or a successful branch call into a merge or deployment', () => {
    expect(unbackedClaims('PR açtım. Merge ettim. Canlıya aldım.',tool,pull).map(c=>c.phrase)).toEqual(['merge ettim','canlıya aldım']);
    expect(unbackedClaims('Commit ettim.',tool,receipt({action:'branch',branch:'hafize/test',fromSha:sha},'github_develop'))).toHaveLength(1);
    expect(unbackedClaims('PR açtım. Merge ettim.',tool,[...pull,...merge])).toEqual([]);
  });
  it('requires a new verified write rather than an existing or resumed observation', () => {
    expect(unbackedClaims('PR açtım.',tool,receipt({action:'open',number:12,existing:true}))).toHaveLength(1);
    expect(unbackedClaims('Merge ettim.',tool,receipt({action:'merge',number:12,merged:true,mergeCommitSha:sha,existing:true}))).toHaveLength(1);
    const file = receipt({action:'file',branch:'hafize/test',path:'lib/a.ts',verified:true,commitSha:sha,blobSha:'b'.repeat(40)},'github_develop');
    expect(unbackedClaims('Commit ettim.',tool,file)).toEqual([]);
    expect(unbackedClaims('Commit ettim.',tool,file.map(r=>({...r,resumed:true as const})))).toHaveLength(1);
  });
  it('requires a live observation of the exact dispatched SHA in the same repository', () => {
    expect(unbackedClaims('Canlıya aldım.',tool,dispatch)).toHaveLength(1);
    expect(unbackedClaims('Canlıya aldım.',tool,live)).toHaveLength(1);
    expect(unbackedClaims('Canlıya aldım.',tool,[...dispatch,...live])).toEqual([]);
    const different: GitHubReceipt[] = live.map(r=>({...r,commitSha:'c'.repeat(40)}));
    expect(unbackedClaims('Canlıya aldım.',tool,[...dispatch,...different])).toHaveLength(1);
    expect(unbackedClaims('Canlıya aldım.',tool,[...live,...dispatch])).toHaveLength(1);
    expect(unbackedClaims('Canlıya aldım.',tool,[...dispatch,...live.map(r=>({...r,repository:'other/project'}))])).toHaveLength(1);
  });
});

describe('verification must belong to the requested repository and readback stage',()=>{
 const sha='a'.repeat(40);
 const a='owner/hafize',b='owner/retake';
 const receipt=(repo:string)=>githubReceipt('github_release',{ok:true,value:{repository:repo,action:'merge',number:10,merged:true,mergeCommitSha:sha}});
 const call=[{name:'github_release',ok:true}];
 it('does not credit another repository or one of multiple explicitly requested repositories',()=>{
  expect(unbackedClaims('Merge ettim.',call,receipt(b),[a])).toHaveLength(1);
  expect(unbackedClaims('Merge ettim.',call,receipt(a),[a,b])).toHaveLength(1);
  expect(unbackedClaims('Merge ettim.',call,[...receipt(a),...receipt(b)],[a,b])).toEqual([]);
  expect(githubTargetsHaveStage(receipt(b),[a],['merge'])).toBe(false);
  expect(githubTargetsHaveStage([...receipt(a),...receipt(b)],[a,b],['merge'])).toBe(true);
  expect(githubTargetsHaveStage(receipt(a),['OWNER/HAFIZE'],['merge'])).toBe(true);
 });
 it('a write or draft alone is not readback, and a question does not assert verification',()=>{
  for(const name of ['memory_save','gmail_send','image_generate','github_release','rule_create'])
   expect(unbackedClaims('Doğruladım.',[{name,ok:true}]).map(c=>c.category)).toEqual(['verify']);
  expect(unbackedClaims('Doğruladım mı?',[])).toEqual([]);
  expect(unbackedClaims('Doğruladım mı? Sonra kontrol ettim.',[]).map(c=>c.category)).toEqual(['verify']);
  expect(unbackedClaims('Kontrol ettim.',[{name:'memory_search',ok:true}])).toEqual([]);
 });
});
