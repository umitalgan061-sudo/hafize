import {applyStructuredEdit} from './agent-structured-edit.ts';
import {inspectAgentSource} from './agent-source-quality.ts';
import {inspectPythonTestDelta} from './agent-python-test-guard.ts';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
/**
 * Last-resort single-file proposal. The owner explicitly names the file;
 * the repository/branch comes from trusted receipts. No write occurs here.
 * A candidate is data, not authority, and still needs the existing writer.
 */
type Target={repository:string;branch:string;path:string};
type Patch={operation:'file';repository:string;branch:string;path:string;existingSha:string;message:string;find:string;replace:string};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function explicitFileEditPath(request:unknown):string|null{
 if(typeof request!=='string')return null;
 const paths=[...new Set(request.match(/(?<![\w./:@\\-])(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|mjs|cjs|ts|tsx|jsx|css|html|py|md)(?![\w./:@\\-])/g)??[])];
 if(paths.length!==1)return null;
 const path=paths[0]!;
 if(path.length>400||path.split('/').some(p=>p==='.'||p==='..'||p.startsWith('.')))return null;
 return path;
}
export function exactFileSnapshot(target:Target,value:unknown):{sha:string;content:string}|null{
 const v=obj(value);
 if(v.repository!==target.repository||v.ref!==target.branch||v.path!==target.path||v.truncated!==false||typeof v.sha!=='string'||!/^[a-f0-9]{40}$/i.test(v.sha)||typeof v.content!=='string'||!v.content.trim()||v.content.length>48000||v.startLine!==undefined||v.endLine!==undefined)return null;
 const bytes=Buffer.from(v.content,'utf8');
 if(typeof v.size!=='number'||bytes.length!==v.size||v.content.includes('\0')||bytes.toString('utf8')!==v.content)return null;
 // Verify the actual Git blob, not just the reported size and SHA shape.
 const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 if(blob!==v.sha.toLowerCase())return null;
 return {sha:blob,content:v.content};
}
export type PatchRejection='no_proposal'|'invalid_json'|'invalid_shape'|'invalid_block'|'missing_anchor'|'ambiguous_anchor'|'invalid_syntax'|'generation_incomplete'|'source_checker_unavailable'|'non_functional_edit'|'requirement_not_met'|'review_unavailable'|'overlapping_edits'|'redundant_edit'|'parameter_only'|'new_placeholder';
type PatchInspection={patch:Patch;reason:null}|{patch:null;reason:PatchRejection};
const reject=(reason:PatchRejection):PatchInspection=>({patch:null,reason});
function parsesScript(source:string):boolean{
 try{new Script(source);return true;}catch{return false;}
}
/** Only a classic JS baseline that parses can establish this syntax gate.
 * ES modules and other languages still rely on their own CI checks.
 * Script compilation never evaluates repository or model-generated code. */
export function inspectFilePatch(target:Target,snapshot:{sha:string;content:string},answer:unknown,checkSyntax=true):PatchInspection{
 if(typeof answer!=='string'||answer.length>65000)return reject('invalid_json');
 let raw=answer.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i,'');
 raw=raw.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
 let parsed:unknown;
 try{parsed=JSON.parse(raw);}catch{return reject('invalid_json');}
 if(parsed===null)return reject('no_proposal');
 const v=obj(parsed);
 if(Object.keys(v).length!==2||typeof v.find!=='string'||typeof v.replace!=='string')return reject('invalid_shape');
 const {find,replace}=v;
 if(!find.trim()||!replace.trim()||find===replace||find.length>16000||replace.length>24000||find.includes('\0')||replace.includes('\0'))return reject('invalid_block');
 const at=snapshot.content.indexOf(find);
 if(at<0)return reject('missing_anchor');
 if(snapshot.content.indexOf(find,at+1)>=0)return reject('ambiguous_anchor');
 const candidate=snapshot.content.slice(0,at)+replace+snapshot.content.slice(at+find.length);
 if(checkSyntax&&/\.(?:js|cjs)$/i.test(target.path)&&parsesScript(snapshot.content)&&!parsesScript(candidate))return reject('invalid_syntax');
 return {patch:{operation:'file',...target,existingSha:snapshot.sha,message:'Implement requested source improvement',find,replace},reason:null};
}
/** Complete file replacements are useful when a unique patch is too hard
 * for a provider to generate. Scope and SHA are supplied by the server,
 * not the candidate. The writer still validates the complete source. */
