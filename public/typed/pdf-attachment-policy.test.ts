import { describe, expect, it } from 'vitest';
import {
  assertPdfAttachmentSize,
  boundedPdfPageCount,
  PDF_ATTACHMENT_LIMITS
} from './pdf-attachment-policy.ts';

describe('bounded PDF attachment policy', () => {
  it('accepts a PDF exactly at the documented byte limit', () => {
    expect(() => assertPdfAttachmentSize(PDF_ATTACHMENT_LIMITS.maxBytes)).not.toThrow();
  });

  it('rejects a PDF above 40 MiB before parsing or reading the full file', () => {
    expect(() => assertPdfAttachmentSize(PDF_ATTACHMENT_LIMITS.maxBytes + 1))
      .toThrow('PDF 40 MB sınırını aşıyor');
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])('rejects invalid byte size %s', (size) => {
    expect(() => assertPdfAttachmentSize(size)).toThrow('PDF_SIZE_INVALID');
  });

  it('caps text and file-reader page work without changing smaller documents', () => {
    expect(PDF_ATTACHMENT_LIMITS.maxAttachmentTextChars).toBe(5_000_000);
    expect(PDF_ATTACHMENT_LIMITS.maxFileTextChars).toBe(200_000);
    expect(boundedPdfPageCount(25)).toBe(25);
    expect(boundedPdfPageCount(PDF_ATTACHMENT_LIMITS.maxPages + 1)).toBe(PDF_ATTACHMENT_LIMITS.maxPages);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])('rejects invalid page count %s', (pages) => {
    expect(() => boundedPdfPageCount(pages)).toThrow('PDF_PAGE_COUNT_INVALID');
  });

  it('keeps scanned-PDF vision expansion explicitly limited to the first three pages', () => {
    expect(PDF_ATTACHMENT_LIMITS.scannedVisionPages).toBe(3);
  });
});
