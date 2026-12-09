import type { OcrWord, PageRotation } from '../../model/types';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A pixel-space box as tesseract reports it. */
export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Map a point of the displayed (rotated, y-down) page back to the unrotated model page. */
export function displayToModel(u: number, v: number, rotation: PageRotation, pageW: number, pageH: number): { x: number; y: number } {
  switch (rotation) {
    case 90:
      return { x: v, y: pageH - u };
    case 180:
      return { x: pageW - u, y: pageH - v };
    case 270:
      return { x: pageW - v, y: u };
    default:
      return { x: u, y: v };
  }
}

/**
 * Convert a pixel box of a page rendered with display rotation `rotation` into a model-space box.
 * `pxPerPtX/Y` are canvas pixels per point; `pageW/H` is the unrotated page size in points.
 */
export function pixelBoxToModel(
  b: PixelBox,
  pxPerPtX: number,
  pxPerPtY: number,
  rotation: PageRotation,
  pageW: number,
  pageH: number,
): Box {
  const a = displayToModel(b.x0 / pxPerPtX, b.y0 / pxPerPtY, rotation, pageW, pageH);
  const c = displayToModel(b.x1 / pxPerPtX, b.y1 / pxPerPtY, rotation, pageW, pageH);
  const x = Math.min(a.x, c.x);
  const y = Math.min(a.y, c.y);
  return { x, y, w: Math.abs(c.x - a.x), h: Math.abs(c.y - a.y) };
}

/** Helvetica: glyph ink spans about 0.93 em from descender to ascender; invisible text, so approximate. */
const INK_EM = 0.9;
/** Baseline sits this fraction of the font size above the bottom of the word box (descender room). */
const BASELINE_RAISE = 0.18;
export const MIN_TZ = 5;
export const MAX_TZ = 2000;

export interface Placement {
  /** Baseline start of the text, PDF user space (y-up). */
  x: number;
  y: number;
  fontSize: number;
  /** Horizontal scaling in percent (`Tz`). */
  hScale: number;
  /** Text direction, degrees counter-clockwise in PDF space. */
  angle: number;
}

/**
 * Where and how to draw an invisible word so its glyph box lands on the OCR box.
 * `cb` is the page CropBox in PDF space (the model origin is its top-left); `measure` gives the
 * natural advance width of `text` at a font size (Helvetica metrics).
 */
export function placeWord(
  word: Box & { rot?: PageRotation },
  text: string,
  cb: { x: number; y: number; width: number; height: number },
  measure: (text: string, size: number) => number,
): Placement | null {
  const rot = word.rot ?? 0;
  const vertical = rot === 90 || rot === 270;
  const along = vertical ? word.h : word.w;
  const cross = vertical ? word.w : word.h;
  if (!(along > 0) || !(cross > 0) || text.length === 0) return null;

  const fontSize = Math.max(1, cross / INK_EM);
  const natural = measure(text, fontSize);
  if (!(natural > 0)) return null;
  const hScale = Math.min(MAX_TZ, Math.max(MIN_TZ, (along / natural) * 100));

  const x0 = cb.x + word.x;
  const x1 = x0 + word.w;
  const y0 = cb.y + cb.height - (word.y + word.h); // bottom edge in PDF space
  const y1 = y0 + word.h;
  const d = fontSize * BASELINE_RAISE;
  switch (rot) {
    case 90: // reads bottom to top; "up" is -x
      return { x: x1 - d, y: y0, fontSize, hScale, angle: 90 };
    case 180:
      return { x: x1, y: y1 - d, fontSize, hScale, angle: 180 };
    case 270: // reads top to bottom; "up" is +x
      return { x: x0 + d, y: y1, fontSize, hScale, angle: 270 };
    default:
      return { x: x0, y: y0 + d, fontSize, hScale, angle: 0 };
  }
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Words not touching any of the given model-space boxes (used to keep redacted text out). */
export function wordsOutside(words: OcrWord[], boxes: Box[]): OcrWord[] {
  if (boxes.length === 0) return words;
  return words.filter((w) => !boxes.some((b) => overlaps(w, b)));
}
