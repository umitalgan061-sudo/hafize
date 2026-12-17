// Common bounded OOXML ZIP packaging; internal fixed part names only.
const encoder=new TextEncoder();
const MAX_BYTES=8*1024*1024;
function crc32(bytes:Uint8Array){let c=0xffffffff;for(const byte of bytes){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
export function packOfficeParts(files:readonly [string,string][]):Uint8Array<ArrayBuffer>{
  const local:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0,dirSize=0;
  for(const [name,source] of files){
    const n=encoder.encode(name),data=encoder.encode(source),crc=crc32(data);
    const head=new Uint8Array(30),h=new DataView(head.buffer);
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,n.length,true);
    const entry=new Uint8Array(46),e=new DataView(entry.buffer);
    e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(8,0x800,true);e.setUint16(14,33,true);e.setUint32(16,crc,true);e.setUint32(20,data.length,true);e.setUint32(24,data.length,true);e.setUint16(28,n.length,true);e.setUint32(42,offset,true);
    local.push(head,n,data);central.push(entry,n);offset+=head.length+n.length+data.length;dirSize+=entry.length+n.length;
    if(offset+dirSize+22>MAX_BYTES)throw Error('Office çıktı boyutu 8 MB sınırını aşıyor.');
  }
  const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,dirSize,true);v.setUint32(16,offset,true);
  const out=new Uint8Array(offset+dirSize+22);let pos=0;for(const part of [...local,...central,end]){out.set(part,pos);pos+=part.length;}return out;
}
