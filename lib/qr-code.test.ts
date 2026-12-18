import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { QrCodeError, QR_LIMITS, buildQr } from './qr-code.ts';
import { executeNvidiaToolCall, getAllowedNvidiaTools } from './tool-runtime.ts';
import { loadAgentRegistry, resolveAgent } from './agent-runtime.mjs';

const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const code=(fn:()=>unknown)=>{try{fn();}catch(error){expect(error).toBeInstanceOf(QrCodeError);return (error as QrCodeError).code;}return null;};

describe('qr_create', () => {
  // These two images were decoded with OpenCV 5.1 QRCodeDetector and gave back exactly the input text,
  // Turkish letters included; the hashes pin that output so an encoding change cannot slip through.
  it('encodes Turkish text as UTF-8 and stays byte-for-byte stable', () => {
    const text='Ankara Büyükşehir — ÇĞİÖŞÜ çğıöşü https://example.org/?a=1';
    const q=buildQr({text});
    expect(q.bytes).toBe(Buffer.byteLength(text,'utf8'));
    expect(q.level).toBe('M');
    expect(q.gif.subarray(0,6).toString('latin1')).toBe('GIF87a');
    expect(sha(q.gif)).toBe('2df7205ba03cf8268827847146201e0473d11352d81cee8b1c39f255d7f39769');
    const h=buildQr({text:'Şube',errorCorrection:'H'});
    expect(h.modules).toBe(21);
    expect(sha(h.gif)).toBe('0784d25cf5fbdac473fb2c3d8c7d7cfaa92eac7f724d1e8efc57c4cf79b09472');
  });

  it('gives a self-contained SVG with no script or external reference', () => {
    const q=buildQr({text:'https://example.org/a?b=<c>&d="e"'});
    expect(q.svg.startsWith('<svg')).toBe(true);
    expect(q.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(q.svg).not.toMatch(/<script|href=|on\w+=|<c>/i);
    expect(q.svg).toContain(`viewBox="0 0 ${(q.modules+2*QR_LIMITS.margin)*QR_LIMITS.cellSize} `);
  });

  it('refuses empty and oversized text and defaults an unknown level to M', () => {
    expect(code(()=>buildQr({text:'   '}))).toBe('QR_TEXT_INVALID');
    expect(code(()=>buildQr({text:42}))).toBe('QR_TEXT_INVALID');
    expect(code(()=>buildQr({text:'ş'.repeat(601)}))).toBe('QR_TEXT_TOO_LONG');
    // 1200 bytes still fit the highest correction level (version 40-H holds 1273 bytes).
    expect(buildQr({text:'a'.repeat(1200),errorCorrection:'H'}).modules).toBeGreaterThan(160);
    expect(buildQr({text:'x',errorCorrection:'Z'}).level).toBe('M');
  });

  it('is offered to Hafize only with the service wired and passes its error code to the model', async () => {
    const hafize=resolveAgent(await loadAgentRegistry(),'hafize-general')!;
    expect(getAllowedNvidiaTools(hafize,{}).map(t=>t.function.name)).not.toContain('qr_create');
    const services={qrCreate:async(args:Record<string,unknown>)=>{const q=buildQr(args);return {modules:q.modules};}};
    expect(getAllowedNvidiaTools(hafize,{services}).map(t=>t.function.name)).toContain('qr_create');
    const call=(args:unknown)=>executeNvidiaToolCall(hafize,{id:'q1',type:'function',function:{name:'qr_create',arguments:JSON.stringify(args)}},{services});
    expect((await call({text:'merhaba'})).ok).toBe(true);
    const bad=await call({text:' '});
    expect(bad.ok).toBe(false);expect(bad.error).toBe('QR_TEXT_INVALID');
  });
});
