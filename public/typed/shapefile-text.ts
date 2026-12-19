// A zipped Esri shapefile, read in the browser without a library: geometry type, feature count, extent and coordinate
// system from .shp and .prj, field names and the first rows from .dbf (.cpg names the text encoding). Hafize then
// answers questions about the layer; the file itself never leaves this device.
type Inflate=(bytes:Uint8Array)=>Promise<Uint8Array>;
async function inflateRaw(bytes:Uint8Array):Promise<Uint8Array>{
 const stream=new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
export const SHAPEFILE_LIMITS=Object.freeze({layers:5,rows:20,fields:40,inflated:64*1024*1024});
const SHAPE_TYPES:Readonly<Record<number,string>>={0:'Boş',1:'Nokta',3:'Çizgi',5:'Poligon',8:'Çoklu nokta',11:'Nokta (Z)',13:'Çizgi (Z)',15:'Poligon (Z)',18:'Çoklu nokta (Z)',21:'Nokta (M)',23:'Çizgi (M)',25:'Poligon (M)',28:'Çoklu nokta (M)',31:'Çoklu yama'};
type Entry={name:string;method:number;compressed:number;size:number;offset:number};
function directory(bytes:Uint8Array):Entry[]|null{
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
 for(let at=bytes.length-22;at>=Math.max(0,bytes.length-65_557);at--)if(view.getUint32(at,true)===0x06054b50){end=at;break;}
 if(end<0)return null;
 const count=view.getUint16(end+10,true);let cursor=view.getUint32(end+16,true);const out:Entry[]=[];const decoder=new TextDecoder();
 for(let i=0;i<count;i++){
  if(cursor+46>bytes.length||view.getUint32(cursor,true)!==0x02014b50)return null;
  const nameLength=view.getUint16(cursor+28,true);
  out.push({name:decoder.decode(bytes.subarray(cursor+46,cursor+46+nameLength)),method:view.getUint16(cursor+10,true),compressed:view.getUint32(cursor+20,true),size:view.getUint32(cursor+24,true),offset:view.getUint32(cursor+42,true)});
  cursor+=46+nameLength+view.getUint16(cursor+30,true)+view.getUint16(cursor+32,true);
 }
 return out;
}
async function unpack(bytes:Uint8Array,entry:Entry,inflate:Inflate):Promise<Uint8Array|null>{
 if(entry.size>SHAPEFILE_LIMITS.inflated)return null;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(entry.offset+30>bytes.length||view.getUint32(entry.offset,true)!==0x04034b50)return null;
 const start=entry.offset+30+view.getUint16(entry.offset+26,true)+view.getUint16(entry.offset+28,true);
 const raw=bytes.subarray(start,start+entry.compressed);
 const content=entry.method===0?raw:entry.method===8?await inflate(raw):null;
 return content&&content.length<=SHAPEFILE_LIMITS.inflated?content:null;
}
export type ShpHeader={type:string;bbox:[number,number,number,number]};
export function readShpHeader(shp:Uint8Array):ShpHeader|null{
 if(shp.length<100)return null;
 const v=new DataView(shp.buffer,shp.byteOffset,shp.byteLength);
 if(v.getInt32(0,false)!==9994||v.getInt32(28,true)!==1000)return null;
 const code=v.getInt32(32,true);
 return {type:SHAPE_TYPES[code]??'Bilinmeyen ('+code+')',bbox:[v.getFloat64(36,true),v.getFloat64(44,true),v.getFloat64(52,true),v.getFloat64(60,true)]};
}
function decoderFor(cpg:string|null,ldid:number):TextDecoder{
 const label=(cpg??'').trim().toLowerCase();
 const name=/utf-?8/.test(label)?'utf-8':/1254|turkish|iso-?8859-?9/.test(label)?'windows-1254':/1252/.test(label)?'windows-1252':ldid===0x57||ldid===0x03?'windows-1252':ldid===0x7d||ldid===0x79?'windows-1254':'';
 try{return new TextDecoder(name||'utf-8',{fatal:!name});}catch{return new TextDecoder('utf-8');}
}
export type DbfTable={count:number;fields:{name:string;type:string;length:number;decimals:number}[];rows:string[][];encoding:string};
export function readDbf(dbf:Uint8Array,cpg:string|null=null,maxRows:number=SHAPEFILE_LIMITS.rows):DbfTable|null{
 if(dbf.length<33)return null;
 const v=new DataView(dbf.buffer,dbf.byteOffset,dbf.byteLength);
 const count=v.getUint32(4,true),headerLength=v.getUint16(8,true),recordLength=v.getUint16(10,true);
 if(headerLength<33||headerLength>dbf.length||recordLength<1)return null;
 const ascii=new TextDecoder('latin1');const fields:DbfTable['fields']=[];
 for(let at=32;at+32<=headerLength&&dbf[at]!==0x0d&&fields.length<255;at+=32){
  const raw=dbf.subarray(at,at+11);const end=raw.indexOf(0);
  fields.push({name:ascii.decode(end<0?raw:raw.subarray(0,end)).trim(),type:String.fromCharCode(dbf[at+11]!),length:dbf[at+16]!,decimals:dbf[at+17]!});
 }
 let decoder=decoderFor(cpg,dbf[29]!);
 const decode=(b:Uint8Array)=>{try{return decoder.decode(b);}catch{decoder=new TextDecoder('windows-1254');return decoder.decode(b);}};
 const rows:string[][]=[];
 for(let r=0,at=headerLength;r<count&&rows.length<maxRows&&at+recordLength<=dbf.length;r++,at+=recordLength){
  if(dbf[at]===0x2a)continue;
  let offset=at+1;
  rows.push(fields.slice(0,SHAPEFILE_LIMITS.fields).map(f=>{const text=decode(dbf.subarray(offset,offset+f.length)).replace(/\0/g,'').trim();offset+=f.length;return text;}));
 }
 return {count,fields,rows,encoding:decoder.encoding};
}
export function prjName(wkt:string):string{
 return /^\s*(?:PROJCS|GEOGCS|PROJCRS|GEOGCRS|COMPD_CS)\["([^"]{1,120})"/.exec(wkt)?.[1]??'';
}
const num=(value:number)=>Number.isFinite(value)?String(Math.round(value*1e6)/1e6):'?';
/** The layers of a zipped shapefile as text, or null when the zip holds no .shp. */
export async function shapefileZipText(bytes:Uint8Array,inflate:Inflate=inflateRaw):Promise<string|null>{
 const entries=directory(bytes);if(!entries)return null;
 const byStem=new Map<string,Partial<Record<'shp'|'dbf'|'prj'|'cpg',Entry>>>();
 for(const entry of entries){const m=/^(?:.*\/)?([^/]+)\.(shp|dbf|prj|cpg)$/i.exec(entry.name);if(!m||entry.name.startsWith('__MACOSX/'))continue;const stem=entry.name.slice(0,entry.name.length-m[2]!.length-1);const set=byStem.get(stem)??{};set[m[2]!.toLowerCase() as 'shp']=entry;byStem.set(stem,set);}
 const layers=[...byStem.entries()].filter(([,set])=>set.shp);
 if(!layers.length)return null;
 const parts:string[]=[];const text=new TextDecoder();
 for(const [stem,set] of layers.slice(0,SHAPEFILE_LIMITS.layers)){
  const lines=[`Katman: ${stem.split('/').pop()} (shapefile)`];
  const shp=await unpack(bytes,set.shp!,inflate).catch(()=>null);
  const header=shp?readShpHeader(shp):null;
  if(header)lines.push(`Geometri türü: ${header.type}`,`Kapsam: x ${num(header.bbox[0])} – ${num(header.bbox[2])}, y ${num(header.bbox[1])} – ${num(header.bbox[3])}`);
  else lines.push(set.shp!.size>SHAPEFILE_LIMITS.inflated?'Geometri dosyası çok büyük olduğu için okunmadı.':'Geometri dosyası (.shp) okunamadı.');
  const prj=set.prj?await unpack(bytes,set.prj,inflate).catch(()=>null):null;
  const crs=prj?prjName(text.decode(prj)):'';
  lines.push(prj?`Koordinat sistemi: ${crs||'adı .prj içinde bulunamadı'}`:'Koordinat sistemi: .prj dosyası yok; koordinatların hangi sistemde olduğu bilinmiyor.');
  const cpg=set.cpg?await unpack(bytes,set.cpg,inflate).catch(()=>null):null;
  const dbf=set.dbf?await unpack(bytes,set.dbf,inflate).catch(()=>null):null;
  const table=dbf?readDbf(dbf,cpg?text.decode(cpg):null):null;
  if(table){
   lines.push(`Nesne sayısı: ${table.count}`,`Alanlar (${table.fields.length}): ${table.fields.slice(0,SHAPEFILE_LIMITS.fields).map(f=>`${f.name} (${f.type}${f.length}${f.decimals?','+f.decimals:''})`).join(', ')}${table.fields.length>SHAPEFILE_LIMITS.fields?' …':''}`);
   if(table.rows.length){lines.push(`İlk ${table.rows.length} kayıt (sekmeyle ayrılmış, ${table.encoding}):`,table.fields.slice(0,SHAPEFILE_LIMITS.fields).map(f=>f.name).join('\t'),...table.rows.map(r=>r.join('\t')));}
  }else lines.push(set.dbf?'Öznitelik tablosu (.dbf) okunamadı.':'Öznitelik tablosu (.dbf) yok.');
  parts.push(lines.join('\n'));
 }
 if(layers.length>SHAPEFILE_LIMITS.layers)parts.push(`Zip içinde ${layers.length - SHAPEFILE_LIMITS.layers} katman daha var; yalnız ilk ${SHAPEFILE_LIMITS.layers} katman okundu.`);
 return parts.join('\n\n');
}
