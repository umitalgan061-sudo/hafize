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
export function functionalChangeRequired(request:unknown):boolean{
 if(typeof request!=='string')return false;
 const s=request.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
 if(/\b(?:yorum satir|yorumlari|dokumantasyon|belgele|comment|documentation|formatla|formatting|bicimlendirme)\w*/.test(s))return false;
 return /\b(?:gelistir|iyilestir|entegre et|islevsel|ozellik|duzelt|implement|fix|feature|integrat|improv)\w*/.test(s);
}
export function commentOrFormattingOnly(path:string,before:string,after:string):boolean{
 if(!/\.(?:js|mjs|cjs|ts|mts|cts)$/i.test(path))return false;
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
