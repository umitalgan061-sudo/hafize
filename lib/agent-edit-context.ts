/** Lightweight static source hints, not a parser or a project build.
 * Only use verified source snapshots; the reviewer gets explicit limitations.
 * No source execution, dependency installation, or filesystem access. */
type Snapshot={path:string;sha:string;content:string};
const JS=/\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx)$/i;
function imports(source:string):string[]{
 return [...new Set([...source.matchAll(/^\s*import\s+(?:[^;\n]*?\sfrom\s*)?['"]([^'"\r\n]+)['"]/gm)].map(m=>m[1]!))].slice(0,40);
}
function interfaceLines(source:string):string[]{
 return source.split(/\r?\n/).filter(line=>/^\s*(?:export\s+|(?:async\s+)?[A-Za-z_$][\w$]*\s*\([^;{}]*\)\s*\{|(?:static\s+|get\s+|set\s+)[A-Za-z_$])/.test(line)).map(line=>line.trim().slice(0,200)).slice(0,60);
}
export function relatedModuleInterfaces(rows:readonly Snapshot[]){
 return rows.slice(0,16).map(row=>({path:row.path,sha:row.sha,imports:JS.test(row.path)?imports(row.content):[],interfaceHints:JS.test(row.path)?interfaceLines(row.content):[]}));
}
export function editDelta(before:string,after:string){
 const a=before.split('\n'),b=after.split('\n');let prefix=0,suffix=0;
 while(prefix<a.length&&prefix<b.length&&a[prefix]===b[prefix])prefix++;
 while(suffix<a.length-prefix&&suffix<b.length-prefix&&a[a.length-1-suffix]===b[b.length-1-suffix])suffix++;
 return {startLine:prefix+1,oldLines:a.length-prefix-suffix,newLines:b.length-prefix-suffix,oldText:a.slice(prefix,a.length-suffix).join('\n'),newText:b.slice(prefix,b.length-suffix).join('\n')};
}
/** Catch an observed redundant await insertion without flagging await in
 * strings/comments or claiming full semantic equivalence. */
export function redundantAwaitOnly(before:string,after:string):boolean{
 const a=before.split('\n'),b=after.split('\n');
 if(a.length!==b.length)return false;
 let changed=false;
 for(let i=0;i<a.length;i++){
  if(a[i]===b[i])continue;
  if(!/^\s*await\s+[A-Za-z_$][\w$.]*\(/.test(a[i]!)||b[i]!==a[i]!.replace(/^(\s*await\s+)/,'$1await '))return false;
  changed=true;
 }
 return changed;
}
/** Only reject new explicit placeholder markers in changed lines. Existing
 * technical debt must not make an otherwise genuine fix impossible. */
export function newPlaceholderMarkers(before:string,after:string):boolean{
 const marker=/^\s*(?:\/\/|\/\*|\*)\s*(?:TODO|FIXME|placeholder|not implemented|simplified implementation|in a real implementation|in production,? (?:this|we) (?:would|should))\b/i;
 const counts=new Map<string,number>();
 for(const line of before.split('\n'))if(marker.test(line))counts.set(line.trim(),(counts.get(line.trim())??0)+1);
 for(const line of after.split('\n'))if(marker.test(line)){
  const n=counts.get(line.trim())??0;
  if(!n)return true;
  counts.set(line.trim(),n-1);
 }
 return false;
}

/** Detect the exact class of incidental numeric assignment changes seen
 * in InputManager. Only enforce when the owner explicitly forbids it.
 * No heuristic minimum line count: one-line real fixes remain eligible. */
export function numericTuningOnly(before:string,after:string):boolean{
 const a=before.split('\n'),b=after.split('\n');if(a.length!==b.length)return false;
 const assignment=/^(\s*(?:this\.)?[A-Za-z_$][\w$.]*\s*=\s*)[-+]?(?:\d+(?:\.\d+)?|\.\d+)(\s*;\s*)(?:\/\/[^\r\n]*)?\r?$/;
 let changed=false;
 for(let i=0;i<a.length;i++){
  if(a[i]===b[i])continue;
  const x=a[i]!.match(assignment),y=b[i]!.match(assignment);
  if(!x||!y||x[1]!==y[1])return false;
  changed=true;
 }
 return changed;
}
export function prohibitsParameterOnly(request:unknown):boolean{
 if(typeof request!=='string')return false;
 const s=request.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
 return /\b(?:parametre|sayisal deger|ayar)\w*[^.!?\n]{0,100}\b(?:yetinme|ile sinirli kalma|yeterli degil)\b/.test(s)||/\b(?:do not|don't|never)\s+(?:just|only)\s+(?:change|tune|adjust)\s+(?:parameters|constants|settings)\b/.test(s);
}
