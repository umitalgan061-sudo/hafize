import {posix} from 'node:path';
import type {StaticAsset} from './firebase-static-preview.ts';
import {containsSourcePlaintextCredential} from './plaintext-credential-policy.ts';
type Issue={file:string;code:string;severity:'error'|'warning';target?:string};
const MAX_ISSUES=150;
const TAG=/<([a-z][a-z0-9:-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
function attrs(raw:string){
 const result=new Map<string,string>();
 for(const match of raw.matchAll(/(?:^|\s)([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)){
  const key=match[1]!.toLowerCase();
  if(!result.has(key))result.set(key,match[2]??match[3]??match[4]??'');
 }
 return result;
}
function cleanHtml(value:string){
 return value.replace(/<!--[\s\S]*?-->/g,'').replace(/(<(?:script|style|textarea)\b[^>]*>)[\s\S]*?(<\/(?:script|style|textarea)\s*>)/gi,'$1$2');
}
function resolveLocal(file:string,raw:string){
 const text=raw.trim().replace(/&amp;/g,'&');
 if(!text||text.startsWith('//')||/^[a-z][a-z0-9+.-]*:/i.test(text))return null;
 if(/[\\\u0000-\u001f]/.test(text))return null;
 const hash=text.indexOf('#'),fragment=hash<0?'':text.slice(hash+1);
 let path=text.split(/[?#]/,1)[0]!;
 try{path=decodeURIComponent(path);}catch{return null;}
 if(/[\\\u0000-\u001f]/.test(path))return null;
 if(!path)return {path:file,fragment};
 const base=file.slice(7);
 const parts=(path.startsWith('/')?path.slice(1):posix.join(posix.dirname(base),path)).split('/');
 const resolved:string[]=[];
 for(const part of parts){if(!part||part==='.')continue;if(part==='..'){if(!resolved.length)return null;resolved.pop();}else resolved.push(part);}
 const local=resolved.join('/');
 return {path:'public/'+local,fragment};
}
export function auditStaticSite(assets:readonly StaticAsset[]){
 const issues:Issue[]=[];let errorCount=0,warningCount=0;
 const add=(file:string,code:string,severity:Issue['severity'],target?:string)=>{
  if(severity==='error')errorCount++;else warningCount++;
  if(issues.length<MAX_ISSUES)issues.push({file,code,severity,...(target?{target:target.slice(0,180)}:{})});
 };
 const files=new Map(assets.map(a=>[a.path,a.bytes]));
 const htmlIds=new Map<string,Set<string>>();
 const refs:{file:string;value:string;fragment:boolean}[]=[];
 let pages=0,links=0,bytes=0;
 for(const [file,data] of files){
  bytes+=data.length;
  let source:string;
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{add(file,'INVALID_UTF8','error');continue;}
  if(containsSourcePlaintextCredential(source,file)){add(file,'POSSIBLE_PLAINTEXT_CREDENTIAL','error');continue;}
  if(!file.endsWith('.html')&&!file.endsWith('.css'))continue;
  if(file.endsWith('.css')){
   for(const m of source.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi))refs.push({file,value:m[1]??m[2]??m[3]??'',fragment:false});
   continue;
  }
  pages++;
  const html=cleanHtml(source),ids=new Set<string>();htmlIds.set(file,ids);
  if(!/<!doctype\s+html\s*>/i.test(html))add(file,'DOCTYPE_MISSING','warning');
  if(!/<title\b[^>]*>\s*[^<\s][^<]*<\/title\s*>/i.test(html))add(file,'TITLE_MISSING','warning');
  let lang=false,viewport=false,description=false,h1=0;
  for(const tag of html.matchAll(TAG)){
   const name=tag[1]!.toLowerCase(),a=attrs(tag[2]!);
   if(name==='html'&&a.get('lang')?.trim())lang=true;
   if(name==='meta'&&a.get('name')?.toLowerCase()==='viewport'&&a.get('content')?.includes('width=device-width'))viewport=true;
   if(name==='meta'&&a.get('name')?.toLowerCase()==='description'&&a.get('content')?.trim())description=true;
   if(name==='h1')h1++;
   const id=a.get('id');
   if(id){if(ids.has(id))add(file,'DUPLICATE_ID','warning',id);ids.add(id);}
   if(name==='img'&&!a.has('alt'))add(file,'IMAGE_ALT_MISSING','warning');
   if(name==='base')add(file,'BASE_URL_MANUAL_REVIEW','warning');
   if(name==='form')add(file,'FORM_PRIVACY_REVIEW','warning');
   if(name==='iframe')add(file,'IFRAME_PRIVACY_REVIEW','warning');
   if(['a','link'].includes(name)&&a.has('href'))refs.push({file,value:a.get('href')!,fragment:name==='a'});
   if(['img','script','source','video','audio','iframe'].includes(name)&&a.has('src'))refs.push({file,value:a.get('src')!,fragment:false});
   if(name==='video'&&a.has('poster'))refs.push({file,value:a.get('poster')!,fragment:false});
  }
  if(!lang)add(file,'HTML_LANG_MISSING','warning');
  if(!viewport)add(file,'RESPONSIVE_VIEWPORT_MISSING','warning');
  if(!description)add(file,'META_DESCRIPTION_MISSING','warning');
  if(h1!==1)add(file,'H1_COUNT_REVIEW','warning');
 }
 if(!files.has('public/index.html')||!files.get('public/index.html')?.length)add('public/index.html','INDEX_MISSING','error');
 for(const ref of refs){
  const local=resolveLocal(ref.file,ref.value);
  if(!local)continue;
  links++;
  const path=[local.path,local.path.replace(/\/$/,'')+'/index.html',local.path+'.html'].find(p=>files.has(p));
  if(!path){add(ref.file,'LOCAL_RESOURCE_MISSING','warning',local.path);continue;}
  if(ref.fragment&&local.fragment&&htmlIds.has(path)){
   let fragment=local.fragment;try{fragment=decodeURIComponent(fragment);}catch{continue;}
   if(!htmlIds.get(path)!.has(fragment))add(ref.file,'LOCAL_ANCHOR_MISSING','warning',path+'#'+fragment);
  }
 }
 return {pages,files:files.size,bytes,localReferences:links,errorCount,warningCount,issues,truncated:errorCount+warningCount>issues.length,staticAuditPassed:errorCount===0&&warningCount===0,browserTested:false,legalComplianceVerified:false,externalLinksChecked:false,note:'Heuristic source-only audit. No scripts executed, no external URL fetched. Warnings need manual review; this is not a browser, accessibility certification or legal compliance test.'};
}
