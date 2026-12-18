// Only explicit current user requests opt into the local write tool.
import type {ArtifactFormat} from './artifact-store.ts';
export function explicitArtifactRequest(input:unknown):ArtifactFormat|null{
 if(typeof input!=='string'||input.length>6000)return null;
 const text=input.replace(/\[Ekli dosya:[^\]]*\]\(\/api\/documents\/doc_[a-f0-9]{20}\)/g,'').replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g,' ').replace(/"[^"\n]*"|“[^”\n]*”/g,' ').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
 const found:ArtifactFormat[]=[];
 if(/\b(?:excel|xlsx)\b/.test(text))found.push('xlsx');
 if(/\b(?:word|docx)\b/.test(text))found.push('docx');
 if(/\b(?:powerpoint|pptx|slayt(?:i|lik|lar|lari|larini)?|slides?)\b|\bsunum(?:u|unu)?\s+(?:olarak|dosyasi|hazirla\w*|olustur\w*|yap\w*|uret\w*)\b/.test(text))found.push('pptx');
 if(/\bcsv\b/.test(text))found.push('csv');
 if(/\bmarkdown\b|\bmd dosya/.test(text))found.push('md');
 if(/\b(?:ics|ical|icalendar)\b|\btakvim dosyas|\btakvime (?:eklenebilir|aktarilabilir|aktarilacak|eklenecek) (?:bir )?dosya/.test(text))found.push('ics');
 if(/\bpdf['’]?(?:\s+(?:olarak|formatinda|dosyasi|halinde)|\s+(?:hazirla|olustur|uret|ver|yap)\w*|(?:e|ye|ya)\s+(?:donustur|cevir|aktar)\w*)/.test(text))found.push('pdf');
 if(/\bgeo ?json\b/.test(text))found.push('geojson');
 if(/\b(?:kml|google earth)\b/.test(text))found.push('kml');
 if(found.length!==1||/\b(?:nasil|nedir|ne demek|istemiyorum|olusturma|hazirlama|uretme|yapma)\b/.test(text))return null;
 return /\b(?:hazirla(?:r|mani|manizi)?|olustur(?:ur|mani|manizi)?|uret(?:ir|meni|menizi)?|donustur(?:ur|meni|menizi)?|cevir(?:ir|meni|menizi)?|ver(?:ir|meni|menizi)?|indirilebilir|yap(?:ar|mani|manizi)?|create|generate|export|make)\b/.test(text)?found[0]!:null;
}
export function explicitWorkbookRequest(input:unknown):boolean{return explicitArtifactRequest(input)==='xlsx';}
