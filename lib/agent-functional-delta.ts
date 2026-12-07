import {parse} from 'acorn';
/** Bounded lexical comparison, not a compiler, proof of correctness, or
 * size quota. Ignore whitespace/comments only for unambiguous JS tokens.
 * On regex/template/unsupported lexical ambiguity, defer to the reviewer.
 * Never execute generated source. */
function lexicalTokens(source:string):string[]|null{
 if(source.length>96*1024)return null;
 const out:string[]=[];
 let i=0;
 while(i<source.length){
  const ch=source[i]!;
  // Preserve line terminators: automatic semicolon insertion can change
  // behavior even when all non-whitespace tokens are identical.
  const newline=()=>{if(out.at(-1)!=='\n')out.push('\n');};
  if(/\s/u.test(ch)){if(/[\r\n\u2028\u2029]/u.test(ch))newline();i++;continue;}
  if(source.startsWith('//',i)){while(i<source.length&&!/[\r\n\u2028\u2029]/u.test(source[i]!))i++;continue;}
  if(source.startsWith('/*',i)){const end=source.indexOf('*/',i+2);if(end<0)return null;if(/[\r\n\u2028\u2029]/u.test(source.slice(i,end+2)))newline();i=end+2;continue;}
  if(ch==='/'||ch==='`'||ch==='\\')return null;
  if(ch==='"'||ch==="'"){
   const start=i++;let closed=false;
   while(i<source.length){const c=source[i++]!;if(c==='\\'){i++;continue;}if(c===ch){closed=true;break;}if(c==='\n'||c==='\r')return null;}
   if(!closed)return null;
   out.push(source.slice(start,i));continue;
  }
  let end=i;while(end<source.length&&/[\p{L}\p{N}_$]/u.test(source[end]!))end++;
  const word=end>i?source.slice(i,end):'';
  if(word){out.push(word);i+=word.length;continue;}
  // Keep punctuators intact; don't collapse whitespace-separated operators.
  const op=source.slice(i,i+4).match(/^(?:>>>=|===|!==|>>>|\*\*=|<<=|>>=|&&=|\|\|=|\?\?=|\.\.\.|=>|==|!=|<=|>=|\+\+|--|&&|\|\||\?\?|\?\.|\*\*|<<|>>|[+*%&|^=-]=)/)?.[0]??ch;
  out.push(op);i+=op.length;
 }
 return out;
}
/** Cosmetic words are not an exemption: "do not just change comments"
 * is a functional instruction, and documentation can be part of a feature.
 * Existing source-file edit queues default to review. Only a standalone,
 * positively requested cosmetic edit can opt out, never a quoted example
 * or a mixed feature request. The writer's authorization is independent. */
export function functionalChangeRequired(request:unknown,scopedSourceEdit=false):boolean{
 if(typeof request!=='string'||!request.trim())return false;
 const s=request.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim();
 const cosmeticOnly=/^(?:(?:sadece|yalnizca|only)\s+)?(?:yorum(?: satirlarini|lari|lari duzenle)?|dokumantasyonu|belgeleri|bicimlendirmeyi|comments?|documentation|formatting)\s+(?:duzenle|guncelle|duzelt|iyilestir|gelistir|formatla|update|edit|fix|improve)(?:\s+ve\s+(?:duzenle|guncelle|duzelt|iyilestir))?(?:\s+(?:lutfen|please))?[.!]?$/.test(s);
 if(cosmeticOnly)return false;
 if(/^(?:sadece oku|yalnizca oku|sadece incele|read only|read-only)[.!]?$/.test(s))return false;
 return scopedSourceEdit||/\b(?:gelistir|iyilestir|entegre et|islevsel|ozellik|duzelt|implement|fix|feature|integrat|improv)\w*/.test(s);
}
/** A single changed line comment can be proved cosmetic even when an
 * unchanged suffix contains a regex or template that the scanner cannot
 * classify. Require a lexically unambiguous prefix, unchanged newline
 * boundary, and byte-identical suffix. */
