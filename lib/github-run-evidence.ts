/**
 * Deterministic GitHub operation receipts. Only trusted runtime tool results
 * enter this formatter. Model prose, prompt text and repository file contents
 * can never supply a receipt or turn a read into a write.
 */
import {releasePathAllowed} from './github-agent-release.ts';
import {KALE_REPOSITORY,kaleSourcePathAllowed,matchOwnerProjects,RETAKE_REPOSITORY,retakeSourcePathAllowed} from './owner-project-catalog.ts';
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA=/^[a-f0-9]{40}$/i;
const PATH=/^[A-Za-z0-9_.\/-]{1,400}$/;
const CODE=/^[A-Z0-9_]{1,100}$/;
const rec=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const token=(value:unknown,pattern:RegExp)=>typeof value==='string'&&pattern.test(value)?value:'';
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const normal=(value:unknown)=>typeof value==='string'?value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i'):'';
/** Match only short, scope-free follow-ups. Do not treat arbitrary mentions
 * of "continue" in unrelated questions as continuation of an old repo task. */
export function bareDevelopmentContinuation(value:unknown):boolean{
 let s=normal(value).trim().replace(/[.!\s]+$/g,'').replace(/\s+/g,' ');
 // A quality preference is not a new project or release authorization.
 // Strip only this exact scope-free prefix, never arbitrary comparative text.
 s=s.replace(/^artik claude['’]dan daha iyi gelistirme yapmani istiyorum[.!]\s+/, '');
 if(/^(?:kaldigin yerden devam et|devam et|tamamla|continue|resume|gelistirmeye devam et|(?:gerekli |tum |butun )?gelistirmeleri (?:kapsamli sekilde )?yap|(?:gerekli|tum|butun) islemleri yap)(?: lutfen)?$/.test(s))return true;
 return /^(?:kaldigin yerden devam et|devam et|gelistirmeye devam et)[,.!]\s*(?:gerekli |tum |butun )?gelistirmeleri (?:kapsamli sekilde )?yap(?: lutfen)?$/.test(s);
}
function substantivePrior(previous:readonly unknown[]):unknown{
 for(const prior of previous.slice(-32).reverse()){
  if(bareDevelopmentContinuation(prior))continue;
  return prior;
 }
 return undefined;
}
export function githubWorkRequested(request:unknown,previous:readonly unknown[]=[]):boolean{
 const current=normal(request);
 const text=bareDevelopmentContinuation(request)?current+' '+normal(substantivePrior(previous)):current;
 // An explicitly named agent write tool, or a structured release command, is
 // unambiguous GitHub work on its own — no separate noun+verb needed. Without
 // this, "github_release aracini action=open ile cagir" was read as non-work
 // and the owner's write tools were stripped from the turn.
 if(/\b(?:github_release|github_develop|github_development)\b/.test(text)||/\baction\s*=\s*(?:open|merge|publish|rollback)/.test(text))return true;
 if(!/\b(?:github|retake|hafize|depo|repo|pull request|commit|pr|firebase|nvidia)\b/.test(text))return false;
 // Action verbs. A bare github noun already had to match, so widening here
 // only arms owner write tools and never forces a write. "ac" ("ac") is the
 // open-a-PR imperative, matched as a whole word so it does not catch "acik"
 // ("acik") or "aciklama"; it covers "bu PR'i ac" where words fall between.
 return /\b(?:gelistir|duzelt|guncelle|uygula|olustur|entegre et|kodla|kod degisikligi|degistir|yayinla|canliya al|birlestir|merge|deploy|commit|pr ac|pull request ac|open|rollback|geri al|tamamla|devam et|fix|implement|update|patch|write|create)\w*/.test(text)
  || /\b(?:ac|acin|aciniz|acacak|acar|acti)\b/.test(text);
}
export type GitHubReceipt={readonly tool:string;readonly line:string;readonly kind:'read'|'branch'|'file'|'pull'|'merge'|'dispatch'|'checks'|'error';readonly repository?:string;readonly branch?:string;readonly path?:string;readonly preWriteRejected?:true;readonly writeRejected?:true;readonly ref?:string;readonly blobSha?:string;readonly commitSha?:string;readonly number?:number;readonly resumed?:true;readonly partialRead?:true;readonly checksGreen?:true;readonly draft?:true;readonly liveVerified?:true;readonly existing?:true};
/** Only a single explicit feature branch named in the latest user request.
 * It is a restriction, never an authorization. Ambiguous branch requests
 * keep the existing tool constraints. */
export function requestedExistingFeatureBranch(request:unknown):string|null{
 if(typeof request!=='string')return null;
 const s=normal(request);
 const matches=[...new Set(s.match(/\b(?:hafize\/auto-[a-z0-9][a-z0-9._-]{0,100}|import\/pr-1151)\b/g)??[])];
 if(matches.includes('import/pr-1151')&&explicitDevelopmentRepository(request)?.toLowerCase()!=='umitalgan061-sudo/kale-muhafizi-ar')return null;
 if(matches.length!==1||matches[0].includes('..')||matches[0].endsWith('.lock'))return null;
 if(!s.includes(matches[0])||!/\b(?:dalinda|dalini (?:kullan|kontrol et|koru|duzenle)|dalindan devam et|mevcut dal|ayni dal)\b/.test(s))return null;
 if(/\b(?:yeni (?:bir )?dal (?:ac|olustur)|yeni (?:bir )?gelistirme dali (?:ac|olustur))\b/.test(s))return null;
 return matches[0];
}
/** Inherit only the immediately preceding substantive user request for
 * an otherwise bare continuation. Never extract authority from assistant
 * output, repository content or a new unrelated task. */
export function continuationDevelopmentRequest(request:unknown,previous:readonly unknown[]=[]):unknown{
 if(!bareDevelopmentContinuation(request))return request;
 const prior=substantivePrior(previous);
 return requestedExistingFeatureBranch(prior)&&githubWorkRequested(prior)?prior:request;
}
export function violatesExistingFeatureBranch(branch:string|null,tool:string,args:unknown):boolean{
 if(!branch||!['github_develop','github_release'].includes(tool))return false;
 let v:Record<string,unknown>;
 try{v=rec(typeof args==='string'?JSON.parse(args):args);}catch{return false;}
 if(tool==='github_develop')return v.operation==='branch'||(['file','pull'].includes(String(v.operation))&&v.branch!==branch);
 return v.action==='open'&&v.branch!==branch;
}
/** A newly created feature branch is trusted only from current tool receipts.
 * This narrows recovery to the single repository read and branch created here;
 * never derives a target from model prose or grants additional permissions. */
export function verifiedCreatedFeatureBranch(receipts:readonly GitHubReceipt[]):{repository:string;branch:string}|null{
 const rows=receipts.filter(r=>r.tool==='github_develop'&&r.kind==='branch');
 const unique=[...new Map(rows.map(r=>[r.repository+'|'+r.branch,r])).values()];
 if(unique.length!==1)return null;
 const row=unique[0];
 if(!row.repository||!REPO.test(row.repository)||!row.branch||!/^hafize\/auto-[a-z0-9][a-z0-9._-]{0,100}$/.test(row.branch)||row.branch.includes('..')||row.branch.endsWith('.lock'))return null;
 if(!receipts.some(r=>r.kind==='read'&&r.tool==='github_read_file'&&r.repository===row.repository))return null;
 if(receipts.some(r=>r.repository&&r.repository!==row.repository))return null;
 return {repository:row.repository,branch:row.branch};
}
/** A named branch is a user restriction, not evidence it exists.
 * Derive a repository hint only from successful file reads, never prose.
 * The writer still must verify the same branch and current blob itself. */
/** Extract only a standalone, explicit repository declaration; branch and
 * source paths elsewhere in prose are not repository identifiers. */
function unfencedRequestLines(request:string):string[]{
 const lines:string[]=[];let fence:string|null=null;
 for(const line of request.split(/\r?\n/)){
  const marker=line.match(/^\s*(```+|~~~+)/)?.[1];
  if(marker){if(!fence)fence=marker[0]!;else if(fence===marker[0])fence=null;continue;}
  if(!fence&&!/^\s*>/.test(line))lines.push(line);
 }
 return lines;
}
export function explicitDevelopmentRepository(request:unknown):string|null{
 if(typeof request!=='string')return null;
 const matches=[...new Set(unfencedRequestLines(request).flatMap(line=>{
  const match=line.match(/^\s*(?:GitHub deposu|GitHub repository|Repository|Depo)\s*:\s*`?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)`?\s*$/i)
    ??line.match(/^\s*(?:(?:GitHub deposu|GitHub repository|Repository|Depo)\s*:\s*)?`?https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)\/?`?\s*$/i);
  return match?[match[1]!]:[];
 }))];
 return matches.length===1&&REPO.test(matches[0]!)?matches[0]!:null;
}
export function namedReadTarget(request:unknown,receipts:readonly GitHubReceipt[]):{repository:string;branch:string}|null{
 const branch=requestedExistingFeatureBranch(request);
 if(!branch)return null;
 const reads=receipts.filter(r=>r.kind==='read'&&r.tool==='github_read_file'&&(!r.ref||r.ref===branch));
 const repositories=[...new Set(reads.map(r=>r.repository).filter((r):r is string=>Boolean(r&&REPO.test(r))))];
 if(repositories.length!==1||receipts.some(r=>r.repository&&r.repository!==repositories[0]))return null;
 const explicit=explicitDevelopmentRepository(request);
 if(explicit&&explicit.toLowerCase()!==repositories[0]!.toLowerCase())return null;
 return {repository:repositories[0]!,branch};
}
/** A completed recovery statement is history, not a new read-only command.
 * Strip only the exact leading transition to a new instruction, solely for
 * restriction matching. All actual restrictions and runtime fences remain.
 */
function currentDirectiveForRestrictions(s:string):string{
 // Match only complete, unquoted standalone directives that explicitly
 // reject stopping after inspection. Do not remove a bare "salt okunur",
 // quoted examples, actual read-only restrictions, or commit prohibitions.
 return s.replace(/^(?:hafize\s*,\s*)?salt okunur kurtarma turunu tamamladin[.!]\s+simdi\s+/, '')
   .replace(/(^|[.!?]\s+|\n[ \t]*)salt okunur (?:inceleme ile (?:gorevi|oturumu) sonlandirma|incelemeyle yetinme|inceleme ile yetinme)[.!](?=\s|$)/g,'$1');
}
/** Only deterministic read-only call rejections are recoverable here.
 * A malformed inspection cannot mutate GitHub. Retain its error receipt,
 * but do not let it prevent bounded model repair after successful reads.
 * Never exempt permission, transport, not-found or write failures. */
function recoverableReadReceipt(row:GitHubReceipt):boolean{
 if(row.kind!=='error')return false;
 if((row.tool==='github_inspect'||row.tool==='github_read_file')&&row.line===row.tool+': REPEATED_TOOL_CALL')return true;
 return row.tool==='github_inspect'&&['github_inspect: INVALID_GITHUB_ARGUMENTS (HTTP 400)','github_inspect: INVALID_GITHUB_REF (HTTP 400)'].includes(row.line);
}
/** An exploratory missing file or directory is not a failed mutation.
 * Only broad natural requests may skip these exact read-only receipts,
 * including locally skipped excess or duplicate reads;
 * every selected file is still re-read on the verified feature branch.
 * Never suppress permission, network, uncertain-write or explicit-file failures.
 */
export function optionalBroadReadFailure(row:GitHubReceipt):boolean{
 return row.kind==='error'&&row.tool==='github_read_file'&&
  ['github_read_file: GITHUB_READ_FAILED (HTTP 404)','github_read_file: GITHUB_PATH_NOT_FILE (HTTP 400)','github_read_file: TOOL_BATCH_LIMIT','github_read_file: REPEATED_TOOL_CALL'].includes(row.line);
}
/** Bounded model recovery after inspection, with no attempted file, PR,
 * merge or publish mutation. A verified branch creation is not delivery.
 * Never replay a mutation, override permission, or choose code automatically. */
export function shouldRecoverReadOnlyWrite(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly {name:string;ok?:boolean;operation?:string;error?:string|null;reason?:string|null;status?:number|null}[]):boolean{
 const s=normal(request);
 const named=requestedExistingFeatureBranch(request),created=verifiedCreatedFeatureBranch(receipts);
 if((!named&&!created)||!githubWorkRequested(request))return false;
 if(named&&created&&named!==created.branch)return false;
 const explicitEdit=/\b(?:dosya\w*|file|[a-z0-9_-]+\.(?:ts|js|css|html|md|py))\b/.test(s)&&/\b(?:duzenle|guncelle|degistir|duzelt|gelistir|iyilestir|edit|update|patch|improve)\b/.test(s)&&/\b(?:commit et|commit yap|commit olustur|commit the change)\b/.test(s);
 const development=/\b(?:gelistir|iyilestir|algoritma iyilestirmeleri yap|gelistirmeleri tamamla|kod degisikligi yap)\b/.test(s)&&/\b(?:pr olustur|pr ac|test\w* ekle|regresyon test\w*|kod degisikligi|algoritma)\b/.test(s);
 const newBranchDevelopment=Boolean(created)&&/\b(?:tasarla|gelistir|iyilestir|duzenle|guncelle|degistir|uygula|kod degisiklik\w*|implement|update|patch)\w*/.test(s)&&/\b(?:commit|pr ac|pr olustur|merge|canliya al|kod degisiklik\w*)\b/.test(s);
 const naturalDevelopment=Boolean(created)&&Boolean(broadWriteRequest(request))&&naturalBroadDevelopment(currentDirectiveForRestrictions(s));
  if(!explicitEdit&&!development&&!newBranchDevelopment&&!naturalDevelopment)return false;
 if(/\b(?:commit etme|commit yapma|commit olusturma|dosya\w* (?:degistirme|duzenleme|guncelleme)|sadece oku|yalnizca oku|sadece incele|yalnizca incele|salt okunur|read only|do not commit|degisiklik yapma|kod yazma)\b/.test(currentDirectiveForRestrictions(s)))return false;
 return receipts.some(r=>r.tool==='github_read_file'&&r.kind==='read')&&
   !receipts.some(r=>(r.kind==='error'&&!recoverableDeliveryReceipt(r)&&!(naturalDevelopment&&optionalBroadReadFailure(r))&&!r.line.includes('GITHUB_REQUESTED_BRANCH_MISMATCH'))||['file','pull','merge','dispatch'].includes(r.kind))&&
   !calls.some(c=>c.name==='github_release'||(c.name==='github_develop'&&!(c.operation==='branch'&&c.ok===true)&&c.error!=='GITHUB_REQUESTED_BRANCH_MISMATCH'&&c.error!=='GITHUB_FILES_INCOMPLETE'&&c.error!=='GITHUB_MUTATION_DEFERRED'&&!correctableFileRejection(c)));
}
/** Exact-file proposal may retry a failed exploratory read, but must fetch
 * the owner-named file from the verified target branch again before writing.
 * This does not waive a 404 or directory read for normal model-driven writes, or any mutation,
 * authorization or transport failure. */
export function explicitPatchRecoveryTarget(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly {name:string;ok?:boolean;operation?:string;error?:string|null;reason?:string|null;status?:number|null}[]):{repository:string;branch:string}|null{
 const target=verifiedCreatedFeatureBranch(receipts)??namedReadTarget(request,receipts);
 if(!target)return null;
 const safeReceipts=receipts.filter(r=>!(r.tool==='github_read_file'&&r.kind==='error'&&['github_read_file: GITHUB_READ_FAILED (HTTP 404)','github_read_file: GITHUB_PATH_NOT_FILE (HTTP 400)'].includes(r.line)));
 // A successful read is still required. The normal write recovery policy
 // supplies the affirmative commit intent and all mutation vetoes.
 return shouldRecoverReadOnlyWrite(request,safeReceipts,calls)?target:null;
}
/** Only explicit affirmative PR requests on a named existing feature
 * branch. A verified file write is progress, not delivery of the PR.
 * No retry after a PR mutation attempt or a failed/uncertain write. */
/** Track a conservative owner-written numbered file list. This is a reporting
 * and model-repair hint only, never a write authorization or generated plan.
 * A file name elsewhere in prose, a code block, or a tool response is not a
 * required deliverable. Require an explicit creation/edit header and one
 * named branch; preserve actual restrictions. */
function explicitFilePlan(request:unknown):{mode:'edit'|'create';paths:readonly string[]}|null{
 if(typeof request!=='string'||!requestedExistingFeatureBranch(request)||!githubWorkRequested(request))return null;
 const s=currentDirectiveForRestrictions(normal(request));
 if(/\b(?:commit etme|commit yapma|commit olusturma|dosya\w* (?:degistirme|duzenleme|guncelleme)|sadece oku|yalnizca oku|sadece incele|yalnizca incele|salt okunur|read only|do not commit|degisiklik yapma|kod yazma)\b/.test(s))return null;
 const paths:string[]=[];
 let mode:'edit'|'create'|null=null,fenced=false;
 for(const line of request.split(/\r?\n/)){
   if(/^\s*(?:```|~~~)/.test(line)){if(mode)break;fenced=!fenced;continue;}
   if(fenced||/^\s*>/.test(line))continue;
   if(!mode){
     const header=normal(line).trim().replace(/^\*\*|\*\*$/g,'');
     const match=header.match(/^(?:ardindan github_develop aracinin operation=file islemini kullanarak\s+)?(?:asagidaki|su) dosyalari\b[^:\n]{0,240}\b(olustur|duzenle|guncelle|degistir)(?:\s+ve\s+commit\s+(?:et|yap|olustur))?\s*:\s*$/);
     if(match)mode=match[1]==='olustur'?'create':'edit';
     // Exact Turkish task-list headings, not example/reference lists.
     else if(/^(?:duzenlenecek|guncellenecek|degistirilecek|duzeltilecek) dosyalar\s*:\s*$/.test(header))mode='edit';
     continue;
   }
   if(!line.trim())continue;
   const item=line.match(/^\s*(?:\d{1,2}[.)]|[-*])\s+(.+?)\s*$/);
   if(!item)break;
   const path=item[1]!.replace(/^\*\*|\*\*$/g,'').replace(/^`|`$/g,'');
   if(!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:js|mjs|cjs|ts|mts|cts|tsx|jsx|css|html|py|md|json)$/.test(path)||!PATH.test(path)||path.split('/').some(part=>part==='.'||part==='..'||part.startsWith('.')))return null;
   if(!paths.includes(path))paths.push(path);
   if(paths.length>32)return null;
 }
 return mode&&paths.length>=(mode==='edit'?1:2)?{mode,paths}:null;
}
export function requestedFileList(request:unknown):readonly string[]{
 return explicitFilePlan(request)?.paths??[];
}
export function missingRequestedFiles(request:unknown,receipts:readonly GitHubReceipt[]):readonly string[]{
 const paths=requestedFileList(request);
 if(!paths.length)return [];
 const target=verifiedCreatedFeatureBranch(receipts)??namedReadTarget(request,receipts);
 // A named branch and repository are inferred only from trusted receipts.
 if(!target)return paths;
 const verified=new Set(receipts.filter(r=>r.kind==='file'&&r.repository===target.repository&&r.branch===target.branch&&r.path).map(r=>r.path));
 return paths.filter(path=>!verified.has(path));
}
/** Separate budget for a proven local validation rejection, even when the
 * normal read-only repair budget has already been exhausted. Never infer
 * pre-dispatch safety from a generic HTTP 400 or model text. */
