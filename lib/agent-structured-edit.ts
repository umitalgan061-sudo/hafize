/** Source lines are immutable coordinates in a verified Git blob, not
 * instructions. All hunks are validated together before any source changes.
 * The server/writer still enforce repository, branch and SHA authorization. */
export type EditHunk={startLine:number;endLine:number;replacement:string};
export type StructuredEditResult={content:string;reason:null}|{content:null;reason:'invalid_shape'|'invalid_block'|'overlapping_edits'};
const MAX_SOURCE=96*1024, MAX_HUNKS=16, MAX_REPLACEMENT=64*1024;
const fail=(reason:'invalid_shape'|'invalid_block'|'overlapping_edits'):StructuredEditResult=>({content:null,reason});
export function numberedSource(source:string):string{
 return source.split('\n').map((line,index)=>(index+1)+': '+line).join('\n');
}
/** Range endpoints inclusive. Insert before a line using endLine=startLine-1.
 * Newlines are kept exactly as provided, including CRLF in untouched lines. */
export function applyStructuredEdit(source:string,value:unknown):StructuredEditResult{
 if(typeof source!=='string'||Buffer.byteLength(source)>MAX_SOURCE||source.includes('\0'))return fail('invalid_block');
 if(!value||typeof value!=='object'||Array.isArray(value))return fail('invalid_shape');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).length!==1||!Array.isArray(v.edits)||v.edits.length<1||v.edits.length>MAX_HUNKS)return fail('invalid_shape');
 const lines=source.split('\n'),hunks:EditHunk[]=[];
 let total=0;
 for(const raw of v.edits){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==3)return fail('invalid_shape');
  const {startLine,endLine,replacement}=raw as Record<string,unknown>;
  if(typeof startLine!=='number'||typeof endLine!=='number'||!Number.isSafeInteger(startLine)||!Number.isSafeInteger(endLine)||startLine<1||startLine>lines.length+1||endLine<startLine-1||endLine>lines.length||typeof replacement!=='string'||replacement.includes('\0'))return fail('invalid_block');
  total+=Buffer.byteLength(replacement);
  if(total>MAX_REPLACEMENT)return fail('invalid_block');
  if(endLine===startLine-1&&!replacement)return fail('invalid_block');
  hunks.push({startLine,endLine,replacement});
 }
 hunks.sort((a,b)=>a.startLine-b.startLine||a.endLine-b.endLine);
 for(let i=1;i<hunks.length;i++){
  const prior=hunks[i-1]!,next=hunks[i]!;
  if(next.startLine<=prior.endLine||next.startLine===prior.startLine)return fail('overlapping_edits');
 }
 for(const hunk of hunks.reverse()){
  const replacement=hunk.replacement===''?[]:hunk.replacement.split('\n');
  // Avoid spreading attacker-sized arrays onto the JS call stack.
  lines.splice(hunk.startLine-1,hunk.endLine-hunk.startLine+1);
  for(let i=replacement.length;i>0;i-=1024){const start=Math.max(0,i-1024);lines.splice(hunk.startLine-1,0,...replacement.slice(start,i));}
 }
 const content=lines.join('\n');
 if(!content.trim()||content===source||Buffer.byteLength(content)>MAX_SOURCE)return fail('invalid_block');
 return {content,reason:null};
}
