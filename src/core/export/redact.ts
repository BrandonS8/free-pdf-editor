import type { PDFDocument } from '@cantoo/pdf-lib';
import { redactRegions } from '../content';
import type { ImageProcessor } from '../content';

/** A region to permanently remove from a page, in PDF user space (y-up). */
export interface RedactionRegion {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ApplyRedactionsOptions {
  /** Re-encodes images the engine cannot edit itself (browser: see `createCanvasImageProcessor`). */
  imageProcessor?: ImageProcessor;
}

/**
 * Permanently remove text, image pixels, small vector paths and annotations under `regions` from
 * the page content (content engine). The opaque redaction box itself is drawn by the exporter.
 * Returns user-facing warnings.
 */
export async function applyRedactions(
  pdfDoc: PDFDocument,
  regions: RedactionRegion[],
  opts: ApplyRedactionsOptions = {},
): Promise<string[]> {
  const warnings: string[] = [];
  const byPage = new Map<number, RedactionRegion[]>();
  for (const r of regions) byPage.set(r.pageIndex, [...(byPage.get(r.pageIndex) ?? []), r]);
  for (const [pageIndex, list] of byPage) {
    try {
      const res = await redactRegions(
        pdfDoc,
        pageIndex,
        list.map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
        { imageProcessor: opts.imageProcessor },
      );
      for (const w of res.warnings) if (!warnings.includes(w)) warnings.push(w);
    } catch (e) {
      warnings.push(
        `Redaction on page ${pageIndex + 1} could not remove the underlying content: ${(e as Error).message}`,
      );
    }
  }
  return warnings;
}
