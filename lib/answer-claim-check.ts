// Last check on a finished answer: a first-person claim that an action was done ("kaydettim",
// "hatırlatıcı kurdum", "PR açtım", "gönderdim") must be backed by a tool call of that kind that
// succeeded in this same turn. The model sometimes writes the success sentence after a failed or
// missing call; the owner must never read an action as done when it was not. The answer itself is
// left as written and one short, plain Turkish correction is added below it.

export type ToolOutcome = { readonly name: string; readonly ok: boolean; readonly error?: string | null };
type Category = { readonly id: string; readonly action: string; readonly claim: RegExp; readonly tools: (name: string) => boolean };

// Patterns are matched on lower-cased Turkish text (tr locale), whole words only.
const CATEGORIES: readonly Category[] = [
  { id: 'memory_save', action: 'hafızaya kaydetme', claim: /(?<![\p{L}])(?:kaydettim|hafızama (?:ekledim|aldım|yazdım)|not(?:unu|larını|u)? (?:aldım|ettim)|belleğe (?:ekledim|kaydettim))(?![\p{L}])/u, tools: (n) => n === 'memory_save' || n === 'memory_consolidate' },
  { id: 'memory_forget', action: 'hafızadan silme', claim: /(?<![\p{L}])(?:hafızamdan (?:sildim|kaldırdım|çıkardım)|notu (?:sildim|kaldırdım)|(?:kaydı|kayıtları|notları) sildim)(?![\p{L}])/u, tools: (n) => n === 'memory_forget' },
  { id: 'rule', action: 'hatırlatıcı veya zamanlanmış görev oluşturma', claim: /(?<![\p{L}])(?:hatırlatıcı(?:yı)? (?:kurdum|oluşturdum|ayarladım|ekledim)|kural(?:ı)? (?:oluşturdum|ekledim|kurdum)|zamanladım|zamanlanmış görev(?:i)? (?:oluşturdum|ekledim))(?![\p{L}])/u, tools: (n) => n === 'rule_create' || n === 'rule_set_enabled' || n.startsWith('schedule') },
  { id: 'image', action: 'görsel üretme', claim: /(?<![\p{L}])(?:görsel(?:i)?|resm(?:i)?|resim) (?:oluşturdum|ürettim|çizdim|hazırladım)(?![\p{L}])/u, tools: (n) => n === 'image_generate' },
  { id: 'send', action: 'mesaj veya e-posta gönderme', claim: /(?<![\p{L}])(?:e-?posta(?:yı)?|mail(?:i)?|mesaj(?:ı)?) (?:gönderdim|ilettim|yolladım|attım)(?![\p{L}])/u, tools: (n) => /(?:^|_)send(?:_|$)|_reply$|_forward$/.test(n) },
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

/** Claims in the answer that no successful tool call of the same kind backs in this turn. */
export function unbackedClaims(answer: unknown, tools: readonly ToolOutcome[]): UnbackedClaim[] {
  if (typeof answer !== 'string' || !answer.trim()) return [];
  const text = assertedText(answer.slice(0, 40_000));
  const out: UnbackedClaim[] = [];
  for (const category of CATEGORIES) {
    const match = category.claim.exec(text);
    if (!match) continue;
    // A question ("kaydettim mi?") is not a claim.
    if (/^\s*m[iıuü]\b/u.test(text.slice(match.index + match[0].length, match.index + match[0].length + 4))) continue;
    const matching = tools.filter((t) => category.tools(t.name));
    if (matching.some((t) => t.ok)) continue;
    out.push({ category: category.id, action: category.action, phrase: match[0], failed: matching.length > 0 });
  }
  const verify = VERIFY_CLAIM.exec(text);
  if (verify && !tools.some((t) => t.ok)) out.push({ category: 'verify', action: 'doğrulama', phrase: verify[0], failed: tools.length > 0 });
  return out;
}

/** One short correction for the owner, or null when every claim is backed. */
export function claimCorrection(answer: unknown, tools: readonly ToolOutcome[]): string | null {
  const claims = unbackedClaims(answer, tools).slice(0, 3);
  if (!claims.length) return null;
  const lines = claims.map((c) => c.category === 'verify'
    ? `"${c.phrase}" ifadesi bu turda bir araç sonucuyla desteklenmiyor; bilgi doğrulanmış sayılmamalı.`
    : `"${c.phrase}" deniyor, ancak bu turda ${c.action} ${c.failed ? 'denendi ve başarısız oldu' : 'yapılmadı'}; işlem tamamlanmış sayılmamalı.`);
  return 'Doğrulama notu: ' + lines.join(' ');
}
