import { getPdfForSource } from '../../core/pdfjs';
import type { DocState, PageRotation } from '../../model/types';
import { scaleFor } from '../save/exportImages';
import { enhanceContrast } from './preprocess';

export const OCR_DPI = 300;

export interface RenderedPage {
  canvas: HTMLCanvasElement;
  pxPerPtX: number;
  pxPerPtY: number;
  rotation: PageRotation;
  /** Unrotated page size in points (model space). */
  pageW: number;
  pageH: number;
  /** Rendered below the wanted DPI to stay within canvas limits. */
  capped: boolean;
}

/**
 * Render a page of the document, as displayed (with its rotation), to a white-background canvas
 * at ~300 DPI. Only the page itself is drawn (no annotations or edits), so text is read from the scan.
 */
export async function renderPageForOcr(
  doc: DocState,
  pageIndex: number,
  opts: { dpi?: number; enhance?: boolean } = {},
): Promise<RenderedPage> {
  const ref = doc.pages[pageIndex];
  const src = ref?.source ? doc.sources[ref.source] : undefined;
  if (!ref || !src) throw new Error('This page has no content to recognize.');
  const pdf = await getPdfForSource(src);
  const page = await pdf.getPage(ref.sourceIndex + 1);
  const vertical = ref.rotation === 90 || ref.rotation === 270;
  const dispW = vertical ? ref.height : ref.width;
  const dispH = vertical ? ref.width : ref.height;
  const { scale, capped } = scaleFor(dispW, dispH, opts.dpi ?? OCR_DPI);
  const viewport = page.getViewport({ scale, rotation: ref.rotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: opts.enhance === true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  if (opts.enhance) {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    enhanceContrast(img.data);
    ctx.putImageData(img, 0, 0);
  }
  return {
    canvas,
    pxPerPtX: canvas.width / dispW,
    pxPerPtY: canvas.height / dispH,
    rotation: ref.rotation,
    pageW: ref.width,
    pageH: ref.height,
    capped,
  };
}

/** Release the canvas memory promptly. */
export function disposeRendered(r: RenderedPage): void {
  r.canvas.width = r.canvas.height = 0;
}