function oneChangedLineComment(before:string,after:string):boolean{
 let prefix=0;
 while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
 if(prefix<2)return false;
 const lineStart=Math.max(before.lastIndexOf('\n',prefix-1),before.lastIndexOf('\r',prefix-1),before.lastIndexOf('\u2028',prefix-1),before.lastIndexOf('\u2029',prefix-1))+1;
 const marker=before.indexOf('//',lineStart);
 if(marker<lineStart||marker+2>prefix||lexicalTokens(before.slice(0,marker))===null)return false;
 const suffix=(s:string)=>{let i=marker+2;while(i<s.length&&!/[\r\n\u2028\u2029]/u.test(s[i]!))i++;return s.slice(i);};
 return suffix(before)===suffix(after);
}
/** Compare parsed JS trees before using the conservative lexical fallback.
 * Keep literal spellings, directives, regex pattern/flags and template raw
 * values; ignore only parser source offsets. Parsing does not execute code. */
function sameJavaScriptTree(path:string,before:string,after:string):boolean|null{
 if(!/\.(?:js|mjs|cjs)$/i.test(path))return null;
 const modes=path.endsWith('.mjs')?['module' as const]:path.endsWith('.cjs')?['script' as const]:['module' as const,'script' as const];
 for(const sourceType of modes){
  try{
   const canonical=(source:string)=>JSON.stringify(parse(source,{ecmaVersion:'latest',sourceType}), (key,value)=>key==='start'||key==='end'?undefined:typeof value==='bigint'?String(value)+'n':value);
   return canonical(before)===canonical(after);
  }catch{/* Unsupported syntax or parser limits: retain conservative fallback. */}
 }
 return null;
}
export function commentOrFormattingOnly(path:string,before:string,after:string):boolean{
 if(!/\.(?:js|mjs|cjs|ts|mts|cts)$/i.test(path))return false;
 if(before.length>96*1024||after.length>96*1024)return false;
 const sameTree=sameJavaScriptTree(path,before,after);
 if(sameTree!==null)return sameTree;
 if(oneChangedLineComment(before,after))return true;
 const a=lexicalTokens(before),b=lexicalTokens(after);
 return a!==null&&b!==null&&a.length===b.length&&a.every((t,i)=>t===b[i]);
}
export type FunctionalReview='accepted'|'insufficient'|'invalid';
/** Strict data contract for independent model review. No model-supplied
 * score, tool action, source, or explanation is trusted as proof. */
export function parseFunctionalReview(answer:unknown):FunctionalReview{
 if(typeof answer!=='string'||answer.length>12000)return 'invalid';
 let v:unknown;
 try{v=JSON.parse(answer.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i,'').replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,'$1'));}catch{return 'invalid';}
 if(!v||typeof v!=='object'||Array.isArray(v))return 'invalid';
 const r=v as Record<string,unknown>;
 if(Object.keys(r).length!==3||typeof r.addressesRequirement!=='boolean'||typeof r.substantive!=='boolean'||typeof r.preservesExistingBehavior!=='boolean')return 'invalid';
 return r.addressesRequirement&&r.substantive&&r.preservesExistingBehavior?'accepted':'insufficient';
}

/** A server-minted reviewed proposal binds both call identity and exact
 * payload. A later free-form model round cannot bypass review of the same
 * explicitly queued source by inventing an ID or altering an argument. */
export function requiresScopedReview(paths:ReadonlySet<string>,tool:string,args:string,callId:string,approved:{id:string;payload:Record<string,unknown>}|null):boolean{
 if(tool!=='github_develop'||!paths.size)return false;
 let a:Record<string,unknown>;
 try{const v:unknown=JSON.parse(args);if(!v||typeof v!=='object'||Array.isArray(v))return false;a=v as Record<string,unknown>;}catch{return false;}
 if(a.operation!=='file'||typeof a.path!=='string'||!paths.has(a.path.trim()))return false;
 return !approved||approved.id!==callId||JSON.stringify(approved.payload)!==args;
}
export function functionalReviewSourcePath(path:string):boolean{return /\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx|py|css|html)$/i.test(path);}

