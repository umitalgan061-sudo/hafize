import { createReadStream } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { constants as zlibConstants, createBrotliCompress, createGzip } from 'node:zlib';

/** Files at least this large are streamed from disk instead of read whole into memory. */
export const STATIC_STREAM_MIN_BYTES = 1024 * 1024;
/** Upper bound on memory held by cached compressed static bodies (Render Free has 512 MB). */
export const COMPRESS_CACHE_MAX_BYTES = 24 * 1024 * 1024;
/** A single compressed body larger than this is served but not cached. */
export const COMPRESS_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024;

export type StaticEncoding = 'br' | 'gzip' | '';

export function pickEncoding(acceptEncoding: unknown): StaticEncoding {
  const accepted = String(acceptEncoding || '').toLowerCase();
  return /\bbr\b/.test(accepted) ? 'br' : /\bgzip\b/.test(accepted) ? 'gzip' : '';
}

/** Least-recently-used cache bounded by total bytes as well as entry count. */
export function createCompressedCache({
  maxBytes = COMPRESS_CACHE_MAX_BYTES,
  maxEntries = 400,
  maxEntryBytes = COMPRESS_CACHE_MAX_ENTRY_BYTES
} = {}) {
  const entries = new Map<string, Buffer>();
  let bytes = 0;
  return {
    get(key: string): Buffer | undefined {
      const body = entries.get(key);
      if (body) { entries.delete(key); entries.set(key, body); }
      return body;
    },
    set(key: string, body: Buffer): boolean {
      if (body.length > maxEntryBytes || body.length > maxBytes) return false;
      const previous = entries.get(key);
      if (previous) { bytes -= previous.length; entries.delete(key); }
      while (entries.size && (bytes + body.length > maxBytes || entries.size >= maxEntries)) {
        const [oldestKey, oldest] = entries.entries().next().value as [string, Buffer];
        entries.delete(oldestKey);
        bytes -= oldest.length;
      }
      entries.set(key, body);
      bytes += body.length;
      return true;
    },
    stats() { return { entries: entries.size, bytes }; }
  };
}

/**
 * Sends a file by streaming it from disk, compressing on the fly when `encoding` is set.
 * Never throws: once headers are out, a read error or client disconnect just ends the response.
 */
export async function streamStaticFile({ filePath, res, headOnly, size, contentType, encoding }: {
  filePath: string; res: ServerResponse; headOnly: boolean; size: number; contentType: string; encoding: StaticEncoding;
}): Promise<void> {
  const headers: Record<string, string | number> = { 'Content-Type': contentType, Vary: 'Accept-Encoding' };
  if (encoding) headers['Content-Encoding'] = encoding;
  else headers['Content-Length'] = size;
  res.writeHead(200, headers);
  if (headOnly) { res.end(); return; }
  const encoder = encoding === 'br'
    ? createBrotliCompress({ params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } })
    : encoding === 'gzip' ? createGzip({ level: 6 }) : null;
  try {
    if (encoder) await pipeline(createReadStream(filePath), encoder, res);
    else await pipeline(createReadStream(filePath), res);
  } catch {
    if (!res.destroyed) res.destroy();
  }
}
