import {applyStructuredEdit,numberedSource} from './agent-structured-edit.ts';
export type CodeContract='hunks_json'|'hunks_text'|'full_json'|'full_text';
/** A single unambiguous response grammar per attempt. Do not ask for one
 * grammar in the base prompt and a contradictory one in repair feedback. */
export function codeContract(attempt:number,previous:string|null,sourceLength=Infinity,path=''):CodeContract{
 // Compact Python files benefit from a complete source envelope: indentation
 // and numbered hunks were a repeated failure in actual practice tasks.
 if(/\.py$/i.test(path)&&sourceLength<=12_000&&(attempt===0||['invalid_block','invalid_shape','invalid_json','overlapping_edits','missing_anchor','ambiguous_anchor'].includes(previous??'')))return attempt%2===0?'full_text':'full_json';
 if(attempt===0)return 'hunks_json';
 // Small files can be rewritten without line-coordinate or JSON escaping
 // errors. Large sources keep the compact range-edit contract.
 if(attempt>=2&&sourceLength<=12_000&&attempt%2===0)return 'full_text';
 if(previous==='generation_incomplete'||previous==='invalid_json'||previous==='invalid_shape'||previous==='overlapping_edits')return attempt%2===1?'hunks_text':'hunks_json';
 return attempt%2===1?'hunks_text':'hunks_json';
}
export function contractInstruction(contract:CodeContract):string{
 if(contract==='hunks_text')return 'Output only raw line edit blocks, without JSON, Markdown or prose. First line: EDITS. For each hunk write a line @@ START:END @@ (integer original inclusive line numbers, e.g. @@ 3:5 @@), then the complete replacement source lines, then a line @@ END @@. Finish with a line DONE. To insert before line N use N:N-1; to delete write the end marker immediately after the header. No more than 16 non-overlapping hunks. Do not include line numbers in replacement. Never echo unchanged source. Output exactly NONE if no valid edit is possible.';
 if(contract==='full_text')return 'Return exactly the complete updated source between standalone lines SOURCE and END_SOURCE. Include all original imports and unrelated behavior. No Markdown, prose, line numbers, or tools. Output exactly NONE if no valid edit is possible.';
 if(contract==='full_json')return 'Return exactly one JSON object with a single string field content containing complete updated source, or null. No other keys, prose or tools.';
 return 'Return exactly one JSON object {"edits":[{"startLine":3,"endLine":5,"replacement":"new source"}]}, or null. Use 1–16 non-overlapping original inclusive line ranges. Insert before line N with endLine=N-1. Delete using empty replacement. Escape JSON strings. Do not echo unchanged source or include line numbers in replacement. No other keys, prose or Markdown.';
}
export function contractSource(contract:CodeContract,source:string):string{
 return contract==='full_json'||contract==='full_text'?source:numberedSource(source);
}
/** Converts an explicitly requested completed text envelope into the
 * existing validated JSON data shape. Never extracts arbitrary code or
 * repairs a truncated envelope. No source is executed. */
export function normalizeCodeProposal(contract:CodeContract,answer:unknown,source:string):string|null{
 if(typeof answer!=='string'||answer.length>120000)return null;
 const text=answer.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i,'');
 if(contract==='full_text'){
  if(text==='NONE')return 'null';
  const lines=text.split(/\r?\n/);
  if(lines.shift()!=='SOURCE'||lines.pop()!=='END_SOURCE'||lines.includes('END_SOURCE')||lines.includes('SOURCE'))return null;
  const content=lines.join('\n');
  if(!content.trim()||content.includes('\0')||Buffer.byteLength(content)>96*1024)return null;
  return JSON.stringify({content});
 }
 if(contract!=='hunks_text'){
  let parsed:unknown;
  try{parsed=JSON.parse(text.replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,'$1'));}catch{return null;}
  if(parsed===null)return 'null';
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return null;
  const row=parsed as Record<string,unknown>;
  if(contract==='full_json')return Object.keys(row).length===1&&typeof row.content==='string'?JSON.stringify(row):null;
  if(Object.keys(row).length!==1||!Array.isArray(row.edits))return null;
  // Preserve the downstream reason for invalid ranges and overlaps.
  return JSON.stringify(row);
 }
 if(text==='NONE')return 'null';
 const lines=text.split(/\r?\n/);
 if(lines.shift()!=='EDITS'||lines.pop()!=='DONE')return null;
 const edits:{startLine:number;endLine:number;replacement:string}[]=[];
 let i=0;
 while(i<lines.length){
  const h=lines[i++]?.match(/^@@ (\d{1,6}):(\d{1,6}) @@$/);
  if(!h||edits.length>=16)return null;
  const replacement:string[]=[];
  while(i<lines.length&&lines[i]!=='@@ END @@'){
   if(lines[i]!.startsWith('@@ '))return null;
   replacement.push(lines[i++]!);
  }
  if(lines[i++]!=='@@ END @@')return null;
  edits.push({startLine:Number(h[1]),endLine:Number(h[2]),replacement:replacement.join('\n')});
 }
 const candidate={edits};
 if(applyStructuredEdit(source,candidate).content===null)return null;
 return JSON.stringify(candidate);
}
