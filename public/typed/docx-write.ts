import {packOfficeParts} from './office-zip.ts';
export const DOCX_MIME='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export type WordBlock={type:'paragraph'|'heading'|'subheading'|'title'|'bullet';text:string}|{type:'table';rows:string[][]};
export type WordDocument={blocks:WordBlock[]};
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main', R='http://schemas.openxmlformats.org/officeDocument/2006/relationships', P='http://schemas.openxmlformats.org/package/2006/relationships', C='http://schemas.openxmlformats.org/package/2006/content-types';
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function escapeText(value:string){
 return Array.from(value).filter(c=>{const n=c.codePointAt(0)!;return n===9||n===10||n===13||n>=32&&n<=0xd7ff||n>=0xe000&&n<=0xfffd||n>=0x10000&&n<=0x10ffff;}).join('').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function run(text:string){
 return '<w:r>'+text.split(/(\r\n|\r|\n|\t)/).map(part=>part==='\t'?'<w:tab/>':/^[\r\n]+$/.test(part)?'<w:br/>':'<w:t xml:space="preserve">'+escapeText(part)+'</w:t>').join('')+'</w:r>';
}
function paragraph(text:string,style='Normal',bullet=false){
 return '<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'+(bullet?'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>':'')+'</w:pPr>'+run(text)+'</w:p>';
}
export function parseWordDocument(value:unknown):WordDocument{
 if(typeof value!=='string'||!value.length||value.length>12000)throw Error('ARTIFACT_DOCUMENT_INVALID');
 const data:unknown=JSON.parse(value);
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==1||!('blocks' in data)||!Array.isArray(data.blocks)||!data.blocks.length||data.blocks.length>100)throw Error('ARTIFACT_DOCUMENT_INVALID');
 let chars=0,cells=0;
 const str=(s:unknown)=>{if(typeof s!=='string'||s.length>4000)throw Error('ARTIFACT_DOCUMENT_INVALID');chars+=s.length;if(chars>10000)throw Error('ARTIFACT_DOCUMENT_INVALID');return s;};
 const blocks:WordBlock[]=data.blocks.map((b:unknown)=>{
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==2||!('type' in b))throw Error('ARTIFACT_DOCUMENT_INVALID');
  if(b.type==='table'){
   if(!('rows' in b)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>100)throw Error('ARTIFACT_DOCUMENT_INVALID');
   const rows=b.rows.map((row:unknown)=>{if(!Array.isArray(row)||!row.length||row.length>8)throw Error('ARTIFACT_DOCUMENT_INVALID');cells+=row.length;if(cells>500)throw Error('ARTIFACT_DOCUMENT_INVALID');return row.map(str);});
   if(rows.some(row=>row.length!==rows[0]!.length))throw Error('ARTIFACT_DOCUMENT_INVALID');
   return {type:'table',rows};
  }
  if(!['title','heading','subheading','paragraph','bullet'].includes(String(b.type))||!('text' in b))throw Error('ARTIFACT_DOCUMENT_INVALID');
  return {type:b.type as 'title'|'heading'|'subheading'|'paragraph'|'bullet',text:str(b.text)};
 });
 return {blocks};
}
export function buildDocx(doc:WordDocument):Uint8Array<ArrayBuffer>{
 const validated=parseWordDocument(JSON.stringify(doc));
 const content=validated.blocks.map(block=>{
  if(block.type==='table'){
   const width=Math.floor(9026/block.rows[0]!.length);
   return '<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(side=>'<w:'+side+' w:val="single" w:sz="4" w:color="D0D7DE"/>').join('')+'</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>'+block.rows[0]!.map(()=>'<w:gridCol w:w="'+width+'"/>').join('')+'</w:tblGrid>'+block.rows.map((row,idx)=>'<w:tr>'+(idx===0?'<w:trPr><w:tblHeader/></w:trPr>':'')+row.map(cell=>'<w:tc><w:tcPr><w:tcW w:w="'+width+'" w:type="dxa"/>'+(idx===0?'<w:shd w:fill="E8EEF5"/>':'')+'</w:tcPr>'+paragraph(cell,idx===0?'TableHeader':'Normal')+'</w:tc>').join('')+'</w:tr>').join('')+'</w:tbl>';
  }
  return paragraph(block.text,block.type==='title'?'Title':block.type==='heading'?'Heading1':block.type==='subheading'?'Heading2':'Normal',block.type==='bullet');
 }).join('');
 const style=(id:string,name:string,sz:number,color:string,bold=false,level?:number)=>'<w:style w:type="paragraph" w:styleId="'+id+'"'+(id==='Normal'?' w:default="1"':'')+'><w:name w:val="'+name+'"/>'+(id==='Normal'?'':'<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>')+'<w:pPr>'+(level!==undefined?'<w:keepNext/>':'')+'<w:spacing w:after="120"/>'+(level!==undefined?'<w:outlineLvl w:val="'+level+'"/>':'')+'</w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>'+(bold?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+sz+'"/><w:lang w:val="tr-TR"/></w:rPr></w:style>';
 const styles=xml+'<w:styles xmlns:w="'+W+'">'+style('Normal','Normal',22,'20252B')+style('Title','Title',38,'17365D',true)+style('Heading1','heading 1',30,'17365D',true,0)+style('Heading2','heading 2',26,'345678',true,1)+style('TableHeader','Table Header',22,'17365D',true)+'</w:styles>';
 const numbering=xml+'<w:numbering xmlns:w="'+W+'"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="360"/></w:tabs><w:ind w:left="360" w:hanging="240"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';
 return packOfficeParts([
  ['[Content_Types].xml',xml+'<Types xmlns="'+C+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="'+DOCX_MIME+'.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>'],
  ['_rels/.rels',xml+'<Relationships xmlns="'+P+'"><Relationship Id="rId1" Type="'+R+'/officeDocument" Target="word/document.xml"/></Relationships>'],
  ['word/document.xml',xml+'<w:document xmlns:w="'+W+'"><w:body>'+content+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>'],
  ['word/_rels/document.xml.rels',xml+'<Relationships xmlns="'+P+'"><Relationship Id="rId1" Type="'+R+'/styles" Target="styles.xml"/><Relationship Id="rId2" Type="'+R+'/numbering" Target="numbering.xml"/></Relationships>'],
  ['word/styles.xml',styles],['word/numbering.xml',numbering]
 ]);
}
