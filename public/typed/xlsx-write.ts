// Dependency-free, bounded Office Open XML output. User strings are always literal
// inline strings (including formula-looking text); only our own ratio cell is a formula.
export type XlsxCell=string|number|boolean|null|{readonly ratio:true;readonly cached:number};
export type XlsxSheet={readonly name:string;readonly rows:readonly (readonly XlsxCell[])[]};
export const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_BYTES=8*1024*1024,MAX_CELLS=20000;
const encoder=new TextEncoder();
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
const CT='http://schemas.openxmlformats.org/package/2006/content-types';
function xml(s:string){
  // Escape literal Excel escape sequences before encoding; remove invalid XML characters.
  const clean=Array.from(s).filter(c=>{const n=c.codePointAt(0)!;return n===9||n===10||n===13||n>=32&&n<=0xd7ff||n>=0xe000&&n<=0xfffd||n>=0x10000&&n<=0x10ffff;}).join('');
  return clean.replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\r/g,'&#13;');
}
function column(index:number){let n=index+1,out='';while(n){n--;out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26);}return out;}
function crc32(bytes:Uint8Array){let c=0xffffffff;for(const byte of bytes){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function zip(files:readonly [string,string][]):Uint8Array<ArrayBuffer>{
  const local:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0,dirSize=0;
  for(const [name,source] of files){
    const n=encoder.encode(name),data=encoder.encode(source),crc=crc32(data);
    const head=new Uint8Array(30),h=new DataView(head.buffer);
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,n.length,true);
    const entry=new Uint8Array(46),e=new DataView(entry.buffer);
    e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(8,0x800,true);e.setUint16(14,33,true);e.setUint32(16,crc,true);e.setUint32(20,data.length,true);e.setUint32(24,data.length,true);e.setUint16(28,n.length,true);e.setUint32(42,offset,true);
    local.push(head,n,data);central.push(entry,n);offset+=head.length+n.length+data.length;dirSize+=entry.length+n.length;
    if(offset+dirSize+22>MAX_BYTES)throw Error('Excel çıktı boyutu 8 MB sınırını aşıyor.');
  }
  const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,dirSize,true);v.setUint32(16,offset,true);
  const out=new Uint8Array(offset+dirSize+22);let pos=0;for(const part of [...local,...central,end]){out.set(part,pos);pos+=part.length;}return out;
}
export function buildXlsx(sheets:readonly XlsxSheet[]):Uint8Array<ArrayBuffer>{
  if(!sheets.length||sheets.length>8)throw Error('Excel için 1–8 çalışma sayfası gerekli.');
  const seen=new Set<string>();let cells=0,chars=0;
  for(const s of sheets){
    const key=s.name.toLowerCase();if(!s.name.trim()||s.name.length>31||/[\\/:?*\[\]\x00-\x1f]/.test(s.name)||s.name.startsWith("'")||s.name.endsWith("'")||seen.has(key))throw Error('Geçersiz veya yinelenen sayfa adı.');
    seen.add(key);
    if(s.rows.length>10000)throw Error('Excel satır sınırı aşıldı.');
    for(const row of s.rows){
      cells+=row.length;if(cells>MAX_CELLS||row.length>512)throw Error('Excel hücre sınırı aşıldı.');
      for(const cell of row)if(typeof cell==='string'){chars+=cell.length;if(cell.length>32767||chars>1_000_000)throw Error('Excel metin sınırı aşıldı.');}
    }
  }
  const files:[string,string][]=[
    ['[Content_Types].xml',XML+'<Types xmlns="'+CT+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+XLSX_MIME.replace('.sheet','.sheet.main+xml')+'"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'],
    ['_rels/.rels',XML+'<Relationships xmlns="'+PKG+'"><Relationship Id="rId1" Type="'+REL+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml',XML+'<workbook xmlns="'+MAIN+'" xmlns:r="'+REL+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'],
    ['xl/_rels/workbook.xml.rels',XML+'<Relationships xmlns="'+PKG+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+REL+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>']
  ];
  for(const [i,s] of sheets.entries()){
    const rows=s.rows.map((row,ri)=>'<row r="'+(ri+1)+'">'+row.map((cell,ci)=>{
      const ref=column(ci)+(ri+1);
      if(cell===null)return '<c r="'+ref+'"/>';
      if(typeof cell==='number'){if(!Number.isFinite(cell))throw Error('Excel sayısı geçersiz.');return '<c r="'+ref+'"><v>'+cell+'</v></c>';}
      if(typeof cell==='boolean')return '<c r="'+ref+'" t="b"><v>'+(cell?1:0)+'</v></c>';
      if(typeof cell==='string')return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(cell)+'</t></is></c>';
      if(cell.ratio!==true||ci!==3||ri===0||typeof row[1]!=='number'||!row[1]||typeof row[2]!=='number'||!Number.isFinite(cell.cached)||cell.cached!==row[2]/row[1])throw Error('Geçersiz Excel ortalama hücresi.');
      return '<c r="'+ref+'"><f>C'+(ri+1)+'/B'+(ri+1)+'</f><v>'+cell.cached+'</v></c>';
    }).join('')+'</row>').join('');
    files.push(['xl/worksheets/sheet'+(i+1)+'.xml',XML+'<worksheet xmlns="'+MAIN+'"><sheetData>'+rows+'</sheetData></worksheet>']);
  }
  return zip(files);
}
