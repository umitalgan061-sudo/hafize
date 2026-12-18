// Plain downloadable files Hafize can hand over besides Office documents: a CSV table, a Markdown note and an
// iCalendar (.ics) file the owner imports into any calendar app themselves. Each input is a small, strictly
// validated JSON object; nothing here reaches a calendar, a mailbox or another service.
import {randomBytes} from 'node:crypto';
export type TextFormat='csv'|'md'|'ics';
export const TEXT_MIME:Readonly<Record<TextFormat,string>>=Object.freeze({csv:'text/csv; charset=utf-8',md:'text/markdown; charset=utf-8',ics:'text/calendar; charset=utf-8'});
const encoder=new TextEncoder();
function invalid(format:TextFormat):never{throw Error(format==='csv'?'ARTIFACT_TABLE_INVALID':format==='md'?'ARTIFACT_TEXT_INVALID':'ARTIFACT_CALENDAR_INVALID');}
function object(value:unknown,format:TextFormat,keys:readonly string[],required:readonly string[]):Record<string,unknown>{
 if(typeof value!=='string'||!value.length||value.length>12000)invalid(format);
 let data:unknown;try{data=JSON.parse(value);}catch{invalid(format);}
 if(!data||typeof data!=='object'||Array.isArray(data))invalid(format);
 const record=data as Record<string,unknown>;
 if(Object.keys(record).some(k=>!keys.includes(k))||required.some(k=>!(k in record)))invalid(format);
 return record;
}
const clean=(text:string)=>Array.from(text).filter(c=>{const n=c.codePointAt(0)!;return n===9||n===10||n===13||n>=32&&n!==127;}).join('');

