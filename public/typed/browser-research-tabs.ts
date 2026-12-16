import {embeddedBrowserUrl,MAX_BROWSER_TABS} from './browser-panel-state.ts';

// The latest explicit user turn is the only authority. A quoted instruction,
// an explanation, or a model/web-page message must not activate navigation.
export function browserResearchIntent(raw:unknown):boolean {
  if(typeof raw!=='string'||raw.length>1500||/[\r\n"\x60“”«»]/u.test(raw))return false;
  const s=raw.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim();
  if(/\b(?:acma|acmayin|acmadan|acmasin|harici|disarida|acma[yıi]|ornek|dedigimde|dersem|komut|nasil)\b/.test(s))return false;
  // Match a complete imperative clause, not just the end of the whole turn.
  // Refuse negated, quoted, hypothetical and external-browser instructions.
  const research=/\b(?:bul|bulup|arastir|arastirip|listele|karsilastir|incele|dogrula)\b/.test(s);
  // "Tarayıcımda aç" and "yan yana aç" name the same embedded tab panel. "Yan yana göster" alone
  // stays a chat comparison, so "göster" counts only with a tab or browser word.
  const open=/\b(?:(?:sekmeler(?:de|inde)|sekmede|tarayicimda|tarayicida|tarayicinda)\s+(?:ac|acar misin|acabilir misin|goster)|(?:yan yana|ayri ayri)\s+(?:ac|acar misin|acabilir misin)|sekmeleri\s+(?:gercekten\s+)?ac)(?=\s*(?:[.!?;,]|$|\bve\b|\blutfen\b|\bsonra\b))/.test(s);
  return research&&open&&!/\b(?:acmak|acilmasi|acmayi|acarsan|acinca|diyelim|varsayalim|acmasini|acmiyor|acabilir mi)\b/.test(s);
}
export const BROWSER_RESEARCH_LIMITS=Object.freeze({timeoutMs:120000,maxRounds:4,maxCallsPerRound:3});
export function researchReadTool(name:string):boolean{
 return ['web_search','web_page_read','web_page_render','exchange_rates'].includes(name);
}
/** Read-only research URL dates must not describe a completed stay. A
 * user explicitly requesting historical analysis can still read old sources;
 * the automatic tab flow never silently treats them as future availability. */
export function staleStayUrl(raw:string,today:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(today))return true;
  try{
    const u=new URL(raw);
    for(const [key,value] of u.searchParams){
      if(/^(?:checkin|check.?in.?date|checkout|check.?out.?date|arrival|departure|startdate|enddate)$/i.test(key)&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value<today)return true;
    }
    return false;
  }catch{return true;}
}
export function istanbulDate(now:Date=new Date()):string{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=(key:string)=>parts.find(p=>p.type===key)?.value??'';
  return get('year')+'-'+get('month')+'-'+get('day');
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
export function citedResearchTabs(answer:unknown,evidence:ReadonlySet<string>,origin:string,today=istanbulDate()):string[]{
  if(typeof answer!=='string'||!evidence.size)return [];
  const out:string[]=[];
  for(const match of answer.slice(0,50000).matchAll(/https:\/\/[^\s<>"\x60\])]+/gi)){
    const url=safeResultUrl(match[0].replace(/[.,;!?]+$/,''),origin);
    if(url&&!staleStayUrl(url,today)&&evidence.has(url)&&!out.includes(url))out.push(url);
    if(out.length>=MAX_BROWSER_TABS)break;
  }
  return out;
}