export function inspectFileEdit(target:Target,snapshot:{sha:string;content:string},answer:unknown,checkSyntax=true):{patch:Patch|{operation:'file';repository:string;branch:string;path:string;existingSha:string;message:string;content:string};reason:null}|{patch:null;reason:PatchRejection}{
 if(typeof answer!=='string'||answer.length>120000)return reject('invalid_json');
 let raw=answer.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i,'').replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
 let parsed:unknown;
 try{parsed=JSON.parse(raw);}catch{return reject('invalid_json');}
 const v=obj(parsed);
 if(Object.hasOwn(v,'edits')){
  const edited=applyStructuredEdit(snapshot.content,v);
  if(edited.content===null)return reject(edited.reason);
  if(checkSyntax&&/\.(?:js|cjs)$/i.test(target.path)&&parsesScript(snapshot.content)&&!parsesScript(edited.content))return reject('invalid_syntax');
  return {patch:{operation:'file',...target,existingSha:snapshot.sha,message:'Implement requested source improvement',content:edited.content},reason:null};
 }
 if(Object.keys(v).length===1&&typeof v.content==='string'){
  const content=v.content;
  if(!content.trim()||content===snapshot.content||content.length>96000||content.includes('\0'))return reject('invalid_block');
  if(checkSyntax&&/\.(?:js|cjs)$/i.test(target.path)&&parsesScript(snapshot.content)&&!parsesScript(content))return reject('invalid_syntax');
  return {patch:{operation:'file',...target,existingSha:snapshot.sha,message:'Implement requested source improvement',content},reason:null};
 }
 return inspectFilePatch(target,snapshot,answer,checkSyntax);
}
/** Materialize an exact verified edit locally. This prevents model-supplied
 * patch parameters from failing the writer's smaller anchor-size limit.
 * GitHub still enforces optimistic concurrency with the exact existingSha. */

