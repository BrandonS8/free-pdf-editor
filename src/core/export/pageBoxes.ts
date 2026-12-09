/**
 * Page-level geometry applied at export: cropping (CropBox) and resizing (page scaled into a new
 * page size via an embedded page). Runs after objects have been painted, so object coordinates
 * (which are relative to the ORIGINAL view box) stay valid while painting.
 */
import { PDFName, degrees } from '@cantoo/pdf-lib';
import type { PDFDocument, PDFPage } from '@cantoo/pdf-lib';
import type { PageRef } from '../../model/types';

export interface PageBoxOptions {
  /** Also set the MediaBox to the crop (so viewers that ignore CropBox agree). */
  cropMediaBox?: boolean;
  /** True when the export embeds editor state (a cropped page then shifts recovered objects). */
  embedState?: boolean;
  /** Used to limit the re-open warning to pages that have editable objects. */
  pageHasObjects?: (pageId: string) => boolean;
}

export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Model crop rect (y-down, relative to the view box) -> PDF rect (y-up), given the view box. */
export function cropToPdfRect(crop: { x: number; y: number; w: number; h: number }, box: PdfRect): PdfRect {
  return { x: box.x + crop.x, y: box.y + box.height - crop.y - crop.h, width: crop.w, height: crop.h };
}

/** Scale and centre a `w x h` region into a `tw x th` page (uniform scale, contain). */
export function fitInto(w: number, h: number, tw: number, th: number): { scale: number; x: number; y: number; width: number; height: number } {
  const scale = Math.min(tw / w, th / h);
  const width = w * scale;
  const height = h * scale;
  return { scale, x: (tw - width) / 2, y: (th - height) / 2, width, height };
}

const isFull = (crop: NonNullable<PageRef['crop']>, box: PdfRect): boolean =>
  crop.x <= 0.01 && crop.y <= 0.01 && Math.abs(crop.w - box.width) < 0.01 && Math.abs(crop.h - box.height) < 0.01;

type PagePriv = { contentStream?: unknown; contentStreamRef?: unknown };

export async function applyPageBoxes(
  out: PDFDocument,
  pageRefs: PageRef[],
  pages: PDFPage[],
  warnings: string[],
  opts: PageBoxOptions = {},
): Promise<void> {
  for (let i = 0; i < pageRefs.length; i++) {
    const ref = pageRefs[i]!;
    const page = pages[i];
    if (!page || (!ref.crop && !ref.resize)) continue;
    const view = page.getCropBox();
    const region: PdfRect =
      ref.crop && !isFull(ref.crop, view) ? cropToPdfRect(ref.crop, view) : { ...view };

    if (ref.resize) {
      const { width: tw, height: th } = ref.resize;
      const embedded = await out.embedPage(page, {
        left: region.x,
        bottom: region.y,
        right: region.x + region.width,
        top: region.y + region.height,
      });
      const node = page.node;
      node.delete(PDFName.of('Annots'));
      for (const key of ['TrimBox', 'BleedBox', 'ArtBox']) node.delete(PDFName.of(key));
      node.set(PDFName.of('Contents'), out.context.obj([]));
      node.set(PDFName.of('Resources'), out.context.obj({}));
      const cache = page as unknown as PagePriv;
      cache.contentStream = undefined;
      cache.contentStreamRef = undefined;
      page.setMediaBox(0, 0, tw, th);
      page.setCropBox(0, 0, tw, th);
      const fit = fitInto(region.width, region.height, tw, th);
      page.drawPage(embedded, { x: fit.x, y: fit.y, width: fit.width, height: fit.height, rotate: degrees(0) });
      warnings.push(
        `Page ${i + 1} was resized: its links, form fields and annotations were flattened or removed.`,
      );
      continue;
    }

    page.setCropBox(region.x, region.y, region.width, region.height);
    if (opts.cropMediaBox) page.setMediaBox(region.x, region.y, region.width, region.height);
    if (opts.embedState && opts.pageHasObjects?.(ref.id)) {
      warnings.push(
        `Page ${i + 1} is cropped: annotations saved as editable will appear shifted by the crop offset when this file is re-opened for editing. Use "Flatten" to avoid this.`,
      );
    }
  }
}