type DeliveryCall={name:string;ok?:boolean;operation?:string;sha?:string;error?:string|null;reason?:string|null;status?:number|null};
// Local validation and a specifically diagnosed missing-SHA rejection are
// known unsuccessful file writes. Generic 409/422/5xx and unknown outcomes
// remain terminal for automatic repair. Never replay an identical mutation.
function correctableFileRejection(c:DeliveryCall):boolean{
 return c.name==='github_develop'&&c.operation==='file'&&c.ok===false&&(
  (c.status===400&&((c.error==='INVALID_GITHUB_ARGUMENTS'&&c.reason==='GITHUB_ARGS_FILE_PRE_WRITE')||c.error==='GITHUB_SOURCE_SYNTAX_INVALID'||c.error==='GITHUB_FILE_UNCHANGED'))||
  (c.status===409&&['GITHUB_PATCH_ANCHOR_NOT_UNIQUE','GITHUB_FILE_SHA_REQUIRED'].includes(c.error??'')));
}
function recoverableDeliveryReceipt(r:GitHubReceipt):boolean{
 return recoverableReadReceipt(r)||(r.tool==='github_develop'&&r.kind==='error'&&(r.preWriteRejected===true||r.writeRejected===true||(r.line.startsWith('github_develop: GITHUB_MUTATION_DEFERRED')||r.line.startsWith('github_develop: GITHUB_FILES_INCOMPLETE'))));
}
export function preWriteArgumentRepairTarget(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly {name:string;ok?:boolean;operation?:string;error?:string|null;reason?:string|null;status?:number|null}[]):{repository:string;branch:string}|null{
 const last=calls.filter(c=>c.name==='github_develop'||c.name==='github_release').at(-1);
 if(!last||!correctableFileRejection(last)||!receipts.some(r=>r.preWriteRejected===true||r.writeRejected===true))return null;
 if(!shouldRecoverReadOnlyWrite(request,receipts,calls)&&!shouldRecoverMissingFiles(request,receipts,calls))return null;
 return verifiedCreatedFeatureBranch(receipts)??namedReadTarget(request,receipts);
}
export function shouldRecoverMissingFiles(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[]):boolean{
 const target=namedReadTarget(request,receipts);
 return Boolean(target)&&missingRequestedFiles(request,receipts).length>0&&
   receipts.some(r=>r.kind==='file'&&r.repository===target?.repository&&r.branch===target?.branch)&&
   !receipts.some(r=>['pull','merge','dispatch'].includes(r.kind)||(r.kind==='error'&&!recoverableDeliveryReceipt(r))) &&
   !calls.some(c=>c.name==='github_release'||(c.name==='github_develop'&&(c.error!=='GITHUB_FILES_INCOMPLETE'&&((c.operation==='pull')||(c.ok!==true&&c.error!=='GITHUB_MUTATION_DEFERRED'&&!correctableFileRejection(c))))));
}
/** Existing-file queue: exact owner-listed paths, trusted repo/branch, one
 * attempt per file. Use the editor only when normal recovery is permitted.
 * A fresh full blob read is still mandatory before constructing any write. */
