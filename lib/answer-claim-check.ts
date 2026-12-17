// Last check on a finished answer: a first-person claim that an action was done ("kaydettim",
// "hatırlatıcı kurdum", "PR açtım", "gönderdim") must be backed by a tool call of that kind that
// succeeded in this same turn. The model sometimes writes the success sentence after a failed or
// missing call; the owner must never read an action as done when it was not. The answer itself is
// left as written and one short, plain Turkish correction is added below it.

import type { GitHubReceipt } from './github-run-evidence.ts';

export type ToolOutcome = { readonly name: string; readonly ok: boolean; readonly error?: string | null; readonly browserActions?: readonly string[] };

/** Only performed step kinds leave the browser result. Never copy fields, labels or URLs. */
export function browserActionEvidence(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const page = value as Record<string, unknown>;
  if (page.stoppedBecause || !Array.isArray(page.steps) || !page.steps.length || page.steps.length > 6) return [];
  if (page.verification !== undefined && (page.verification as {found?: unknown} | null)?.found !== true) return [];
  const actions = new Set<string>();
  for (const step of page.steps) {
    if (step?.status !== 'done') return [];
    if (step.kind === 'click' || step.kind === 'type') actions.add(step.kind);
  }
  return [...actions];
}
type Category = { readonly id: string; readonly action: string; readonly claim: RegExp; readonly tools: (name: string) => boolean };

