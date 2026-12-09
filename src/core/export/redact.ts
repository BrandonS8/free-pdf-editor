import type { PDFDocument } from '@cantoo/pdf-lib';

/** A region to permanently remove from a page, in PDF user space (y-up). */
export interface RedactionRegion {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * TODO(content engine): remove text, vector paths and image pixels that intersect `regions`
 * from the page content streams. Until then export only paints an opaque box over the area, so
 * the underlying content is still present in the file.
 */
export function applyRedactions(_pdfDoc: PDFDocument, _regions: RedactionRegion[]): void {
  // intentionally a no-op
}