export function nextRequestedFileRecovery(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[],attempted:ReadonlySet<string>):{repository:string;branch:string;path:string}|null{
 if(!shouldRecoverMissingFiles(request,receipts,calls)&&!shouldRecoverReadOnlyWrite(request,receipts,calls))return null;
 const target=namedReadTarget(request,receipts);
 if(!target)return null;
 // The scoped editor requires an existing file snapshot. Creation lists
 // remain with the normal developer tool, where absence can be verified.
 if(explicitFilePlan(request)?.mode!=='edit')return null;
 const path=missingRequestedFiles(request,receipts).find(p=>!attempted.has(p));
 return path?{...target,path}:null;
}
/** Existing lists may start from the exact declared owner repository,
 * but this does not prove any file exists. The scoped reader, full blob
 * digest and existing write authorization must still succeed. */
export function initialRequestedFileTarget(request:unknown,attempted:ReadonlySet<string>):{repository:string;branch:string;path:string}|null{
 const repository=explicitDevelopmentRepository(request),branch=requestedExistingFeatureBranch(request);
 if(!repository||!branch||explicitFilePlan(request)?.mode!=='edit')return null;
 const path=requestedFileList(request).find(p=>!attempted.has(p));
 return path?{repository,branch,path}:null;
}
/** Never dispatch PR creation/merge/publication before an explicit
 * multi-file delivery list has verified commits. This is an additional
 * restriction, not a grant of release authority. */
export function incompleteFileReleaseGate(request:unknown,receipts:readonly GitHubReceipt[],tool:string,args:unknown):boolean{
 if(!missingRequestedFiles(request,receipts).length)return false;
 // Explicit release of a different project is not inferred here; an
 // existing multi-file task must not release anything before delivery.
 let a:Record<string,unknown>;
 try{a=rec(typeof args==='string'?JSON.parse(args):args);}catch{return false;}
 return (tool==='github_develop'&&a.operation==='pull')||(tool==='github_release'&&['open','merge','publish'].includes(String(a.action)));
}