// Retake's runtime configuration must not be replaced by a cosmetic metadata
// edit. A reviewer model cannot override this regression boundary.
export function retakeRuntimeMetaPreserved(target:Target,before:string,after:string):boolean{
 if(target.repository.toLowerCase()!=='umitalgan061-sudo/retake'||target.path!=='index.html')return true;
 const meta=(source:string,name:string)=>{
  const tags=source.match(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)||[];
  return tags.flatMap(tag=>{
   const key=tag.match(/\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
   if((key?.[1]??key?.[2]??key?.[3]??'').toLowerCase()!==name)return [];
   const value=tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
   return [value?.[1]??value?.[2]??value?.[3]??''];
  });
 };
 const old=meta(before,'retake-facefusion-base'),next=meta(after,'retake-facefusion-base');
 if(old.length&& (old.length!==next.length||old.some((value,i)=>value!==next[i])))return false;
 if(meta(after,'description').length>Math.max(1,meta(before,'description').length))return false;
 return true;
}

export async function prepareVerifiedFileProposal(target:Target,snapshot:{sha:string;content:string},answer:unknown):Promise<{patch:{operation:'file';repository:string;branch:string;path:string;existingSha:string;message:string;content:string};reason:null}|{patch:null;reason:PatchRejection|'source_checker_unavailable';invalidCandidate?:string}>{
 const proposal=inspectFileEdit(target,snapshot,answer,false);
 if(!proposal.patch)return {patch:null,reason:proposal.reason};
 const patch=proposal.patch;
 const content='content' in patch?patch.content:snapshot.content.replace(patch.find,()=>patch.replace);
 if(!content.trim()||content===snapshot.content||content.length>96*1024||Buffer.byteLength(content,'utf8')>96*1024)return {patch:null,reason:'invalid_block'};
 if(!retakeRuntimeMetaPreserved(target,snapshot.content,content))return {patch:null,reason:'requirement_not_met'};
 const quality=await inspectAgentSource(target.path,content);
 if(quality==='invalid')return {patch:null,reason:'invalid_syntax',invalidCandidate:content};
 if(quality==='unavailable')return {patch:null,reason:'source_checker_unavailable'};
 if(/(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/i.test(target.path)){
  const checked=await inspectPythonTestDelta(target.path,snapshot.content,content,[]);
  if(checked.status==='unavailable')return {patch:null,reason:'source_checker_unavailable'};
  if(checked.status==='invalid')return {patch:null,reason:'requirement_not_met'};
 }
 const prepared={operation:'file' as const,...target,existingSha:snapshot.sha,message:patch.message,content};
 if(JSON.stringify(prepared).length>128*1024)return {patch:null,reason:'invalid_block'};
 return {patch:prepared,reason:null};
}
export function validatedFilePatch(target:Target,snapshot:{sha:string;content:string},answer:unknown):Patch|null{
 return inspectFilePatch(target,snapshot,answer).patch;
}
export function patchRepairInstruction(reason:PatchRejection):string{
 const instructions:Record<PatchRejection,string>={
  no_proposal:'No safe proposal was supplied.',
  invalid_json:'Return a single complete JSON object, with properly escaped strings.',
  invalid_shape:'Return exactly two string keys: find and replace. Do not include other keys.',
  invalid_block:'Return a meaningful changed code block within the size limits; do not return identical or empty text.',
  missing_anchor:'Copy the find block verbatim from the provided source; do not reconstruct or paraphrase it.',
  ambiguous_anchor:'Choose a longer exact find block that occurs only once in the provided source.',
  invalid_syntax:'The complete candidate failed the language syntax or static name check. Preserve valid syntax, defined names and existing imports; never invent modules or variables.',
  generation_incomplete:'Use the numbered multi-hunk edits format. Return only changed lines, not copied original source or a full file. Implement the requested behavior, not a cosmetic fallback.',
  source_checker_unavailable:'The source checker was unavailable. Do not claim that the source passed validation.',
  non_functional_edit:'Do not change only comments or formatting. Implement the actual requested behavior in this file.',
  requirement_not_met:'The independent review found that the proposal does not implement the requested behavior or removes unrelated functionality. Produce a complete meaningful implementation, not placeholder comments or incidental tuning.',
  review_unavailable:'The review could not be completed. Try a different available model and do not claim verified functionality.',
  overlapping_edits:'Return non-overlapping edits using the original numbered source coordinates; combine overlapping changes into one hunk.',
  redundant_edit:'Do not add redundant syntax. Implement the requested missing behavior.',
  parameter_only:'The owner explicitly disallows parameter-only changes. Implement the relevant missing feature, not incidental tuning.',
  new_placeholder:'Do not introduce placeholder or TODO implementation markers in place of the requested behavior.'
 };
 return instructions[reason];
}

/** A truncated or filtered generation must never become a write, even
 * if the visible fragment happens to parse as JSON. Older compatible
 * streams omit the finish reason; the strict full JSON parser still applies. */
export function patchCompletionAccepted(reason:unknown):boolean{
 return reason===''||reason==='stop'||reason==='end_turn';
}

/** Small request-local context from trusted, complete read results. Sources
 * remain untrusted data; never include other repos, refs, or unrelated trees.
 * A verified write invalidates the previous snapshot of that path. */
export function createFileProposalContext(){
 const rows=new Map<string,{target:Target;sha:string;content:string}>();
 const key=(t:Target)=>JSON.stringify([t.repository,t.branch,t.path]);
 return {
  observeRead(value:unknown){
   const v=obj(value);
   if(typeof v.repository!=='string'||typeof v.ref!=='string'||typeof v.path!=='string')return;
   const target={repository:v.repository,branch:v.ref,path:v.path};
   const snapshot=exactFileSnapshot(target,value);
   if(!snapshot)return;
   const k=key(target);rows.delete(k);rows.set(k,{target,...snapshot});
   while(rows.size>12)rows.delete(rows.keys().next().value!);
  },
  observeWrite(value:unknown,verifiedCandidate?:unknown){
   const v=obj(value);
   if(v.action!=='file'||v.verified!==true||typeof v.repository!=='string'||typeof v.branch!=='string'||typeof v.path!=='string')return;
   const target={repository:v.repository,branch:v.branch,path:v.path};
   const k=key(target);rows.delete(k);
   // The scoped editor retains new content only when the immutable GitHub
   // read-back proves its exact blob. A guessed or stale candidate never
   // becomes context for the next file.
   const candidate=obj(verifiedCandidate);
   if(candidate.repository!==target.repository||candidate.branch!==target.branch||candidate.path!==target.path||typeof candidate.content!=='string')return;
   const content=candidate.content;
   const snapshot=exactFileSnapshot(target,{repository:target.repository,ref:target.branch,path:target.path,sha:v.blobSha,content,size:Buffer.byteLength(content,'utf8'),truncated:false});
   if(!snapshot)return;
   rows.set(k,{target,...snapshot});
   while(rows.size>12)rows.delete(rows.keys().next().value!);
  },
  interfaces(target:Target){
   const root=target.path.includes('/')?target.path.split('/')[0]:'';
   return [...rows.values()].filter(row=>row.target.repository===target.repository&&row.target.branch===target.branch&&row.target.path!==target.path&&(!root||row.target.path.startsWith(root+'/'))).map(row=>({path:row.target.path,sha:row.sha,content:row.content}));
  },
  related(target:Target){
   const root=target.path.includes('/')?target.path.split('/')[0]:'';
   if(!root)return [];
   const selected:{path:string;sha:string;content:string}[]=[];
   let remaining=24000;
   for(const row of [...rows.values()].reverse()){
    if(row.target.repository!==target.repository||row.target.branch!==target.branch||row.target.path===target.path||!row.target.path.startsWith(root+'/'))continue;
    if(row.content.length>remaining)continue;
    selected.push({path:row.target.path,sha:row.sha,content:row.content});remaining-=row.content.length;
    if(selected.length>=4)break;
   }
   return selected;
  }
 };
}
