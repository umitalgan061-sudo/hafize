import {GPT_OSS_120B} from './model-ids.ts';
import {applyStructuredEdit,numberedSource} from './agent-structured-edit.ts';
export type CodeContract='hunks_json'|'hunks_text'|'full_json'|'full_text'|'anchor_json';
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
 if(contract==='anchor_json')return 'Return exactly one JSON object with two string keys find and replace. Copy a unique complete existing block verbatim into find, and its improved replacement into replace. Use raw source, not line numbers. Preserve surrounding behavior. No other keys or prose. Return null only if no safe change is possible.';
 if(contract==='hunks_text')return 'Output only raw line edit blocks, without JSON, Markdown or prose. First line: EDITS. For each hunk write a line @@ START:END @@ (integer original inclusive line numbers, e.g. @@ 3:5 @@), then the complete replacement source lines, then a line @@ END @@. Finish with a line DONE. To insert before line N use N:N-1; to delete write the end marker immediately after the header. No more than 16 non-overlapping hunks. Do not include line numbers in replacement. Never echo unchanged source. Output exactly NONE if no valid edit is possible.';
 if(contract==='full_text')return 'Return exactly the complete updated source between standalone lines SOURCE and END_SOURCE. Include all original imports and unrelated behavior. No Markdown, prose, line numbers, or tools. Output exactly NONE if no valid edit is possible.';
 if(contract==='full_json')return 'Return exactly one JSON object with a single string field content containing complete updated source, or null. No other keys, prose or tools.';
 return 'Return exactly one JSON object {"edits":[{"startLine":3,"endLine":5,"replacement":"new source"}]}, or null. Use 1–16 non-overlapping original inclusive line ranges. Insert before line N with endLine=N-1. Delete using empty replacement. Escape JSON strings. Do not echo unchanged source or include line numbers in replacement. No other keys, prose or Markdown.';
}
export function contractSource(contract:CodeContract,source:string):string{
 return contract==='full_json'||contract==='full_text'||contract==='anchor_json'?source:numberedSource(source);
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
  if(contract==='anchor_json')return Object.keys(row).length===2&&typeof row.find==='string'&&typeof row.replace==='string'?JSON.stringify(row):null;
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

/** Per-provider contracts deliberately differ in a race. The dedicated
 * model's successful synthetic coding probe uses the full JSON envelope;
 * large sources use a unique exact anchor rather than an entire rewrite.
 * Explicit single-grammar parsing and all downstream gates remain mandatory. */
export function deliveryCodeContract(model:string,attempt:number,previous:string|null,sourceLength:number,path:string,dedicated:boolean):CodeContract{
 if(dedicated&&model===GPT_OSS_120B){
  if(attempt===0)return sourceLength<=12000?'full_json':'anchor_json';
  if(previous==='invalid_shape'||previous==='no_proposal'||previous==='invalid_json')return sourceLength<=12000?'anchor_json':'hunks_json';
  return sourceLength<=12000?'full_text':'hunks_json';
 }
 if(previous==='invalid_shape'||previous==='no_proposal')return sourceLength<=12000?'full_json':'anchor_json';
 return codeContract(attempt,previous,sourceLength,path);
}
/** Optional concrete starting points for an owner-authorized broad Retake
 * task, only if the actual source contains the relevant implementation.
 * These are review goals, never a pre-written patch or a permission grant. */
export function retakeSourceGoal(repository:string,path:string,source:string):string{
 if(repository.toLowerCase()!=='umitalgan061-sudo/retake')return '';
 if(path==='src/engine.js'&&source.includes('export function formatElapsed(')&&source.includes('Math.floor(Number(seconds) || 0)'))return 'Concrete functional goal: formatElapsed currently permits Infinity to reach arithmetic and can display nonnumeric time. Handle nonfinite input safely, preserving the existing mm:ss behavior for ordinary values. Inspect the other time formatter for related malformed-input behavior.';
 if(path==='src/depth.js'&&source.includes('export function normalizeDepth(')&&source.includes('return minutes;'))return 'Concrete functional goal: normalizeDepth can return an invalid fallback, and depthMinutes exposes a mutable engine-owned array. Ensure fallback is a valid supported depth and return independent validated duration values without changing supported-depth or benchmark behavior.';
 if(path==='src/diagnostics.js'&&source.includes('export function scrub(')&&source.includes('SECRET_NAME'))return 'Concrete functional goal: diagnostic values may contain credential-bearing URL fragments or inline token/password assignments even when the header name is harmless. Improve redaction of these explicit credential patterns in scrub without changing numeric evidence, quality revision markers or existing path redaction. Never include actual secrets.';
 return '';
}

/** One extra attempt on an already responsive dedicated model, with a
 * genuinely different envelope. Never repeat a timeout or a valid refusal
 * outside an owner-authorized broad task. No retry may reuse a write. */
export function mayRetryDedicatedCode(previous:string|null,previousModel:string|null,dedicated:boolean,broad:boolean,retried:boolean):boolean{
 return dedicated&&broad&&!retried&&previousModel===GPT_OSS_120B&&['invalid_shape','invalid_json','no_proposal','invalid_syntax','invalid_block','missing_anchor','ambiguous_anchor'].includes(previous??'');
}