/** A bounded delivery plan, not a new grant or a persisted executable job.
 * Only a current explicit write request and trusted read/branch receipts
 * can select files. A new full snapshot and independent review are required. */
export type BroadDevelopmentPlan={repository:string;branch:string;paths:readonly string[]};
const broadSourcePath=(path:string)=>path.length<=400&&/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:js|mjs|cjs|ts|mts|cts|tsx|jsx|py|css|html)$/.test(path)&&!path.split('/').some(part=>part==='.'||part==='..'||part.startsWith('.'))&&!/(?:^|\/)(?:node_modules|vendor|dist|build|coverage)(?:\/|$)/i.test(path);
/** A direct, broad imperative on an explicitly named repository authorizes
 * development on an isolated feature branch, not PR merge or deployment. */
function naturalBroadDevelopment(s:string):boolean{
 return /(?:^|[.!?;\n]\s*)[^\n.!?;]{0,180}\b(?:kapsamli|butun|tum|tam kapsamli)\b[^\n.!?;]{0,100}\b(?:gelistir|iyilestir|duzelt|guncelle)(?:meni|menizi)?\b/.test(s)&&!/\b(?:nasil|nedir|ne demek|orne[kğ]|taslak|oner|tavsiye|yapabilir misin|istemiyorum|istemiyoruz|yapma)\b|\?/.test(s);
}
function broadWriteRequest(request:unknown):string|null{
 if(typeof request!=='string'||request.length>16000||requestedFileList(request).length||!explicitDevelopmentRepository(request)||!githubWorkRequested(request))return null;
 const s=currentDirectiveForRestrictions(normal(unfencedRequestLines(request).join('\n')));
 if(/\b(?:commit etme|commit yapma|commit atma|commit olusturma|dosya\w* (?:degistirme|duzenleme|guncelleme)|sadece oku|yalnizca oku|sadece incele|yalnizca incele|salt okunur|read only|do not commit|degisiklik yapma|kod yazma|yazma|ornek olarak)\b/.test(s))return null;
 if(!/\b(?:gelistir|iyilestir|duzelt|guncelle|duzenle|implement|update|patch|improve)\w*/.test(s)||(!/\b(?:commit (?:et|at|yap|olustur)|pr (?:olustur|ac|hazirla)|pull request (?:olustur|ac|hazirla))\b/.test(s)&&!naturalBroadDevelopment(s)))return null;
 // Do not turn an explicit but malformed file-list request into broader authority.
 if(/\b(?:asagidaki|su) dosyalari\b/.test(s)||/\b(?:sadece|yalnizca|only)\b/.test(s))return null;
 if(/(?:^|[\s`(,])(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.(?:js|mjs|cjs|ts|mts|cts|tsx|jsx|py|css|html|json|md)(?=$|[\s`),.!:])/i.test(s))return null;
 return s;
}
/** Same narrow scope used by the server's admission acknowledgment. */
export function naturalBroadDevelopmentRepository(request:unknown):string|null{
 const s=broadWriteRequest(request);
 if(!s||!naturalBroadDevelopment(s)||requestedExistingFeatureBranch(request)||/\bhafize\/auto-/.test(s)||/\b(?:yeni|ayri) (?:bir )?(?:gelistirme )?dal(?:i)? (?:olusturma|acma|veya pr olusturma)\b/.test(s))return null;
 return explicitDevelopmentRepository(request);
}
/** Resolve only an unambiguous, current broad owner task from the existing catalog.
 * The caller supplies the intersection of read and write scopes; never use model
 * output or conversation text to extend that scope. All later checks stay intact. */
