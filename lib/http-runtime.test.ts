import { describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import { readJson, requestJsonAcceptsSse, sendJson, startSse, writeSseEvent, setSecurityHeaders } from './http-runtime.ts';

function responseStub() {
  const headers = new Map<string, string>();
  let body = '';
  let status = 0;
  return {
    headers,
    get body() { return body; },
    get status() { return status; },
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writable: true,
    setHeader(name: string, value: string) { headers.set(name, value); },
    // Like Node, headersSent flips as soon as writeHead runs.
    writeHead(value: number, headersArg: Record<string, string>) { status = value; this.headersSent = true; for (const [name, header] of Object.entries(headersArg)) headers.set(name, header); },
    write(chunk: string) { body += chunk; return true; },
    end(chunk = '') { body += chunk; this.writableEnded = true; },
  } as unknown as import('node:http').ServerResponse;
}

describe('http runtime', () => {
  it('parses bounded JSON bodies and rejects non-objects', async () => {
    const req = Readable.from(['{"ok":true}']) as unknown as import('node:http').IncomingMessage;
    await expect(readJson(req)).resolves.toEqual({ ok: true });
    const bad = Readable.from(['[]']) as unknown as import('node:http').IncomingMessage;
    await expect(readJson(bad)).rejects.toMatchObject({ code: 'INVALID_JSON_BODY', status: 400 });
  });

  it('enforces body size limits', async () => {
    const req = Readable.from(['12345']) as unknown as import('node:http').IncomingMessage;
    await expect(readJson(req, 3)).rejects.toMatchObject({ code: 'BODY_TOO_LARGE', status: 413 });
  });

  it('writes no-store JSON with security headers', () => {
    const res = responseStub();
    sendJson(res, 200, { ok: true });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.body).toBe('{"ok":true}');
  });

  it('writes SSE headers and named events', () => {
    const res = responseStub();
    startSse(res);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');
    expect(writeSseEvent(res, 'test', { ok: true })).toBe(true);
    expect(res.body).toContain('event: test');
    expect(res.body).toContain('{"ok":true}');
  });

  it('detects SSE clients case-insensitively', () => {
    const req = { headers: { accept: 'application/json, Text/Event-Stream' } } as import('node:http').IncomingMessage;
    expect(requestJsonAcceptsSse(req)).toBe(true);
  });
});

it('permits HTTPS frames only on the designated browser-panel shell without weakening other directives',()=>{
 const normal=responseStub(),panel=responseStub();
 setSecurityHeaders(normal);setSecurityHeaders(panel,false,false,true);
 const normalCsp=normal.headers.get('Content-Security-Policy')!,panelCsp=panel.headers.get('Content-Security-Policy')!;
 expect(panelCsp).toBe(normalCsp.replace("connect-src 'self' https: wss:;","connect-src 'self' https: wss: http://127.0.0.1:18787;")+'; frame-src https:');
 expect(normalCsp).not.toContain('http://127.0.0.1:18787');
 expect(normalCsp).not.toContain('frame-src');
 expect(panelCsp).toContain("frame-ancestors 'none'");
 expect(panelCsp).toContain("form-action 'self'");
 expect(panel.headers.get('X-Frame-Options')).toBe('DENY');
 expect(panel.headers.get('Referrer-Policy')).toBe('no-referrer');
 expect(panel.headers.get('Permissions-Policy')).toContain('geolocation=()');
});

it('sends HSTS for this host only when running on Render',()=>{
 const before=process.env.RENDER;
 try{
  delete process.env.RENDER;const local=responseStub();setSecurityHeaders(local);expect(local.headers.get('Strict-Transport-Security')).toBeUndefined();
  process.env.RENDER='true';const live=responseStub();setSecurityHeaders(live);expect(live.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
 }finally{if(before===undefined)delete process.env.RENDER;else process.env.RENDER=before;}
});