/** CSV for spreadsheet apps: UTF-8 with BOM, semicolons and decimal commas by default as Turkish Excel expects. */
export function buildCsv(json:unknown):Uint8Array{
 const data=object(json,'csv',['rows','delimiter'],['rows']);
 const delimiter=data.delimiter===undefined?';':data.delimiter;
 if(delimiter!==';'&&delimiter!==',')invalid('csv');
 const rows=data.rows;
 if(!Array.isArray(rows)||rows.length<1||rows.length>2000)invalid('csv');
 let cells=0;
 const lines=rows.map(row=>{
  if(!Array.isArray(row)||!row.length||row.length>64)invalid('csv');
  cells+=row.length;if(cells>20000)invalid('csv');
  return row.map((cell:unknown)=>{
   if(cell===null)return '';
   if(typeof cell==='number'){if(!Number.isFinite(cell))invalid('csv');const s=String(cell);return delimiter===';'?s.replace('.',','):s;}
   if(typeof cell==='boolean')return cell?'DOĞRU':'YANLIŞ';
   if(typeof cell!=='string'||cell.length>2000)invalid('csv');
   let text=clean(cell);
   // A cell that a spreadsheet would run as a formula is kept as text.
   if(/^[=+\-@\t\r]/.test(text)&&!/^[+-]?\d+(?:[.,]\d+)?$/.test(text))text="'"+text;
   return /["\r\n]/.test(text)||text.includes(delimiter)?'"'+text.replace(/"/g,'""')+'"':text;
  }).join(delimiter);
 });
 return encoder.encode('\uFEFF'+lines.join('\r\n')+'\r\n');
}

export function buildMarkdown(json:unknown):Uint8Array{
 const data=object(json,'md',['markdown'],['markdown']);
 if(typeof data.markdown!=='string'||!data.markdown.trim()||data.markdown.length>11000)invalid('md');
 return encoder.encode(clean(data.markdown).replace(/\r\n?/g,'\n').replace(/\n*$/,'\n'));
}

type CalendarEvent={title:string;start:string;end?:string;allDay?:boolean;location?:string;description?:string;reminderMinutes?:number};
const LOCAL=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
/** Milliseconds of a wall-clock time in an IANA zone, found by correcting the zone's offset twice (covers DST edges). */
function zonedToUtc(parts:number[],zone:string):number{
 const [y,mo,d,h,mi]=parts as [number,number,number,number,number];
 const wall=Date.UTC(y,mo-1,d,h,mi);
 const offset=(at:number)=>{
  const f=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(at));
  const get=(type:string)=>Number(f.find(p=>p.type===type)!.value);
  return Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'))-at;
 };
 let utc=wall-offset(wall);utc=wall-offset(utc);
 return utc;
}
function parseLocal(value:unknown):{parts:number[];dateOnly:boolean}{
 const m=typeof value==='string'?LOCAL.exec(value):null;
 if(!m)invalid('ics');
 const parts=[Number(m[1]),Number(m[2]),Number(m[3]),Number(m[4]??0),Number(m[5]??0)];
 const check=new Date(Date.UTC(parts[0]!,parts[1]!-1,parts[2]!,parts[3]!,parts[4]!));
 if(parts[0]!<2000||parts[0]!>2100||check.getUTCMonth()!==parts[1]!-1||check.getUTCDate()!==parts[2]||parts[3]!>23||parts[4]!>59)invalid('ics');
 return {parts,dateOnly:m[4]===undefined};
}
const stamp=(ms:number)=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const day=(parts:number[])=>String(parts[0]).padStart(4,'0')+String(parts[1]).padStart(2,'0')+String(parts[2]).padStart(2,'0');
const icsText=(text:string)=>clean(text).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r\n?|\n/g,'\\n');
/** RFC 5545 folding: lines over 75 octets continue on the next line after one space, never inside a character. */
function fold(line:string){
 const out:string[]=[];let current='',size=0;
 for(const ch of line){const n=encoder.encode(ch).length;if(size+n>(out.length?74:75)){out.push(current);current='';size=0;}current+=ch;size+=n;}
 out.push(current);return out.join('\r\n ');
}
/** An .ics file with up to 50 events. Times are wall-clock times in timeZone (default Europe/Istanbul), written in UTC. */
export function buildIcs(json:unknown,now=Date.now()):Uint8Array{
 const data=object(json,'ics',['events','timeZone'],['events']);
 const zone=data.timeZone===undefined?'Europe/Istanbul':data.timeZone;
 if(typeof zone!=='string'||zone.length>64)invalid('ics');
 try{new Intl.DateTimeFormat('en-US',{timeZone:zone});}catch{invalid('ics');}
 if(!Array.isArray(data.events)||!data.events.length||data.events.length>50)invalid('ics');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hafize//Takvim dosyasi//TR','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
 for(const raw of data.events){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))invalid('ics');
  const e=raw as Record<string,unknown>;
  if(Object.keys(e).some(k=>!['title','start','end','allDay','location','description','reminderMinutes'].includes(k)))invalid('ics');
  const text=(v:unknown,max:number,required=false)=>{if(v===undefined&&!required)return undefined;if(typeof v!=='string'||v.length>max||required&&!v.trim())invalid('ics');return v;};
  const event:CalendarEvent={title:text(e.title,200,true)!,start:'',location:text(e.location,300),description:text(e.description,2000)};
  if(e.allDay!==undefined&&typeof e.allDay!=='boolean')invalid('ics');
  if(e.reminderMinutes!==undefined&&(!Number.isInteger(e.reminderMinutes)||(e.reminderMinutes as number)<0||(e.reminderMinutes as number)>40320))invalid('ics');
  const start=parseLocal(e.start),end=e.end===undefined?null:parseLocal(e.end);
  const allDay=e.allDay===true||start.dateOnly&&(!end||end.dateOnly);
  if(!allDay&&(start.dateOnly||end&&end.dateOnly))invalid('ics');
  lines.push('BEGIN:VEVENT','UID:'+randomBytes(12).toString('hex')+'@hafize','DTSTAMP:'+stamp(now));
  if(allDay){
   const first=Date.UTC(start.parts[0]!,start.parts[1]!-1,start.parts[2]!);
   const last=end?Date.UTC(end.parts[0]!,end.parts[1]!-1,end.parts[2]!):first;
   if(last<first||last-first>366*86400000)invalid('ics');
   const after=new Date(last+86400000);
   lines.push('DTSTART;VALUE=DATE:'+day(start.parts),'DTEND;VALUE=DATE:'+day([after.getUTCFullYear(),after.getUTCMonth()+1,after.getUTCDate()]));
  }else{
   const from=zonedToUtc(start.parts,zone),to=end?zonedToUtc(end.parts,zone):from+3600000;
   if(to<=from||to-from>31*86400000)invalid('ics');
   lines.push('DTSTART:'+stamp(from),'DTEND:'+stamp(to));
  }
  lines.push('SUMMARY:'+icsText(event.title));
  if(event.location)lines.push('LOCATION:'+icsText(event.location));
  if(event.description)lines.push('DESCRIPTION:'+icsText(event.description));
  if(e.reminderMinutes!==undefined)lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+icsText(event.title),'TRIGGER:-PT'+e.reminderMinutes+'M','END:VALARM');
  lines.push('END:VEVENT');
 }
 lines.push('END:VCALENDAR');
 return encoder.encode(lines.map(fold).join('\r\n')+'\r\n');
}
export function buildTextArtifact(format:TextFormat,json:unknown,now=Date.now()):Uint8Array{
 return format==='csv'?buildCsv(json):format==='md'?buildMarkdown(json):buildIcs(json,now);
}