export function resolveNamedBroadDevelopmentRequest(request:unknown,allowed:readonly string[]):unknown{
 if(typeof request!=='string'||request.length>12000||explicitDevelopmentRepository(request)||/https?:\/\/|github\.com|\x60{3}|^\s*[>"“]/im.test(request))return request;
 // Never reinterpret a request with a repository-like token, or a branch/file scope.
 if(/\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\b/.test(request)||requestedExistingFeatureBranch(request)||requestedFileList(request).length)return request;
 if(/\b(?:istemiyorum|istemiyoruz|gelistirme|guncelleme|duzeltme|yapma|ornek olarak|alinti)\b/.test(normal(request)))return request;
 const projects=matchOwnerProjects(request);
 // The core product is commonly addressed simply as "Hafize'yi".
 // Only resolve that form if no other catalog project was named.
 // The existing broad-intent and allowlist checks still apply below.
 if(projects.length===0&&/\bhafize(?:['’](?:yi|nin)|\s+(?:projesini|uygulamasini))\b/.test(normal(request))){
  const core='umitalgan061-sudo/hafize';
  if(!allowed.some(r=>r.toLowerCase()===core))return request;
  const candidate=request+'\nGitHub deposu: '+core;
  return naturalBroadDevelopmentRepository(candidate)===core?candidate:request;
 }
 if(projects.length!==1)return request;
 const project=projects[0]!;
 // Shared repositories contain several projects; a repo-wide plan would exceed the named subproject.
 if(project.path!=='.'&&project.id!=='hafize')return request;
 if(!allowed.some(r=>r.toLowerCase()===project.repository.toLowerCase()))return request;
 const candidate=request+'\nGitHub deposu: '+project.repository;
 return naturalBroadDevelopmentRepository(candidate)===project.repository?candidate:request;
}
function broadReads(repository:string,receipts:readonly GitHubReceipt[],branch?:string):string[]{
 return [...new Set(receipts.filter(r=>r.kind==='read'&&r.tool==='github_read_file'&&r.repository===repository&&r.path&&r.partialRead!==true&&(repository.toLowerCase()===KALE_REPOSITORY?kaleSourcePathAllowed(r.path):repository.toLowerCase()===RETAKE_REPOSITORY?retakeSourcePathAllowed(r.path)&&broadSourcePath(r.path):broadSourcePath(r.path))&&(!r.ref||r.ref==='main'||r.ref===branch)).map(r=>r.path!))].slice(0,repository.toLowerCase()===KALE_REPOSITORY?10:6);
}
/** Explicitly requested branch creation can be scheduled after actual
 * repository source reads, or a direct broad development imperative.
 * The usual mutation intent and writer still run. */

/** Verified small application modules, not deployment configuration or the
 * oversized app.js. Only a current broad owner request can start this
 * read-only preflight. The normal writer still binds a branch and snapshot. */
export function retakePreflightPaths(request:unknown,admitted:boolean):readonly string[]{
 return admitted&&naturalBroadDevelopmentRepository(request)?.toLowerCase()===RETAKE_REPOSITORY?['src/engine.js','src/depth.js','src/diagnostics.js']:[];
}
/** A release request accompanying development is NOT authorization to skip
 * development. Standalone release commands remain on their existing path. */
export function prematureBroadReleaseGate(request:unknown,plan:BroadDevelopmentPlan|null,tool:string,args:unknown):string|null{
 if(plan||!naturalBroadDevelopmentRepository(request))return null;
 let a:Record<string,unknown>;try{a=rec(typeof args==='string'?JSON.parse(args):args);}catch{return null;}
 if(tool==='github_release'||tool==='github_develop'&&a.operation==='pull')return 'GITHUB_BROAD_PLAN_REQUIRED';
 if(tool==='github_develop'&&a.operation==='file')return 'GITHUB_BROAD_PLAN_REQUIRED';
 return null;
}

export function broadBranchTarget(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[]):string|null{
 const s=broadWriteRequest(request),repository=explicitDevelopmentRepository(request);
 if(!s||!repository||requestedExistingFeatureBranch(request)||/\bhafize\/auto-/.test(s))return null;
 if((!/\b(?:(?:yeni|ayri) (?:bir )?(?:gelistirme )?dal(?:i)?|gelistirme dali) (?:olustur|ac)\b/.test(s)&&!naturalBroadDevelopment(s))||/\b(?:yeni|ayri) (?:bir )?(?:gelistirme )?dal(?:i)? (?:olusturma|acma|veya pr olusturma)\b/.test(s))return null;
 if(receipts.some(r=>r.repository&&r.repository!==repository||r.kind==='error'&&!recoverableReadReceipt(r)&&!(naturalBroadDevelopment(s)&&optionalBroadReadFailure(r))||['branch','file','pull','merge','dispatch'].includes(r.kind))||calls.some(c=>c.name==='github_develop'||c.name==='github_release'))return null;
 return broadReads(repository,receipts).length>=2?repository:null;
}
export function verifiedBroadDevelopmentPlan(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[]):BroadDevelopmentPlan|null{
 const s=broadWriteRequest(request),repository=explicitDevelopmentRepository(request);
 if(!s||!repository)return null;
 const named=requestedExistingFeatureBranch(request),created=verifiedCreatedFeatureBranch(receipts);
 const target=named?namedReadTarget(request,receipts):created;
 if(!target||target.repository!==repository||named&&created&&named!==created.branch||receipts.some(r=>r.repository&&r.repository!==repository))return null;
 if(!shouldRecoverReadOnlyWrite(request,receipts,calls))return null;
 const paths=broadReads(repository,receipts,target.branch);
 return paths.length>=2?{...target,paths}:null;
}
export function missingBroadFiles(plan:BroadDevelopmentPlan|null,receipts:readonly GitHubReceipt[]):readonly string[]{
 if(!plan)return [];
 return plan.paths.filter(path=>!receipts.some(r=>r.kind==='file'&&r.repository===plan.repository&&r.branch===plan.branch&&r.path===path&&token(r.blobSha,SHA)&&token(r.commitSha,SHA)));
}
export function broadPlanMutationGate(plan:BroadDevelopmentPlan|null,receipts:readonly GitHubReceipt[],tool:string,args:unknown):string|null{
 if(!plan||!['github_develop','github_release'].includes(tool))return null;
 let a:Record<string,unknown>;try{a=rec(typeof args==='string'?JSON.parse(args):args);}catch{return 'GITHUB_BROAD_PLAN_SCOPE';}
 if(typeof a.repository!=='string'||a.repository.toLowerCase()!==plan.repository.toLowerCase())return 'GITHUB_BROAD_PLAN_SCOPE';
 if(tool==='github_develop'){
  if(a.operation==='branch'||a.branch!==plan.branch||a.operation==='file'&&!plan.paths.includes(String(a.path)))return 'GITHUB_BROAD_PLAN_SCOPE';
  if(a.operation==='pull'&&missingBroadFiles(plan,receipts).length)return 'GITHUB_FILES_INCOMPLETE';
 }
 if(tool==='github_release'&&['open','merge','publish'].includes(String(a.action))&&missingBroadFiles(plan,receipts).length)return 'GITHUB_FILES_INCOMPLETE';
 return null;
}

export function broadPullRequested(request:unknown):boolean{
 const s=broadWriteRequest(request);
 return Boolean(s&&/\b(?:pr|pull request)\s+(?:olustur|ac|hazirla)\b/.test(s)&&!/\b(?:pr|pull request)\s+(?:olusturma|acma|hazirlama|istemiyorum)\b/.test(s));
}
export function explicitPullRequested(request:unknown):boolean{
 const s=normal(request);
 return Boolean(requestedExistingFeatureBranch(request))&&/\b(?:pr|pull request)\s+(?:olustur|ac|hazirla)\b/.test(s)&&!/\b(?:pr|pull request)\s+(?:olusturma|acma|hazirlama|istemiyorum)\b|\b(?:sadece oku|yalnizca oku|sadece incele|yalnizca incele|salt okunur|degisiklik yapma|kod yazma|do not open)\b/.test(currentDirectiveForRestrictions(s));
}
/**
 * Standing owner autonomy for the kale game only. Once the verified broad
 * development plan has delivered ALL its source-only files to the feature
 * branch, this lets the autonomous flow open a PR and then request a merge
 * WITHOUT a per-message release keyword — the one thing the owner asked to
 * widen. It grants no new power and removes no gate: the release executor
 * still hard-gates every kale merge on quality.yml green, PR mergeable/clean
 * and kaleSourcePathAllowed paths, so a failing browser smoke test simply
 * leaves the branch open instead of shipping. Scoped to KALE_REPOSITORY; any
 * other repository still needs an explicit owner release command. Returns the
 * next release action, or null when autonomy must not act yet.
 */
export type KaleAutonomousRelease={action:'open';repository:string;branch:string;title:string;body:string}|{action:'merge';repository:string;number:number;sha:string};
export function kaleAutonomousRelease(plan:BroadDevelopmentPlan|null,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[]):KaleAutonomousRelease|null{
 if(!plan||plan.repository.toLowerCase()!==KALE_REPOSITORY)return null;
 // Every planned file committed with verified blob+commit SHAs, source-only.
 if(missingBroadFiles(plan,receipts).length)return null;
 if(!plan.paths.every(path=>kaleSourcePathAllowed(path)))return null;
 // No stray repository, no unrecoverable failure, no failed release attempt.
 if(receipts.some(r=>r.repository&&r.repository.toLowerCase()!==plan.repository.toLowerCase()))return null;
 if(receipts.some(r=>r.kind==='error'&&!recoverableDeliveryReceipt(r)))return null;
 if(receipts.some(r=>r.kind==='merge'))return null;
 if(calls.some(c=>c.name==='github_release'&&c.ok===false))return null;
 const pull=receipts.find(r=>r.kind==='pull'&&r.repository===plan.repository&&(!r.branch||r.branch===plan.branch)&&positive(r.number));
 if(!pull)return {action:'open',repository:plan.repository,branch:plan.branch,title:'Kale muhafızı: '+plan.paths.length+' kaynak dosyası iyileştirmesi',body:'Otonom kaynak-dosyası geliştirmesi. Dosyalar: '+plan.paths.join(', ')+'. Birleştirme yalnız quality.yml (tarayıcı duman testi) yeşil, PR temiz ve yollar kaynak-sınırlı iken yapılır.'};
 // Head of the branch is the last verified file commit on it.
 const commit=[...receipts].reverse().find(r=>r.kind==='file'&&r.repository===plan.repository&&r.branch===plan.branch&&token(r.commitSha,SHA));
 if(!commit||!commit.commitSha)return null;
 return {action:'merge',repository:plan.repository,number:pull.number!,sha:commit.commitSha};
}

/** Retake has its own fixed CI and push-to-main hosting workflow. An explicit
 * release request drives the next stage from receipts rather than prose.
 * It never grants permission, retries uncertain writes or accepts draft PRs.
 */
export function retakeDeliveryNext(plan:BroadDevelopmentPlan|null,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[],authorization:{repositories:readonly string[];actions:readonly string[]}|undefined):{tool:'github_release'|'github_inspect';args:Record<string,unknown>}|null{
 if(!plan||plan.repository.toLowerCase()!==RETAKE_REPOSITORY||!authorization?.repositories.includes(RETAKE_REPOSITORY)||!authorization.actions.includes('open')||!authorization.actions.includes('merge'))return null;
 if(missingBroadFiles(plan,receipts).length||!plan.paths.every(retakeSourcePathAllowed)||receipts.some(r=>r.repository&&r.repository.toLowerCase()!==RETAKE_REPOSITORY)||receipts.some(r=>r.kind==='error'&&!recoverableDeliveryReceipt(r))||receipts.some(r=>r.kind==='merge')||calls.some(c=>c.name==='github_release'&&c.ok===false))return null;
 const pull=receipts.find(r=>r.kind==='pull'&&r.repository===plan.repository&&r.branch===plan.branch&&positive(r.number));
 if(!pull){
  if(receipts.some(r=>r.kind==='pull'))return null;
  return {tool:'github_release',args:{action:'open',repository:plan.repository,branch:plan.branch,title:'Retake: doğrulanmış kaynak iyileştirmeleri',body:'İşlevsel incelemeden geçen kaynak dosyaları: '+plan.paths.join(', ')+'. Merge için gerçek Web quality ve koruma denetimleri zorunludur.'}};
 }
 if(pull.draft)return null;
 const commit=[...receipts].reverse().find(r=>r.kind==='file'&&r.repository===plan.repository&&r.branch===plan.branch&&token(r.commitSha,SHA));
 if(!commit?.commitSha||pull.commitSha&&pull.commitSha!==commit.commitSha)return null;
 if(!receipts.some(r=>r.kind==='checks'&&r.repository===plan.repository&&r.commitSha===commit.commitSha&&r.checksGreen===true)){
  // A completed but non-green wait is not a reason to loop. The ordinary
  // release preflight remains authoritative even after green observation.
  if(calls.some(c=>c.name==='github_inspect'&&c.operation==='wait_checks'))return null;
  return {tool:'github_inspect',args:{action:'wait_checks',repository:plan.repository,sha:commit.commitSha,workflowPath:'.github/workflows/web-quality.yml',waitSeconds:240}};
 }
 return {tool:'github_release',args:{action:'merge',repository:plan.repository,number:pull.number,sha:commit.commitSha}};
}

/** Evidence-driven delivery for Hafize's existing permitted release paths.
 * Never expands the release executor's scope. Each mutation is still subject
 * to current authorization, journal, branch/CI and Render admission fences. */
export function hafizeDeliveryNext(plan:BroadDevelopmentPlan|null,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[],authorization:{repositories:readonly string[];actions:readonly string[];hafizePublishTarget?:'render'|'firebase'}|undefined):{tool:'github_release'|'github_inspect';args:Record<string,unknown>}|null{
 const repository='umitalgan061-sudo/hafize';
 if(!plan||plan.repository.toLowerCase()!==repository||!authorization?.repositories.includes(repository)||!authorization.actions.includes('open')||!authorization.actions.includes('merge'))return null;
 if(!plan.paths.length||!plan.paths.every(path=>releasePathAllowed(repository,path))||missingBroadFiles(plan,receipts).length)return null;
 if(receipts.some(r=>r.repository&&r.repository.toLowerCase()!==repository||r.kind==='error'&&!recoverableDeliveryReceipt(r))||calls.some(c=>c.name==='github_release'&&c.ok===false))return null;
 const tip=[...receipts].reverse().find(r=>r.kind==='file'&&r.repository===repository&&r.branch===plan.branch&&token(r.commitSha,SHA))?.commitSha;
 if(!tip)return null;
 const pulls=receipts.filter(r=>r.kind==='pull');
 const pull=pulls.find(r=>r.repository===repository&&r.branch===plan.branch&&positive(r.number)&&r.commitSha===tip&&!r.draft);
 const merges=receipts.filter(r=>r.kind==='merge');
 if(!pull){
  if(pulls.length||merges.length||receipts.some(r=>r.kind==='dispatch'))return null;
  return {tool:'github_release',args:{action:'open',repository,branch:plan.branch,title:'Hafize: doğrulanmış kaynak iyileştirmeleri',body:'İşlevsel incelemeyi geçen dosyalar: '+plan.paths.join(', ')+'. Merge için mevcut kalite ve yetki denetimleri zorunludur.'}};
 }
 const green=(sha:string)=>receipts.some(r=>r.kind==='checks'&&r.repository===repository&&r.commitSha===sha&&r.checksGreen===true);
 const wait=(sha:string)=>calls.some(c=>c.name==='github_inspect'&&c.operation==='wait_checks'&&c.sha===sha)?null:{tool:'github_inspect' as const,args:{action:'wait_checks',repository,sha,workflowPath:'.github/workflows/quality.yml',waitSeconds:240}};
 if(!merges.length){
  if(!green(tip))return wait(tip);
  return {tool:'github_release',args:{action:'merge',repository,number:pull.number,sha:tip}};
 }
 const merge=merges.find(r=>r.repository===repository&&r.number===pull.number&&token(r.commitSha,SHA));
 if(!merge?.commitSha||merges.some(r=>r.number!==pull.number||r.commitSha!==merge.commitSha)||!authorization.actions.includes('publish')||authorization.hafizePublishTarget==='firebase'||receipts.some(r=>r.kind==='dispatch'||r.liveVerified))return null;
 if(!green(merge.commitSha))return wait(merge.commitSha);
 return {tool:'github_release',args:{action:'publish',repository,sha:merge.commitSha,target:'render'}};
}

export function shouldRecoverMissingPull(request:unknown,receipts:readonly GitHubReceipt[],calls:readonly DeliveryCall[]):boolean{
 const created=verifiedCreatedFeatureBranch(receipts);
 const s=normal(request);
 const newBranchPull=Boolean(created)&&githubWorkRequested(request)&&/\b(?:pr|pull request)\s+(?:olustur|ac|hazirla)\b/.test(s)&&!/\b(?:pr|pull request)\s+(?:olusturma|acma|hazirlama|istemiyorum)\b|\b(?:sadece oku|yalnizca oku|sadece incele|yalnizca incele|salt okunur|degisiklik yapma|kod yazma|do not open)\b/.test(currentDirectiveForRestrictions(s))&&receipts.some(r=>r.kind==='file'&&r.repository===created?.repository&&r.branch===created?.branch);
 // A named branch must hold every verified write, in one repository; mixed writes are ambiguous.
 const named=requestedExistingFeatureBranch(request),files=receipts.filter(r=>r.kind==='file');
 const scoped=!named||(files.every(r=>r.branch===named&&Boolean(r.repository))&&new Set(files.map(r=>r.repository!.toLowerCase())).size===1);
 return scoped&&!missingRequestedFiles(request,receipts).length&&(explicitPullRequested(request)||newBranchPull)&&receipts.some(r=>r.kind==='file')&&!receipts.some(r=>['pull','merge','dispatch'].includes(r.kind)||(r.kind==='error'&&!recoverableDeliveryReceipt(r)))&&!calls.some(c=>c.name==='github_release'||(c.name==='github_develop'&&(c.error!=='GITHUB_FILES_INCOMPLETE'&&(c.operation==='pull'||(c.ok!==true&&c.error!=='GITHUB_MUTATION_DEFERRED'&&!correctableFileRejection(c))))));
}
export function githubReceipt(tool:string,result:unknown):GitHubReceipt[]{
 if(!['github_read_file','github_inspect','github_develop','github_release'].includes(tool))return [];
 const outer=rec(result),v=rec(outer.value);
 const item=(kind:GitHubReceipt['kind'],line:string,scope?:{repository:string;branch?:string;path?:string}):GitHubReceipt=>({tool,kind,line,...scope});
 if(outer.ok!==true){
  const hints:Record<string,string>={
   GITHUB_ARGS_BRANCH:'Dal parametreleri: operation, repository ve isteğe bağlı branch.',
   GITHUB_ARGS_FILE:'Dosya parametreleri: branch/path/message ve content veya find/replace/existingSha.',
   GITHUB_ARGS_FILE_PRE_WRITE:'Yerel dosya parametre doğrulaması yazma başlamadan reddetti. Düzeltilmiş çağrı için yalnız bir yazma biçimi kullan.' ,
   GITHUB_ARGS_PULL:'PR parametreleri: branch/title ve isteğe bağlı body.',
   GITHUB_ARGS_OPERATION:'operation: branch, file veya pull.'
  };
  const errors:Record<string,string>={
   GITHUB_REQUESTED_BRANCH_MISMATCH:'Kullanıcının belirttiği mevcut dalı kullan.',
   GITHUB_FILES_INCOMPLETE:'İstenen dosya değişiklikleri henüz doğrulanmadı. Önce eksik dosyaları tamamla; PR/merge/yayın gönderilmedi.',
   GITHUB_MUTATION_DEFERRED:'İşlem henüz gönderilmedi; ilk yazma doğrulandıktan sonra ayrı turda tekrar çağır.',
   GITHUB_MUTATION_RECONCILIATION_REQUIRED:'Önceki yazma belirsiz; doğrulanana kadar yeni yazma yapma.',
   GITHUB_PR_PREFLIGHT_FAILED:'Mevcut PR durumu doğrulanamadı; yeni PR isteği gönderilmedi.',
   GITHUB_PR_VERIFICATION_FAILED:'PR yazma sonucu doğrulanamadı; aynı isteği tekrar göndermeden mevcut dalı kontrol et.',
   GITHUB_HEAD_MOVED:'Dalın son durumunu ve blob SHA değerini yeniden oku; önceki yazmayı kontrol et.',
   GITHUB_FILE_UNCHANGED:'Önerilen içerik mevcut blob ile aynı. Gerçek değişikliği hazırla; güncel SHA doğrula. Commit gönderilmedi.',
   GITHUB_SOURCE_SYNTAX_INVALID:'Kaynak kod sözdizimi geçersiz; commit gönderilmedi. Tüm dosyanın sözdizimini düzelt ve farklı bir çağrı oluştur.',
   GITHUB_SOURCE_SYNTAX_UNAVAILABLE:'Sözdizimi denetleyicisi çalıştırılamadı; commit gönderilmedi. Başarılı test iddia etme.',
   GITHUB_FILE_SHA_REQUIRED:'Hedef dosya mevcut. Aynı dal ve dosyadan güncel blob SHA oku; existingSha ile mevcut dosyayı güncelle. Yeni dosya olarak tekrar gönderme.',
   GITHUB_PATCH_ANCHOR_NOT_UNIQUE:'Eski blok bulunamadı veya birden fazla eşleşti. Aynı dal ve dosyayı yeniden oku; tam benzersiz blok ya da güncel SHA ile tam dosya içeriği kullan.',
   GITHUB_WRITE_FAILED:'Yazma doğrulanmadı. HTTP 422 durumunda hedef dal/dosya ve blob SHA değerini yeniden kontrol et. Aynı isteği aynen tekrarlama.',
   RELEASE_NOT_AUTHORIZED_FOR_TASK:'Bu görevde seçilen yayın eylemi yetkili değil. İzinli open/merge adımlarını ve projenin main yayın iş akışını kontrol et.',
   RELEASE_CI_NOT_GREEN:'Kesin PR head SHA için CI henüz başarılı değil. wait_checks ile bekleyen sonuçları oku, başarısızsa job_failure ile teşhis et; korumayı atlama.',
   RELEASE_BRANCH_PROTECTION_OR_CONFLICT:'PR dal koruması veya çakışma nedeniyle hazır değil. PR durumunu ve güncel main ile farkını kontrol et.',
   RELEASE_BRANCH_MISMATCH:'PR, kullanıcının belirttiği geliştirme dalına ait değil; birleştirme yapılmadı.',
   RELEASE_PR_NOT_READY:'PR durumunu doğrula; taslak PR birleştirilemez. Yeni bir kopya açma.',
   RELEASE_BASE_MOVED:'Güncel main SHA değerini yeniden doğrula.',
   RELEASE_WORKFLOW_DISPATCH_FORBIDDEN:'GitHub Actions yayın izni reddedildi.',
   RENDER_ACTIVE_TASKS:'Başka bir GitHub görevi devam ederken Render yayını başlatılmadı.',
   RENDER_DEPLOYMENT_PENDING:'Yayın için mevcut görev kapısı rezerve edilmiş veya aktif görev doğrulanamamış; tekrar yayın göndermeden durumu doğrula.',
   RENDER_DEPLOY_HOOK_NOT_CONFIGURED:'Render servisine özel yayın bağlantısı yapılandırılmamış.',
   RELEASE_TARGET_NOT_AUTHORIZED:'Firebase yönlendirme yayını açıkça istenmedikçe Render hedefini kullan.'
  };
  const code=token(outer.error,CODE)||'TOOL_FAILED';
  // Read receipts are machine-consumed; keep their canonical code/status stable.
  const hint=tool==='github_read_file'||tool==='github_inspect'?undefined:tool==='github_develop'&&code==='INVALID_GITHUB_ARGUMENTS'?hints[token(outer.reason,CODE)]:errors[code];
  const detailHints:Record<string,string>={MISSING_REQUIRED:'Zorunlu depo/dal/yol/commit mesajı alanlarını kontrol et.',UNKNOWN_FIELD:'Yalnız seçilen işlemin alanlarını gönder.',AMBIGUOUS_WRITE_MODE:'content ile find/replace aynı anda kullanılamaz.',INVALID_CONTENT:'Tam, boş olmayan dosya içeriği gönder; boyut sınırını aşma.',INVALID_PATCH:'Tam eski blok, yeni blok ve gerçek 40 hex blob SHA gerekli.',INVALID_OPERATION:'Geçerli işlem seç.'};
  const detail=tool==='github_develop'&&code==='INVALID_GITHUB_ARGUMENTS'&&outer.reason==='GITHUB_ARGS_FILE_PRE_WRITE'?detailHints[token(outer.detailCode,CODE)]:undefined;
  const errorReceipt=item('error',tool+': '+code+(typeof outer.status==='number'?' (HTTP '+outer.status+')':'')+(hint?' — '+hint:'')+(detail?' '+detail:''));
  return [tool==='github_develop'&&correctableFileRejection({name:tool,operation:'file',ok:false,error:code,status:typeof outer.status==='number'?outer.status:null,reason:typeof outer.reason==='string'?outer.reason:null})?(code==='GITHUB_FILE_SHA_REQUIRED'?{...errorReceipt,writeRejected:true}:{...errorReceipt,preWriteRejected:true}):errorReceipt];
 }
 const repo=token(v.repository,REPO);
 if(!repo)return [item('error',tool+': doğrulanabilir depo bilgisi yok')];
 const root='https://github.com/'+repo;
 const sha=(value:unknown)=>token(value,SHA);
 const branch=token(v.branch,PATH);
 const path=token(v.path,PATH);
 const link=(label:string,url:string)=>'['+label+']('+url+')';
 if(tool==='github_develop'||tool==='github_release'){
  if(v.action==='branch'&&branch&&sha(v.fromSha))return [item('branch',repo+' — '+link(branch,root+'/tree/'+encodeURIComponent(branch))+' oluşturuldu; kaynak '+sha(v.fromSha)+'. Dal açmak kod değişikliği değildir.',{repository:repo,branch})];
  if(v.action==='file'&&v.verified===true&&branch&&path&&sha(v.commitSha)&&sha(v.blobSha))return [{...item('file',repo+' — '+path+'; '+link('commit '+sha(v.commitSha),root+'/commit/'+sha(v.commitSha))+'; blob '+sha(v.blobSha)+' (GitHub üzerinden tekrar okundu).',{repository:repo,branch,path}),blobSha:sha(v.blobSha),commitSha:sha(v.commitSha)}];
  if((v.action==='pull'||v.action==='open')&&positive(v.number)){
   // The production writer returns head, not branch. Preserve its verified
   // exact head SHA; mismatching branch aliases are never delivery evidence.
   const head=token(v.head,PATH),headSha=sha(v.headSha);
   if((v.head!==undefined&&!head)||(branch&&head&&branch!==head)||(v.headSha!==undefined&&!headSha)||(v.base!==undefined&&v.base!=='main'))return [item('error',repo+' — PR kaynak dalı veya SHA doğrulanamadı.')];
   const sourceBranch=head||branch;
   return [{...item('pull',repo+' — '+link('PR #'+v.number,root+'/pull/'+v.number)+(v.draft===true?' taslak (birleştirilemez; incelemeye hazır olmalı)':'')+(v.existing===true?' mevcut PR doğrulandı; yeni PR açılmadı.':' açıldı.'),sourceBranch?{repository:repo,branch:sourceBranch}:{repository:repo}),number:v.number,...(v.existing===true?{existing:true as const}:{}),...(headSha?{commitSha:headSha}:{}),...(v.draft===true?{draft:true as const}:{})}];
  }
  if(v.action==='merge'&&v.merged===true&&positive(v.number)&&sha(v.mergeCommitSha))return [{...item('merge',repo+' — '+link('PR #'+v.number,root+'/pull/'+v.number)+(v.existing===true?' daha önce birleştirilmiş; GitHub üzerinden doğrulandı; ':' birleştirildi; ')+link(sha(v.mergeCommitSha),root+'/commit/'+sha(v.mergeCommitSha))+'.'),repository:repo,number:v.number,commitSha:sha(v.mergeCommitSha),...(v.existing===true?{existing:true as const}:{})}];
  if(v.action==='publish'&&v.target==='render'&&v.published===true&&v.existing===true&&sha(v.requestedSha))return [{...item('read',repo+' — Render uygulaması zaten bu SHA ile canlı: '+sha(v.requestedSha)+'. Yeni yayın isteği gönderilmedi.'),repository:repo,commitSha:sha(v.requestedSha),liveVerified:true as const}];
  if(v.action==='publish'&&v.dispatchAccepted===true&&sha(v.requestedSha))return [{...item('dispatch',repo+' — '+sha(v.requestedSha)+(v.target==='render'?' için Render':' için')+' yayın isteği kabul edildi.'+(v.target==='render'&&typeof v.deployId==='string'&&/^dep-[a-z0-9]{8,80}$/.test(v.deployId)?' Dağıtım '+v.deployId+'.':'')+' Canlı yayın doğrulanmadı.'),repository:repo,commitSha:sha(v.requestedSha)}];
  return [item('error',repo+' — '+tool+' yanıtı tamamlanmış yazma kanıtı değil.')];
 }
 if(tool==='github_read_file'&&path&&sha(v.sha))return [{...item('read',repo+' — '+path+' blob '+sha(v.sha)+(v.truncated===true?' (kısmi okuma).':' okundu.'),{repository:repo,path}),...(token(v.ref,PATH)?{ref:token(v.ref,PATH)}:{}),...(v.truncated===true||v.startLine!==undefined||v.endLine!==undefined||(typeof v.size==='number'&&v.size>48000)?{partialRead:true as const}:{})}];
 if(tool==='github_inspect'&&Array.isArray(v.runs)&&sha(v.sha)){
  const rows=v.runs.slice(0,12).flatMap(raw=>{const run=rec(raw);if(sha(run.headSha)!==sha(v.sha)||!positive(run.id))return [];
   const status=token(run.status,/^[a-z_]{1,40}$/)||'unknown';
   const conclusion=token(run.conclusion,/^[a-z_]{1,40}$/)||'pending';
   return [item('checks',repo+' — '+link('CI #'+run.id,root+'/actions/runs/'+run.id)+': '+status+' / '+conclusion+'; SHA '+sha(v.sha)+'.')];});
  const w=rec(v.wait);
  const workflow=repo.toLowerCase()===RETAKE_REPOSITORY?'.github/workflows/web-quality.yml':repo.toLowerCase()==='umitalgan061-sudo/hafize'?'.github/workflows/quality.yml':null;
  const matching=v.runs.map(rec).filter(r=>r.workflowPath===workflow);
  const green=workflow!==null&&w.complete===true&&w.observedSuccess===true&&w.workflowPath===workflow&&v.totalCount===v.runs.length&&matching.length>0&&matching.every(r=>r.headSha===v.sha&&positive(r.id)&&r.status==='completed'&&r.conclusion==='success');
  if(green)rows.push({...item('checks',repo+' — kesin SHA için '+(workflow==='.github/workflows/quality.yml'?'Hafize quality':'Web quality')+' başarılı.'),repository:repo,commitSha:sha(v.sha),checksGreen:true as const});
  return rows.length?rows:[item('checks',repo+' — '+sha(v.sha)+' için CI sonucu bulunamadı.')];
 }
 return [item('read',repo+' — salt okunur inceleme gerçekleşti; bu işlem değişiklik veya yayın değildir.')];
}
export function formatGitHubRunEvidence(receipts:readonly GitHubReceipt[]):string{
 const distinct=[...new Map(receipts.map(row=>[row.kind+'|'+row.line,row])).values()];
 // A PR or merge that already existed is an observation, not something done in this turn.
 const writes=distinct.filter(row=>['file','pull','merge','dispatch'].includes(row.kind)&&row.resumed!==true&&row.existing!==true);
 const restored=distinct.filter(row=>row.resumed===true);
 // Plain one-line summary for the owner, grounded only in verified write
 // receipts. The technical detail stays below as integrity evidence.
 const nums=(kind:string)=>[...new Set(writes.filter(r=>r.kind===kind).flatMap(r=>[...String(r.line).matchAll(/PR #(\d+)/g)].map(m=>m[1]!)))];
 const fileCount=writes.filter(r=>r.kind==='file').length,merged=nums('merge'),opened=nums('pull'),deployed=writes.some(r=>r.kind==='dispatch');
 const repoName=(writes.find(r=>r.repository)?.repository||'').split('/').pop()||'';
 const parts:string[]=[];
 if(fileCount)parts.push(fileCount+' dosya değiştirildi');
 if(merged.length)parts.push('PR #'+merged.join(', #')+' birleştirildi');
 else if(opened.length)parts.push('PR #'+opened.join(', #')+' açıldı');
 if(deployed)parts.push('canlıya alma isteği gönderildi');
 const lines:string[]=[];
 if(parts.length)lines.push('✅ '+(repoName?repoName+': ':'')+parts.join(', ')+'.');
 else if(!writes.length)lines.push('Bu turda doğrulanmış dosya değişikliği, PR, birleştirme veya yayın isteği yok.');
 if(restored.length)lines.push('Önceki görevden güncel blob ile yeniden doğrulanan dosyalar: '+restored.length+' (yeni commit değil).');
 // Preserve verified writes when many later reads would otherwise hide them.
 const important=distinct.filter(r=>['file','pull','merge','dispatch','checks'].includes(r.kind)).slice(-30);
 const selected=new Set([...important,...distinct.filter(r=>!important.includes(r)).slice(-Math.max(0,30-important.length))]);
 if(important.length>=30){selected.clear();for(const row of important)selected.add(row);}
 if(distinct.length)lines.push(...distinct.filter(row=>selected.has(row)).map(row=>'- '+row.line));
 if(!distinct.length)lines.push('Bu turda GitHub aracından doğrulanmış sonuç alınmadı.');
 return lines.join('\n\n');
}

/** A ready PR route is guidance only. It cannot add tools or authority.
 * Preserve draft-only behavior if release/open/merge is not authorized. */
export function pullDeliveryInstruction(authorization:{repositories:readonly string[];actions:readonly string[]}|undefined,advertisedTools:readonly string[],repository?:string):string{
 const ready=advertisedTools.includes('github_release')&&authorization?.actions.includes('open')&&authorization.actions.includes('merge')&&authorization.repositories.length===1&&(!repository||authorization.repositories[0]===repository.toLowerCase());
 if(ready)return 'Birleştirme açıkça yetkili: gerekli tüm kod değişiklikleri ve testler tamamlandıktan sonra github_release action=open ile aynı dalda incelemeye hazır PR aç veya mevcut PR durumunu doğrula. github_develop operation=pull yalnız taslak oluşturur ve merge edilemez. Mevcut taslak PR varsa tekrar PR açma; incelemeye hazır duruma geçmesi gerektiğini açıkça bildir. Kesin PR head SHA ve gerçek CI ile ilerle.'+(authorization?.actions.includes('publish')?' Yayın için sadece yetkili hedefi ve güncel main SHA kullan; canlı kanıtı ayrıca doğrula.':' Bu projede ayrı github_release action=publish yetkisi yoktur; çağırma. Merge sonrasında projenin kendi main CI/yayın iş akışını ve canlı sürümü salt okunur olarak doğrula; merge tek başına canlı yayın kanıtı değildir.');
 return 'Yalnız izinli PR işlemini kullan. github_develop operation=pull taslak PR oluşturur; merge/yayın yetkisi yoksa bunları başlatma. Mevcut PR varsa tekrar oluşturma.';
}


/** Restrict an omitted read ref to the explicitly selected repository/branch.
 * Never overwrite a conflicting explicit ref; the model must resolve it.
 * This is only read routing, not permission or proof that a branch exists. */
export function scopedDevelopmentRead(raw:unknown,repository:string|null,branch:string|null,kind:'file'|'inspect'):unknown{
 if(!repository||!branch||!raw||typeof raw!=='object'||Array.isArray(raw))return raw;
 const args=raw as Record<string,unknown>;
 if(typeof args.repository!=='string'||args.repository.toLowerCase()!==repository.toLowerCase())return raw;
 if(kind==='inspect'&&!['project','directory','commits'].includes(String(args.action)))return raw;
 if(args.ref!==undefined&&args.ref!==null&&args.ref!=='')return raw;
 if(kind==='inspect'&&args.action==='project'&&args.number!==undefined&&args.number!==null&&args.number!=='')return raw;
 return {...args,ref:branch};
}
