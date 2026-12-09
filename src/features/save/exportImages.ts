import { zipSync } from 'fflate';
import { nanoid } from 'nanoid';
import { exportGuarded } from './guardedExport';
import { fontResolver } from '../../core/fonts/service';
import { loadPdf, releasePdf } from '../../core/pdfjs';
import type { DocState } from '../../model/types';
import { baseName, imageFileName } from './filename';

export type ImageFormat = 'png' | 'jpg';

export interface ExportImagesOptions {
  format: ImageFormat;
  dpi: number;
  /** 0-based indexes into doc.pages. */
  pages: number[];
  /** Base name for files inside the zip (original PDF name). */
  name: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface ExportImagesResult {
  zip: Uint8Array;
  fileCount: number;
  warnings: string[];
}

/** Canvases above this many pixels fail on iOS Safari and some GPUs. */
export const MAX_CANVAS_PIXELS = 16_000_000;

/** Scale for rendering `w x h` points at `dpi`, reduced so the canvas stays within the limit. */
export function scaleFor(w: number, h: number, dpi: number): { scale: number; capped: boolean } {
  const wanted = dpi / 72;
  const max = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, w * h));
  return wanted <= max ? { scale: wanted, capped: false } : { scale: max, capped: true };
}

function toBlob(canvas: HTMLCanvasElement, format: ImageFormat): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('The browser could not encode the image.'))),
      format === 'png' ? 'image/png' : 'image/jpeg',
      0.92,
    );
  });
}

/**
 * Render pages of the document (with all edits flattened into them) to PNG/JPG files in a zip.
 * The document is exported to PDF first, then that PDF is rendered, so the images match what
 * a saved, flattened file looks like.
 */
export async function exportImages(doc: DocState, opts: ExportImagesOptions): Promise<ExportImagesResult> {
  const { bytes, warnings } = await exportGuarded(doc, { flatten: true, embedState: false, fontResolver });
  const id = `export-images-${nanoid()}`;
  const pdf = await loadPdf(id, bytes);
  const files: Record<string, Uint8Array> = {};
  const base = baseName(opts.name);
  let capped = false;
  try {
    const total = opts.pages.length;
    for (let n = 0; n < total; n++) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const index = opts.pages[n]!;
      const page = await pdf.getPage(index + 1);
      const base1 = page.getViewport({ scale: 1 });
      const { scale, capped: c } = scaleFor(base1.width, base1.height, opts.dpi);
      capped ||= c;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available.');
      ctx.fillStyle = '#ffffff'; // JPEG has no alpha; also gives PNG a paper background
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await toBlob(canvas, opts.format);
      files[imageFileName(base, index + 1, doc.pages.length, opts.format)] = new Uint8Array(
        await blob.arrayBuffer(),
      );
      canvas.width = canvas.height = 0; // free memory promptly
      page.cleanup();
      opts.onProgress?.((n + 1) / total);
    }
  } finally {
    releasePdf(id);
  }
  if (capped) warnings.push('Some pages were rendered below the chosen DPI to stay within browser limits.');
  // Images are already compressed: store, do not deflate.
  const zip = zipSync(files, { level: 0 });
  return { zip, fileCount: Object.keys(files).length, warnings };
}
