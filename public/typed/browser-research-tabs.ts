import {embeddedBrowserUrl,MAX_BROWSER_TABS} from './browser-panel-state.ts';

// The latest explicit user turn is the only authority. A quoted instruction,
// an explanation, or a model/web-page message must not activate navigation.
export function browserResearchIntent(raw:unknown):boolean {
  if(typeof raw!=='string'||raw.length>1500||/[\r\n"\x60“”«»]/u.test(raw))return false;
  const s=raw.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim();
  if(/\b(?:acma|acmayin|acmadan|acmasin|harici|disarida|acma[yıi]|ornek|dedigimde|dersem|komut|nasil)\b/.test(s))return false;
  return /\b(?:bul|bulup|arastir|arastirip|listele|karsilastir|incele)\b/.test(s)
    && /\b(?:yan yana |ayri ayri |ayri |birden fazla )?sekmeler(?:de|inde)\s+(?:ac|acar misin|acabilir misin)(?:\s+(?:lutfen|ve goster))?[.!?]*$/.test(s);
}
export function safeResultUrl(raw:unknown,origin:string):string|null {
  const url=embeddedBrowserUrl(raw,origin);
  if(!url)return null;
  const u=new URL(url);
  // Never open credentials or bearer links from a research answer.
  if(u.hash||[...u.searchParams.keys()].some(k=>/token|secret|password|session|auth|signature|credential|api.?key|code/i.test(k)))return null;
  return u.href;
}
export function addReadEvidence(evidence:Set<string>,value:unknown,origin:string):void {
  if(evidence.size>=24||!value||typeof value!=='object')return;
  const url=safeResultUrl((value as {url?:unknown}).url,origin);
  if(url)evidence.add(url);
}
// Only exact URLs present in successful guarded web_page_read results AND
// cited by the final model answer are eligible. No inferred or fallback URLs.
export function citedResearchTabs(answer:unknown,evidence:ReadonlySet<string>,origin:string):string[]{
  if(typeof answer!=='string'||!evidence.size)return [];
  const out:string[]=[];
  for(const match of answer.slice(0,50000).matchAll(/https:\/\/[^\s<>"\x60\])]+/gi)){
    const url=safeResultUrl(match[0].replace(/[.,;!?]+$/,''),origin);
    if(url&&evidence.has(url)&&!out.includes(url))out.push(url);
    if(out.length>=MAX_BROWSER_TABS)break;
  }
  return out;
}
