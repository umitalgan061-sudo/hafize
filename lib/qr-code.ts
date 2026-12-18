// QR codes built on this server from text the user gives, with no network call. The payload is encoded
// as UTF-8 bytes (qrcode-generator's own conversion keeps only the low byte of each character, which
// would corrupt Turkish letters), and the result is a GIF for display plus a scalable SVG for print.
import qrcode from 'qrcode-generator';

export const QR_LIMITS=Object.freeze({maxBytes:1200,cellSize:8,margin:4});
const LEVELS=new Set(['L','M','Q','H']);
export class QrCodeError extends Error {
  readonly code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
export type QrCode={readonly gif:Buffer;readonly svg:string;readonly modules:number;readonly level:'L'|'M'|'Q'|'H';readonly bytes:number};

export function buildQr(args:{readonly text?:unknown;readonly errorCorrection?:unknown}):QrCode{
 const text=typeof args.text==='string'?args.text.replace(/\r\n?/g,'\n'):'';
 if(!text.trim())throw new QrCodeError('QR_TEXT_INVALID','QR kodu için boş olmayan bir metin veya adres gerekli.');
 const utf8=Buffer.from(text,'utf8');
 if(utf8.length>QR_LIMITS.maxBytes)throw new QrCodeError('QR_TEXT_TOO_LONG','Metin '+utf8.length+' bayt; QR kodu telefonda güvenle okunsun diye sınır '+QR_LIMITS.maxBytes+' bayt. Daha kısa bir metin veya adres verin.');
 const level=(typeof args.errorCorrection==='string'&&LEVELS.has(args.errorCorrection)?args.errorCorrection:'M') as QrCode['level'];
 const code=qrcode(0,level);
 // One character per UTF-8 byte, so the library's low-byte conversion yields exactly these bytes.
 code.addData(String.fromCharCode(...utf8),'Byte');
 try{code.make();}catch{throw new QrCodeError('QR_TEXT_TOO_LONG','Metin bu hata düzeltme düzeyinde tek QR koduna sığmıyor; düzeyi L yapın veya metni kısaltın.');}
 const dataUrl=code.createDataURL(QR_LIMITS.cellSize,QR_LIMITS.margin*QR_LIMITS.cellSize);
 const gif=Buffer.from(dataUrl.slice(dataUrl.indexOf(',')+1),'base64');
 const svg=code.createSvgTag({cellSize:QR_LIMITS.cellSize,margin:QR_LIMITS.margin*QR_LIMITS.cellSize,scalable:true});
 return {gif,svg:svg.includes('xmlns=')?svg:svg.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" '),modules:code.getModuleCount(),level,bytes:utf8.length};
}
