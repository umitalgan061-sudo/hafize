// Builds an editable PowerPoint .pptx from a small, validated slide list. No placeholders, macros, links,
// pictures or external parts: every shape is a plain text box or table that PowerPoint, Keynote, Google Slides
// and LibreOffice open as ordinary editable content.
import {packOfficeParts} from './office-zip.ts';
export const PPTX_MIME='application/vnd.openxmlformats-officedocument.presentationml.presentation';
export type Slide=
 {type:'title';title:string;subtitle?:string}|
 {type:'bullets';title:string;bullets:string[]}|
 {type:'table';title:string;rows:string[][]};
export type Presentation={slides:Slide[]};
const A='http://schemas.openxmlformats.org/drawingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',PM='http://schemas.openxmlformats.org/presentationml/2006/main',PR='http://schemas.openxmlformats.org/package/2006/relationships',CT='http://schemas.openxmlformats.org/package/2006/content-types';
const NS='xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+PM+'"';
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const PRESENTATION_ML='application/vnd.openxmlformats-officedocument.presentationml';
const MAX_SLIDES=30,MAX_BULLETS=10,MAX_ROWS=12,MAX_COLS=6,MAX_CHARS=11000;
const W=12192000,H=6858000,MARGIN=609600,BODY_TOP=1752600,BODY_H=4648200,INK='20252B',ACCENT='17365D',MUTED='5B6573',LINE='D0D7DE',HEADER_FILL='E8EEF5';
function invalid():never{throw Error('ARTIFACT_PRESENTATION_INVALID');}
function escapeText(value:string){
 return Array.from(value).filter(c=>{const n=c.codePointAt(0)!;return n===9||n===10||n===13||n>=32&&n<=0xd7ff||n>=0xe000&&n<=0xfffd||n>=0x10000&&n<=0x10ffff;}).join('').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
/** Accepts only {"slides":[...]} with the three slide kinds above and fixed limits. */
export function parsePresentation(value:unknown):Presentation{
 if(typeof value!=='string'||!value.length||value.length>12000)invalid();
 let data:unknown;try{data=JSON.parse(value);}catch{invalid();}
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==1||!('slides' in data)||!Array.isArray(data.slides)||!data.slides.length||data.slides.length>MAX_SLIDES)invalid();
 let chars=0;
 const str=(s:unknown,max:number,allowEmpty=false)=>{if(typeof s!=='string'||s.length>max||!allowEmpty&&!s.trim())invalid();chars+=s.length;if(chars>MAX_CHARS)invalid();return s;};
 const slides=data.slides.map((s:unknown):Slide=>{
  if(!s||typeof s!=='object'||Array.isArray(s)||!('type' in s))invalid();
  const keys=Object.keys(s);
  if(s.type==='title'){
   if(keys.some(k=>!['type','title','subtitle'].includes(k)))invalid();
   const title=str((s as {title?:unknown}).title,200);
   return 'subtitle' in s&&s.subtitle!==undefined?{type:'title',title,subtitle:str(s.subtitle,300)}:{type:'title',title};
  }
  if(s.type==='bullets'){
   if(keys.length!==3||!('bullets' in s)||!Array.isArray(s.bullets)||!s.bullets.length||s.bullets.length>MAX_BULLETS)invalid();
   return {type:'bullets',title:str((s as {title?:unknown}).title,200),bullets:s.bullets.map((b:unknown)=>str(b,300))};
  }
  if(s.type==='table'){
   if(keys.length!==3||!('rows' in s)||!Array.isArray(s.rows)||s.rows.length<2||s.rows.length>MAX_ROWS)invalid();
   const rows=s.rows.map((row:unknown)=>{if(!Array.isArray(row)||!row.length||row.length>MAX_COLS)invalid();return row.map(cell=>str(cell,120,true));});
   if(rows.some(row=>row.length!==rows[0]!.length))invalid();
   return {type:'table',title:str((s as {title?:unknown}).title,200),rows};
  }
  return invalid();
 });
 return {slides};
}
function run(text:string,size:number,color:string,bold=false){
 return '<a:r><a:rPr lang="tr-TR" sz="'+size+'"'+(bold?' b="1"':'')+' dirty="0"><a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill><a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>'+escapeText(text)+'</a:t></a:r>';
}
function paragraphs(text:string,size:number,color:string,bold=false,align='l'){
 return text.split(/\r\n|\r|\n/).map(line=>'<a:p><a:pPr algn="'+align+'"/>'+(line?run(line,size,color,bold):'')+'<a:endParaRPr lang="tr-TR" sz="'+size+'" dirty="0"/></a:p>').join('');
}
function textBox(id:number,name:string,x:number,y:number,cx:number,cy:number,body:string,anchor='t'){
 return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="'+anchor+'"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+body+'</p:txBody></p:sp>';
}
function accentBar(id:number){
 return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="Vurgu çizgisi"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+W+'" cy="91440"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="'+ACCENT+'"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>';
}
function slideTitle(text:string){return textBox(2,'Başlık',MARGIN,457200,W-2*MARGIN,1143000,paragraphs(text,3200,ACCENT,true),'b');}
function cell(text:string,header:boolean,size:number){
 const border=(side:string)=>'<a:'+side+' w="6350"><a:solidFill><a:srgbClr val="'+LINE+'"/></a:solidFill></a:'+side+'>';
 return '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>'+paragraphs(text,size,header?ACCENT:INK,header)+'</a:txBody><a:tcPr marL="91440" marR="91440" marT="45720" marB="45720">'+border('lnL')+border('lnR')+border('lnT')+border('lnB')+(header?'<a:solidFill><a:srgbClr val="'+HEADER_FILL+'"/></a:solidFill>':'<a:noFill/>')+'</a:tcPr></a:tc>';
}
function slideBody(slide:Slide){
 if(slide.type==='title')return accentBar(4)+textBox(2,'Başlık',MARGIN,2057400,W-2*MARGIN,1600200,paragraphs(slide.title,4400,ACCENT,true,'ctr'),'b')+(slide.subtitle?textBox(3,'Alt başlık',MARGIN,3810000,W-2*MARGIN,1143000,paragraphs(slide.subtitle,2400,MUTED,false,'ctr')):'');
 if(slide.type==='bullets'){
  const size=slide.bullets.length>7?1600:2000;
  const body=slide.bullets.map(b=>'<a:p><a:pPr marL="342900" indent="-342900"><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>'+run(b.replace(/\s*[\r\n]+\s*/g,' '),size,INK)+'</a:p>').join('');
  return accentBar(4)+slideTitle(slide.title)+textBox(3,'Maddeler',MARGIN,BODY_TOP,W-2*MARGIN,BODY_H,body);
 }
 const cols=slide.rows[0]!.length,colW=Math.floor((W-2*MARGIN)/cols),rowH=Math.min(457200,Math.floor(BODY_H/slide.rows.length)),size=slide.rows.length>8?1200:1400;
 const table='<a:tbl><a:tblPr firstRow="1"/><a:tblGrid>'+slide.rows[0]!.map(()=>'<a:gridCol w="'+colW+'"/>').join('')+'</a:tblGrid>'+slide.rows.map((row,i)=>'<a:tr h="'+rowH+'">'+row.map(c=>cell(c,i===0,size)).join('')+'</a:tr>').join('')+'</a:tbl>';
 const frame='<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Tablo"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="'+MARGIN+'" y="'+BODY_TOP+'"/><a:ext cx="'+colW*cols+'" cy="'+rowH*slide.rows.length+'"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'+table+'</a:graphicData></a:graphic></p:graphicFrame>';
 return accentBar(4)+slideTitle(slide.title)+frame;
}
const group='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const clrMap='<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
function theme(){
 const clr=(n:string,v:string)=>'<a:'+n+'><a:srgbClr val="'+v+'"/></a:'+n+'>';
 const fonts='<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
 const solid='<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
 const line='<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>';
 return xml+'<a:theme xmlns:a="'+A+'" name="Hafize"><a:themeElements><a:clrScheme name="Hafize"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'+clr('dk2',ACCENT)+clr('lt2','EEF2F6')+clr('accent1','2F5D8C')+clr('accent2','D9822B')+clr('accent3','3D8B5A')+clr('accent4','8C4A9E')+clr('accent5','C0392B')+clr('accent6','5B6573')+clr('hlink','1F5FA8')+clr('folHlink','6B4C9A')+'</a:clrScheme><a:fontScheme name="Hafize"><a:majorFont>'+fonts+'</a:majorFont><a:minorFont>'+fonts+'</a:minorFont></a:fontScheme><a:fmtScheme name="Hafize"><a:fillStyleLst>'+solid+solid+solid+'</a:fillStyleLst><a:lnStyleLst>'+line+line+line+'</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>'+solid+solid+solid+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
}
export function buildPptx(presentation:Presentation):Uint8Array<ArrayBuffer>{
 const {slides}=parsePresentation(JSON.stringify(presentation));
 const rel=(id:string,type:string,target:string)=>'<Relationship Id="'+id+'" Type="'+R+'/'+type+'" Target="'+target+'"/>';
 const rels=(body:string)=>xml+'<Relationships xmlns="'+PR+'">'+body+'</Relationships>';
 const n=slides.length,themeRel='rId'+(n+2);
 const parts:[string,string][]=[
  ['[Content_Types].xml',xml+'<Types xmlns="'+CT+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="'+PRESENTATION_ML+'.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="'+PRESENTATION_ML+'.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="'+PRESENTATION_ML+'.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/presProps.xml" ContentType="'+PRESENTATION_ML+'.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="'+PRESENTATION_ML+'.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="'+PRESENTATION_ML+'.tableStyles+xml"/>'+slides.map((_,i)=>'<Override PartName="/ppt/slides/slide'+(i+1)+'.xml" ContentType="'+PRESENTATION_ML+'.slide+xml"/>').join('')+'</Types>'],
  ['_rels/.rels',rels(rel('rId1','officeDocument','ppt/presentation.xml'))],
  ['ppt/presentation.xml',xml+'<p:presentation '+NS+' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+slides.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+2)+'"/>').join('')+'</p:sldIdLst><p:sldSz cx="'+W+'" cy="'+H+'"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr lang="tr-TR"/></a:lvl1pPr></p:defaultTextStyle></p:presentation>'],
  ['ppt/_rels/presentation.xml.rels',rels(rel('rId1','slideMaster','slideMasters/slideMaster1.xml')+slides.map((_,i)=>rel('rId'+(i+2),'slide','slides/slide'+(i+1)+'.xml')).join('')+rel(themeRel,'theme','theme/theme1.xml')+rel('rId'+(n+3),'presProps','presProps.xml')+rel('rId'+(n+4),'viewProps','viewProps.xml')+rel('rId'+(n+5),'tableStyles','tableStyles.xml'))],
  ['ppt/presProps.xml',xml+'<p:presentationPr '+NS+'/>'],
  ['ppt/viewProps.xml',xml+'<p:viewPr '+NS+'><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>'],
  ['ppt/tableStyles.xml',xml+'<a:tblStyleLst xmlns:a="'+A+'" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'],
  ['ppt/theme/theme1.xml',theme()],
  ['ppt/slideMasters/slideMaster1.xml',xml+'<p:sldMaster '+NS+'><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>'+group+'</p:spTree></p:cSld>'+clrMap+'<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>'],
  ['ppt/slideMasters/_rels/slideMaster1.xml.rels',rels(rel('rId1','slideLayout','../slideLayouts/slideLayout1.xml')+rel('rId2','theme','../theme/theme1.xml'))],
  ['ppt/slideLayouts/slideLayout1.xml',xml+'<p:sldLayout '+NS+' type="blank" preserve="1"><p:cSld name="Boş"><p:spTree>'+group+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'],
  ['ppt/slideLayouts/_rels/slideLayout1.xml.rels',rels(rel('rId1','slideMaster','../slideMasters/slideMaster1.xml'))],
 ];
 slides.forEach((slide,i)=>{
  parts.push(['ppt/slides/slide'+(i+1)+'.xml',xml+'<p:sld '+NS+'><p:cSld><p:spTree>'+group+slideBody(slide)+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>']);
  parts.push(['ppt/slides/_rels/slide'+(i+1)+'.xml.rels',rels(rel('rId1','slideLayout','../slideLayouts/slideLayout1.xml'))]);
 });
 return packOfficeParts(parts);
}