// Patterns are matched on lower-cased Turkish text (tr locale), whole words only.
const CATEGORIES: readonly Category[] = [
  { id: 'memory_save', action: 'hafızaya kaydetme', claim: /(?<![\p{L}])(?:kaydettim|hafızama (?:ekledim|aldım|yazdım)|not(?:unu|larını|u)? (?:aldım|ettim)|belleğe (?:ekledim|kaydettim))(?![\p{L}])/u, tools: (n) => n === 'memory_save' || n === 'memory_consolidate' },
  { id: 'memory_forget', action: 'hafızadan silme', claim: /(?<![\p{L}])(?:hafızamdan (?:sildim|kaldırdım|çıkardım)|notu (?:sildim|kaldırdım)|(?:kaydı|kayıtları|notları) sildim)(?![\p{L}])/u, tools: (n) => n === 'memory_forget' },
  { id: 'rule', action: 'hatırlatıcı veya zamanlanmış görev oluşturma', claim: /(?<![\p{L}])(?:hatırlatıcı(?:yı)? (?:kurdum|oluşturdum|ayarladım|ekledim)|kural(?:ı)? (?:oluşturdum|ekledim|kurdum)|zamanladım|zamanlanmış görev(?:i)? (?:oluşturdum|ekledim))(?![\p{L}])/u, tools: (n) => n === 'rule_create' || n === 'schedule_create' || n === 'scheduled_task_create' },
  { id: 'image', action: 'görsel üretme', claim: /(?<![\p{L}])(?:görsel(?:i)?|resm(?:i)?|resim) (?:oluşturdum|ürettim|çizdim|hazırladım)(?![\p{L}])/u, tools: (n) => n === 'image_generate' },
  { id: 'send', action: 'mesaj veya e-posta gönderme', claim: /(?<![\p{L}])(?:e-?posta(?:yı)?|mail(?:i)?|mesaj(?:ı)?) (?:gönderdim|ilettim|yolladım|attım)(?![\p{L}])/u, tools: (n) => /(?:^|_)send(?:_|$)|_reply$|_forward$/.test(n) },
  { id: 'browser_action', action: 'tarayıcıda etkileşim', claim: /(?<![\p{L}])(?:(?:butona|düğmeye|bağlantıya|sekmeye|linke) tıkladım|formu doldurdum)(?![\p{L}])/u, tools: (n) => n === 'web_page_browse' },
  { id: 'research', action: 'internet araştırması', claim: /(?<![\p{L}])(?:internette|webde|web['’]de) (?:araştırdım|aradım|taradım)(?![\p{L}])/u, tools: (n) => ['research_run','web_search','web_page_read','web_page_render','web_page_browse'].includes(n) },
  { id: 'github', action: 'GitHub değişikliği, birleştirme veya yayın', claim: /(?<![\p{L}])(?:pr açtım|pull request açtım|commit (?:ettim|attım)|merge ettim|birleştirdim|canlıya aldım|deploy ettim|yayına aldım)(?![\p{L}])/u, tools: (n) => n === 'github_develop' || n === 'github_release' }
];
const VERIFY_CLAIM = /(?<![\p{L}])(?:doğruladım|kontrol ettim|teyit ettim)(?![\p{L}])/u;

/** Removes text that is quoted rather than asserted: code, quotes and block quotes. */
function assertedText(answer: string): string {
  return answer
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"\n]{0,400}"|“[^”\n]{0,400}”|«[^»\n]{0,400}»/g, ' ')
    .split('\n').filter((line) => !/^\s*>/.test(line)).join('\n')
    .toLocaleLowerCase('tr-TR');
}

export type UnbackedClaim = { readonly category: string; readonly action: string; readonly phrase: string; readonly failed: boolean };

/** Actual verified stage receipts, not a generic successful tool or dispatch response.
 * An existing PR/merge and a recovered prior commit are observations, not new writes.
 * A live observation must follow a matching new dispatch of the same repo and SHA.
 */
function githubClaimStages(receipts: readonly GitHubReceipt[]): ReadonlySet<string> {
  const stages = new Set<string>();
  const dispatches = new Set<string>();
  for (const receipt of receipts) {
    const sha = receipt.commitSha;
    const key = receipt.repository && sha && /^[a-f0-9]{40}$/i.test(sha) ? receipt.repository.toLowerCase() + '@' + sha.toLowerCase() : null;
    if (receipt.kind === 'dispatch' && key && !receipt.existing && !receipt.resumed) dispatches.add(key);
    if (receipt.liveVerified === true && key && dispatches.has(key)) stages.add('publish');
    if (receipt.existing || receipt.resumed || !receipt.repository) continue;
    if (receipt.kind === 'file' && key && receipt.blobSha && /^[a-f0-9]{40}$/i.test(receipt.blobSha)) stages.add('commit');
    if (receipt.kind === 'pull' && Number.isSafeInteger(receipt.number) && receipt.number! > 0) stages.add('pull');
    if (receipt.kind === 'merge' && key && Number.isSafeInteger(receipt.number) && receipt.number! > 0) stages.add('merge');
  }
  return stages;
}

/** Every explicitly requested repository needs its own evidence. A successful
 * action in a different project cannot satisfy this task's completion gate.
 * Existing PR/merge receipts can establish state, but not a new action claim. */
export function githubTargetsHaveStage(receipts: readonly GitHubReceipt[], targets: readonly string[], kinds: readonly GitHubReceipt['kind'][]): boolean {
  const has = (rows: readonly GitHubReceipt[]) => rows.some(r => kinds.includes(r.kind) && Boolean(r.repository) &&
    (r.kind !== 'pull' && r.kind !== 'merge' || (Number.isSafeInteger(r.number) && r.number! > 0)) &&
    (r.kind !== 'merge' || Boolean(r.commitSha && /^[a-f0-9]{40}$/i.test(r.commitSha))));
  const unique = [...new Set(targets.map(x=>x.toLowerCase()))];
  return unique.length ? unique.every(repo=>has(receipts.filter(r=>r.repository?.toLowerCase()===repo))) : has(receipts);
}

function githubClaimStage(phrase: string): string {
  if (phrase.startsWith('commit')) return 'commit';
  if (phrase.startsWith('pr ') || phrase.startsWith('pull request')) return 'pull';
  if (phrase.startsWith('merge') || phrase === 'birleştirdim') return 'merge';
  return 'publish';
}

/** Claims in the answer that no successful operation evidence backs in this turn. */
export function unbackedClaims(answer: unknown, tools: readonly ToolOutcome[], githubReceipts: readonly GitHubReceipt[] = [], githubTargets: readonly string[] = []): UnbackedClaim[] {
  if (typeof answer !== 'string' || !answer.trim()) return [];
  const text = assertedText(answer.slice(0, 40_000));
  const out: UnbackedClaim[] = [];
  for (const category of CATEGORIES) {
    const matches = [...text.matchAll(new RegExp(category.claim, 'gu'))].filter(m => {
      const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 22);
      return !/^\s*m[iıuü](?!\p{L})/u.test(tail);
    });
    if (!matches.length) continue;
    const matching = tools.filter((t) => category.tools(t.name));
    const last = matching.at(-1);
    if (category.id === 'github') {
      const targets = [...new Set(githubTargets.map(repo=>repo.toLowerCase()))];
      const proven = targets.length ? targets.map(repo=>githubClaimStages(githubReceipts.filter(r=>r.repository?.toLowerCase()===repo))) : [githubClaimStages(githubReceipts)];
      const reported = new Set<string>();
      for (const match of matches) {
        const stage = githubClaimStage(match[0]);
        if (reported.has(stage)) continue;
        reported.add(stage);
        if (!proven.every(stages=>stages.has(stage))) out.push({ category: category.id, action: category.action, phrase: match[0], failed: matching.length > 0 });
      }
      continue;
    }
    if (category.id === 'browser_action') {
      // A click is not proof of typing, nor is typing proof of a click.
      // Keep distinct action kinds since the last ambiguous or failed browse.
      // An unsuccessful later attempt must not inherit an older success.
      const proven = new Set<string>();
      for (const outcome of matching) {
        if (!outcome.ok || !outcome.browserActions?.length) {
          proven.clear();
          continue;
        }
        for (const action of outcome.browserActions) proven.add(action);
      }
      const reported = new Set<string>();
      for (const match of matches) {
        const kind = match[0].includes('tıkladım') ? 'click' : 'type';
        if (reported.has(kind)) continue;
        reported.add(kind);
        if (!proven.has(kind)) out.push({ category: category.id, action: category.action, phrase: match[0], failed: matching.length > 0 });
      }
      continue;
    }
    if (last?.ok) continue;
    out.push({ category: category.id, action: category.action, phrase: matches[0]![0], failed: matching.length > 0 });
  }
  // Mutating a record, generating an image or dispatching a release is not
  // independent readback. Keep this conservative read-evidence check separate
  // from stage-specific proof; a read call still does not prove every assertion.
  const verify = [...text.matchAll(new RegExp(VERIFY_CLAIM,'gu'))].find(m=>!/^\s*m[iıuü](?!\p{L})/u.test(text.slice(m.index+m[0].length)));
  const readTools = new Set(['memory_search','rule_list','schedule_list','web_search','web_page_read','web_page_render','wikipedia_lookup','news_search','exchange_rates','research_run','github_inspect','github_read_file','test_read_result','runtime_status','localhost_list']);
  const readback = tools.some((t)=>t.ok&&readTools.has(t.name)) || githubReceipts.some(r=>r.liveVerified===true||r.kind==='checks'&&r.checksGreen===true);
  if (verify && !readback) out.push({ category: 'verify', action: 'doğrulama', phrase: verify[0], failed: tools.length > 0 });
  return out;
}

/** One short correction for the owner, or null when every claim is backed. */
export function claimCorrection(answer: unknown, tools: readonly ToolOutcome[], githubReceipts: readonly GitHubReceipt[] = [], githubTargets: readonly string[] = []): string | null {
  const claims = unbackedClaims(answer, tools, githubReceipts, githubTargets).slice(0, 3);
  if (!claims.length) return null;
  const lines = claims.map((c) => c.category === 'browser_action'
    ? `"${c.phrase}" ifadesi için tamamlanmış tarayıcı adımı doğrulanamadı. İşlemi tekrarlamadan önce sayfayı kontrol et.`
    : c.category === 'github'
    ? `"${c.phrase}" ifadesi için o işlem aşamasına ait doğrulanmış yeni kanıt yok; başarılı araç çağrısı veya yayın isteği tek başına yeterli değil.`
    : c.category === 'verify'
    ? `"${c.phrase}" ifadesi bu turda bağımsız okuma veya geri okuma kanıtıyla desteklenmiyor; bilgi doğrulanmış sayılmamalı.`
    : `"${c.phrase}" deniyor, ancak bu turda ${c.action} ${c.failed ? 'denendi ve başarısız oldu' : 'yapılmadı'}; işlem tamamlanmış sayılmamalı.`);
  return 'Doğrulama notu: ' + lines.join(' ');
}
