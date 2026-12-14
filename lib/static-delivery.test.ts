import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { createCompressedCache, pickEncoding, streamStaticFile, type StaticEncoding } from './static-delivery.ts';

describe('compressed static cache', () => {
  it('evicts least recently used bodies to stay under the byte limit', () => {
    const cache = createCompressedCache({ maxBytes: 10, maxEntries: 10, maxEntryBytes: 10 });
    cache.set('a', Buffer.alloc(4)); cache.set('b', Buffer.alloc(4));
    cache.get('a');
    cache.set('c', Buffer.alloc(4));
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBeDefined();
    expect(cache.stats()).toEqual({ entries: 2, bytes: 8 });
  });

  it('does not cache a body above the per-entry limit and respects the entry count', () => {
    const cache = createCompressedCache({ maxBytes: 100, maxEntries: 2, maxEntryBytes: 5 });
    expect(cache.set('big', Buffer.alloc(6))).toBe(false);
    cache.set('a', Buffer.alloc(1)); cache.set('b', Buffer.alloc(1)); cache.set('c', Buffer.alloc(1));
    expect(cache.stats().entries).toBe(2);
    cache.set('c', Buffer.alloc(3));
    expect(cache.stats()).toEqual({ entries: 2, bytes: 4 });
  });

  it('prefers brotli, then gzip', () => {
    expect(pickEncoding('gzip, deflate, br')).toBe('br');
    expect(pickEncoding('gzip')).toBe('gzip');
    expect(pickEncoding(undefined)).toBe('');
  });
});

describe('streaming static files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hafize-static-'));
  const file = join(dir, 'big.js');
  const content = Buffer.from('console.log("hafize");\n'.repeat(60_000));
  let server: Server; let base = '';
  beforeAll(async () => {
    writeFileSync(file, content);
    server = createServer((req, res) => {
      const encoding = (new URL(req.url || '/', 'http://x').searchParams.get('enc') || '') as StaticEncoding;
      void streamStaticFile({ filePath: req.url?.includes('missing') ? join(dir, 'nope.js') : file, res, headOnly: req.method === 'HEAD', size: content.length, contentType: 'text/javascript', encoding });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    base = 'http://127.0.0.1:' + (typeof address === 'object' && address ? address.port : 0);
  });
  afterAll(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

  const raw = async (path: string, method = 'GET') => {
    const response = await fetch(base + path, { method, headers: { 'accept-encoding': 'identity' } });
    return { response, body: Buffer.from(await response.arrayBuffer()) };
  };

  it('streams the file unchanged with its length', async () => {
    const { response, body } = await raw('/plain');
    expect(response.headers.get('content-length')).toBe(String(content.length));
    expect(body.equals(content)).toBe(true);
  });

  it('compresses on the fly with gzip or brotli', async () => {
    const http = await import('node:http');
    const get = (enc: string) => new Promise<{ headers: Record<string, unknown>; body: Buffer }>((resolve, reject) => {
      http.get(base + '/c?enc=' + enc, (res) => {
        const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
    const gz = await get('gzip');
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gz.body).equals(content)).toBe(true);
    const br = await get('br');
    expect(br.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(br.body).equals(content)).toBe(true);
    expect(br.body.length).toBeLessThan(content.length / 10);
  });

  it('sends headers only for HEAD', async () => {
    const { response, body } = await raw('/head', 'HEAD');
    expect(response.status).toBe(200);
    expect(body.length).toBe(0);
  });

  it('ends the response instead of throwing when the file disappears', async () => {
    await expect(raw('/missing')).rejects.toBeTruthy();
  });
});