export const reviewFindings=['missing_behavior','placeholder','cosmetic_change','interface_mismatch','regression','dependency_mismatch','incomplete_lifecycle','insufficient_evidence'] as const;
export type ReviewFinding=typeof reviewFindings[number];
/** Structured feedback is deliberately a closed vocabulary. Reviewer prose
 * cannot become instructions or leak credentials into the next model turn. */
export function parseDetailedFunctionalReview(answer:unknown):{verdict:FunctionalReview;findings:readonly ReviewFinding[]}{
 const invalid={verdict:'invalid' as const,findings:[]};
 if(typeof answer!=='string'||answer.length>12000)return invalid;
 let v:unknown;
 try{v=JSON.parse(answer.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i,'').replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,'$1'));}catch{return invalid;}
 if(!v||typeof v!=='object'||Array.isArray(v))return invalid;
 const r=v as Record<string,unknown>;
 if(Object.keys(r).length!==4||!Array.isArray(r.findings)||r.findings.length>8||r.findings.some(x=>!reviewFindings.includes(x)))return invalid;
 const verdict=parseFunctionalReview(JSON.stringify({addressesRequirement:r.addressesRequirement,substantive:r.substantive,preservesExistingBehavior:r.preservesExistingBehavior}));
 const findings=[...new Set(r.findings)] as ReviewFinding[];
 if(verdict==='invalid'||(verdict==='accepted'&&findings.length)||(verdict==='insufficient'&&!findings.length))return invalid;
 return {verdict,findings};
}
export function reviewRepairHints(findings:readonly ReviewFinding[]):string{
 const messages:Record<ReviewFinding,string>={
 missing_behavior:'Implement the actual relevant missing behavior, not commentary about it.',
 placeholder:'Replace stub or placeholder with executable implementation.',
 cosmetic_change:'Change runtime behavior, not only wording or incidental tuning.',
 interface_mismatch:'Align imports, exports, method names and parameters with related source.',
 regression:'Preserve unrelated existing functionality.',
 dependency_mismatch:'Use the declared dependency APIs and avoid invented packages.',
 incomplete_lifecycle:'Handle initialization, updates, cancellation and cleanup consistently.',
 insufficient_evidence:'Make the requested behavior directly evident in the source.'
 };
 return findings.map(f=>messages[f]).join(' ');
}

/** Exact, low-token alternate review grammar for providers which cannot
 * reliably serialize the four-key JSON contract. It carries the same
 * three independent decisions and closed finding vocabulary. */
export function reviewContractInstruction(compact:boolean):string{
 return compact
 ? 'Return exactly one line: REVIEW YES YES YES NONE, or REVIEW followed by three YES/NO values (addresses requirement, substantive, preserves behavior), then one or more comma-separated finding codes. Allowed codes: '+reviewFindings.join(', ')+'. Any NO requires at least one finding; three YES requires NONE. No prose or Markdown.'
 : 'Return exactly JSON with boolean keys addressesRequirement, substantive, preservesExistingBehavior, and findings array. If all true findings must be empty; otherwise choose at least one of '+reviewFindings.join(', ')+'. No prose, no other keys.';
}
export function parseReviewContract(answer:unknown,compact:boolean):ReturnType<typeof parseDetailedFunctionalReview>{
 if(!compact)return parseDetailedFunctionalReview(answer);
 const invalid={verdict:'invalid' as const,findings:[]};
 if(typeof answer!=='string'||answer.length>1000)return invalid;
 const line=answer.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i,'');
 const m=line.match(/^REVIEW (YES|NO) (YES|NO) (YES|NO) (NONE|[a-z_]+(?:,[a-z_]+){0,7})$/);
 if(!m)return invalid;
 const findings=m[4]==='NONE'?[]:m[4]!.split(',');
 return parseDetailedFunctionalReview(JSON.stringify({addressesRequirement:m[1]==='YES',substantive:m[2]==='YES',preservesExistingBehavior:m[3]==='YES',findings}));
}
