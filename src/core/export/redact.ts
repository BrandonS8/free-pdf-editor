import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import type { PDFDocument, PDFObject } from '@cantoo/pdf-lib';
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
  /** Receives the 1-based numbers of pages whose redaction threw (the box is only a visual cover there). */
  failedPages?: number[];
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
      opts.failedPages?.push(pageIndex + 1);
      warnings.push(
        `Redaction on page ${pageIndex + 1} could not remove the underlying content: ${(e as Error).message}`,
      );
    }
  }
  return warnings;
}

const nm = (n: string): PDFName => PDFName.of(n);

/** Keys that point away from the tree being deleted (pages, annotations, content streams). */
const FOREIGN_KEYS = new Set(['Pg', 'Obj', 'Stm', 'StmOwn', 'Dest', 'D', 'Parent']);

function collectOwned(pdfDoc: PDFDocument, root: PDFObject | undefined, protect: Set<string>): PDFRef[] {
  const ctx = pdfDoc.context;
  const seen = new Set<string>();
  const refs: PDFRef[] = [];
  const visit = (o: PDFObject | undefined, depth: number): void => {
    if (!o || depth > 200) return;
    if (o instanceof PDFRef) {
      if (seen.has(o.tag) || protect.has(o.tag)) return;
      seen.add(o.tag);
      refs.push(o);
      visit(ctx.lookup(o), depth + 1);
    } else if (o instanceof PDFDict) {
      for (const [k, v] of o.entries()) if (!FOREIGN_KEYS.has(k.decodeText())) visit(v, depth + 1);
    } else if (o instanceof PDFStream) visit(o.dict, depth + 1);
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) visit(o.get(i), depth + 1);
  };
  visit(root, 0);
  return refs;
}

/**
 * Remove document-level places where redacted text can survive outside the page content:
 * the outline (bookmark titles), the structure tree (/ActualText, /Alt, tagged text), /MarkInfo and
 * XMP metadata streams. The objects are deleted from the file, not just unlinked.
 * Returns true when something was removed.
 */
export function removeRedactionResidue(pdfDoc: PDFDocument): boolean {
  const ctx = pdfDoc.context;
  const cat = pdfDoc.catalog;
  const protect = new Set<string>();
  for (const p of pdfDoc.getPages()) protect.add(p.ref.tag);
  const rootRef = ctx.trailerInfo.Root;
  if (rootRef instanceof PDFRef) protect.add(rootRef.tag);
  let removed = false;
  for (const key of ['Outlines', 'StructTreeRoot']) {
    const raw = cat.get(nm(key));
    if (raw === undefined) continue;
    for (const r of collectOwned(pdfDoc, raw, protect)) ctx.delete(r);
    cat.delete(nm(key));
    removed = true;
  }
  if (cat.has(nm('MarkInfo'))) {
    cat.delete(nm('MarkInfo'));
    removed = true;
  }
  // The structure parent-tree indices on pages and annotations point into the deleted tree.
  for (const page of pdfDoc.getPages()) {
    page.node.delete(nm('StructParents'));
    const meta = page.node.get(nm('Metadata'));
    if (meta instanceof PDFRef) ctx.delete(meta);
    page.node.delete(nm('Metadata'));
    page.node.delete(nm('PieceInfo'));
    const an = page.node.lookupMaybe(nm('Annots'), PDFArray);
    if (an) {
      for (let i = 0; i < an.size(); i++) an.lookupMaybe(i, PDFDict)?.delete(nm('StructParent'));
    }
  }
  return removed;
}
