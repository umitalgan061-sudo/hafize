// Only explicit current user requests opt into the local write tool.
import type {ArtifactFormat} from './artifact-store.ts';
export function explicitArtifactRequest(input:unknown):ArtifactFormat|null{
 if(typeof input!=='string'||input.length>6000)return null;
 const text=input.replace(/\[Ekli dosya:[^\]]*\]\(\/api\/documents\/doc_[a-f0-9]{20}\)/g,'').replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g,' ').replace(/"[^"\n]*"|“[^”\n]*”/g,' ').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
 const xlsx=/\b(?:excel|xlsx)\b/.test(text),docx=/\b(?:word|docx)\b/.test(text);
 if(xlsx===docx||/\b(?:nasil|nedir|ne demek|istemiyorum|olusturma|hazirlama|uretme|yapma)\b/.test(text))return null;
 return /\b(?:hazirla(?:mani|manizi)?|olustur(?:mani|manizi)?|uret(?:meni|menizi)?|donustur(?:meni|menizi)?|ver(?:meni|menizi)?|indirilebilir|yap(?:mani|manizi)?|create|generate|export)\b/.test(text)?(docx?'docx':'xlsx'):null;
}
export function explicitWorkbookRequest(input:unknown):boolean{return explicitArtifactRequest(input)==='xlsx';}
