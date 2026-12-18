// Writes a simple A4 PDF from the same validated blocks as the Word file (title, headings, paragraphs, bullets,
// tables). It uses the two Helvetica fonts every PDF reader has, with Turkish letters mapped into the encoding, so
// no font file is embedded and nothing in the file runs, links or loads anything.
import {parseWordDocument,type WordDocument} from '../public/typed/docx-write.ts';
export const PDF_MIME='application/pdf';
const PAGE_W=595.28,PAGE_H=841.89,MARGIN=56,BOTTOM=60,CONTENT_W=PAGE_W-2*MARGIN;
// Helvetica advance widths (1/1000 em) for WinAnsi codes 32-126, from the standard font metrics.
const ASCII=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const ASCII_BOLD=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
// Characters beyond ASCII: [code in the font's encoding, regular width, bold width]. Ğ, İ, Ş, ğ, ı, ş replace
// unused WinAnsi codes through the font's /Differences, the same places Windows-1254 puts them.
const EXTRA:Readonly<Record<string,[number,number,number]>>={
 'Ç':[199,722,722],'ç':[231,500,556],'Ö':[214,778,778],'ö':[246,556,611],'Ü':[220,722,722],'ü':[252,556,611],
 'Â':[194,667,722],'â':[226,556,556],'Î':[206,278,278],'î':[238,278,278],'Û':[219,722,722],'û':[251,556,611],
 'Ğ':[208,778,778],'ğ':[240,556,611],'İ':[221,278,278],'ı':[253,278,278],'Ş':[222,667,667],'ş':[254,500,556],
 'é':[233,556,556],'É':[201,667,667],'è':[232,556,556],'à':[224,556,556],'ä':[228,556,556],'Ä':[196,667,722],
 '€':[128,556,556],'–':[150,556,556],'—':[151,1000,1000],'‘':[145,222,278],'’':[146,222,278],'“':[147,333,500],'”':[148,333,500],
 '•':[149,350,350],'…':[133,1000,1000],'°':[176,400,400],'·':[183,278,278],'×':[215,584,584],'±':[177,584,584],'½':[189,834,834],'§':[167,556,556]
};
const DIFFERENCES='[208 /Gbreve 221 /Idotaccent /Scedilla 240 /gbreve 253 /dotlessi /scedilla]';
type Glyph={code:number;width:number};
function glyph(ch:string,bold:boolean):Glyph{
 const n=ch.codePointAt(0)!;
 if(n>=32&&n<=126)return {code:n,width:(bold?ASCII_BOLD:ASCII)[n-32]!};
 const extra=EXTRA[ch];
 if(extra)return {code:extra[0],width:bold?extra[2]:extra[1]};
 return {code:63,width:bold?611:556};
}
const clean=(text:string)=>text.replace(/\t/g,'    ').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'');
const width=(text:string,size:number,bold:boolean)=>Array.from(text).reduce((sum,ch)=>sum+glyph(ch,bold).width,0)*size/1000;
/** Greedy word wrap; a word longer than the line is broken by characters. */
function wrap(text:string,size:number,bold:boolean,max:number):string[]{
 const lines:string[]=[];
 for(const para of clean(text).split(/\r\n|\r|\n/)){
  let line='';
  for(const word of para.split(/ +/)){
   const candidate=line?line+' '+word:word;
   if(width(candidate,size,bold)<=max){line=candidate;continue;}
   if(line)lines.push(line);
   line='';
   let piece='';
   for(const ch of word){if(width(piece+ch,size,bold)>max&&piece){lines.push(piece);piece='';}piece+=ch;}
   line=piece;
  }
  lines.push(line);
 }
 return lines;
}
const hex=(text:string,bold:boolean)=>'<'+Array.from(text).map(ch=>glyph(ch,bold).code.toString(16).padStart(2,'0')).join('')+'>';
const num=(n:number)=>Number(n.toFixed(2)).toString();
function textOp(text:string,x:number,y:number,size:number,bold:boolean,gray=0.13){
 return 'BT /'+(bold?'F2':'F1')+' '+num(size)+' Tf '+num(gray)+' g '+num(x)+' '+num(y)+' Td '+hex(text,bold)+' Tj ET\n';
}
class Pages{
 readonly pages:string[]=[];
 private ops='';
 y=PAGE_H-MARGIN;
 constructor(){}
 private flush(){this.pages.push(this.ops);this.ops='';this.y=PAGE_H-MARGIN;}
 /** Starts a new page unless height fits below the current position. */
 room(height:number){if(this.y-height<BOTTOM&&this.y<PAGE_H-MARGIN)this.flush();}
 add(op:string){this.ops+=op;}
 finish(){if(this.ops||!this.pages.length)this.flush();return this.pages;}
}
function block(pages:Pages,text:string,size:number,bold:boolean,indent=0,before=0,after=6,gray=0.13,bullet=false){
 const lead=size*1.35,lines=wrap(text,size,bold,CONTENT_W-indent);
 pages.y-=before;
 lines.forEach((line,i)=>{
  pages.room(lead);
  pages.y-=lead;
  if(bullet&&i===0)pages.add(textOp('•',MARGIN+indent-11,pages.y+size*0.3,size,false,gray));
  if(line)pages.add(textOp(line,MARGIN+indent,pages.y+size*0.3,size,bold,gray));
 });
 pages.y-=after;
}
function table(pages:Pages,rows:string[][]){
 const cols=rows[0]!.length,colW=CONTENT_W/cols,size=9.5,lead=size*1.3,pad=4;
 const layout=(row:string[],header:boolean)=>{const cells=row.map(c=>wrap(c,size,header,colW-2*pad));return {cells,height:Math.max(...cells.map(c=>c.length))*lead+2*pad};};
 const header=layout(rows[0]!,true),maxRow=PAGE_H-MARGIN-BOTTOM-header.height;
 const draw=(row:{cells:string[][];height:number},isHeader:boolean)=>{
  pages.room(row.height);
  const top=pages.y;
  if(isHeader)pages.add('0.91 0.93 0.96 rg '+num(MARGIN)+' '+num(top-row.height)+' '+num(CONTENT_W)+' '+num(row.height)+' re f\n');
  row.cells.forEach((lines,c)=>{lines.forEach((line,i)=>{if(line)pages.add(textOp(line,MARGIN+c*colW+pad,top-pad-(i+1)*lead+size*0.3,size,isHeader,isHeader?0.09:0.13));});});
  pages.add('0.82 0.84 0.87 RG 0.5 w '+Array.from({length:cols},(_,c)=>num(MARGIN+c*colW)+' '+num(top-row.height)+' '+num(colW)+' '+num(row.height)+' re').join(' ')+' S\n');
  pages.y=top-row.height;
 };
 pages.room(header.height+lead*2);
 draw(header,true);
 for(const row of rows.slice(1)){
  const laid=layout(row,false);
  if(laid.height>maxRow){
   // A row taller than a page is written as "header: value" paragraphs, so no text is cut.
   row.forEach((cellText,c)=>block(pages,rows[0]![c]+': '+cellText,10,false,0,c?0:6,2));
   continue;
  }
  const before=pages.pages.length;
  pages.room(laid.height);
  if(pages.pages.length!==before)draw(header,true);
  draw(laid,false);
 }
 pages.y-=10;
}
function utf16(text:string){const units=Array.from(text.slice(0,200)).join('');let out='<FEFF';for(let i=0;i<units.length;i++)out+=units.charCodeAt(i).toString(16).padStart(4,'0');return out+'>';}
export function buildPdf(doc:WordDocument,title='Hafize'):Uint8Array{
 const {blocks}=parseWordDocument(JSON.stringify(doc));
 const pages=new Pages();
 for(const b of blocks){
  if(b.type==='table'){table(pages,b.rows);continue;}
  if(b.type==='title')block(pages,b.text,20,true,0,0,10,0.09);
  else if(b.type==='heading')block(pages,b.text,15,true,0,8,4,0.09);
  else if(b.type==='subheading')block(pages,b.text,12.5,true,0,6,3,0.2);
  else if(b.type==='bullet')block(pages,b.text,11,false,16,0,3,0.13,true);
  else block(pages,b.text,11,false,0,0,6);
 }
 const contents=pages.finish();
 const total=contents.length;
 const objects:string[]=[];
 const fontObj=(name:string)=>'<< /Type /Font /Subtype /Type1 /BaseFont /'+name+' /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences '+DIFFERENCES+' >> >>';
 objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
 objects[3]=fontObj('Helvetica');objects[4]=fontObj('Helvetica-Bold');
 objects[5]='<< /Title '+utf16(title)+' /Producer (Hafize) >>';
 const kids:string[]=[];
 contents.forEach((ops,i)=>{
  const footer=textOp((i+1)+' / '+total,PAGE_W/2-10,30,8.5,false,0.45);
  const stream=ops+footer;
  const pageId=6+i*2,contentId=pageId+1;
  kids.push(pageId+' 0 R');
  objects[pageId]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+num(PAGE_W)+' '+num(PAGE_H)+'] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+contentId+' 0 R >>';
  objects[contentId]='<< /Length '+Buffer.byteLength(stream,'latin1')+' >>\nstream\n'+stream+'endstream';
 });
 objects[2]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+total+' >>';
 let out='%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
 const offsets:number[]=[];
 for(let id=1;id<objects.length;id++){offsets[id]=Buffer.byteLength(out,'latin1');out+=id+' 0 obj\n'+objects[id]+'\nendobj\n';}
 const xref=Buffer.byteLength(out,'latin1');
 out+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
 out+='trailer\n<< /Size '+objects.length+' /Root 1 0 R /Info 5 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return new Uint8Array(Buffer.from(out,'latin1'));
}
