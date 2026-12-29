/**
 * Shared resource policy for PDF bytes entering either the chat composer or the file-reader tool.
 * Parsing stays in the browser; these limits prevent unbounded file, page and text work.
 */
export const PDF_ATTACHMENT_LIMITS = Object.freeze({
  maxBytes: 40 * 1024 * 1024,
  maxPages: 1_000,
  maxAttachmentTextChars: 5_000_000,
  maxFileTextChars: 200_000,
  scannedVisionPages: 3
});

export function assertPdfAttachmentSize(size: number): void {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('PDF_SIZE_INVALID');
  if (size > PDF_ATTACHMENT_LIMITS.maxBytes) throw new Error('PDF 40 MB sınırını aşıyor');
}

/** A valid PDF may contain more pages than we can process safely in one browser action. */
export function boundedPdfPageCount(pageCount: number): number {
  if (!Number.isSafeInteger(pageCount) || pageCount < 0) throw new Error('PDF_PAGE_COUNT_INVALID');
  return Math.min(pageCount, PDF_ATTACHMENT_LIMITS.maxPages);
}
