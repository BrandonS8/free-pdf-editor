import type { Rect } from './types';

/** Average glyph advance of Helvetica-like text, in em. Used when no measurer is supplied. */
export const AVG_GLYPH_EM = 0.52;

export const MIN_FONT_SIZE = 6;
export const MAX_FONT_SIZE = 14;

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Default text measurer (approximation): `fontSize * 0.52 * chars`. */
export function approxTextWidth(text: string, fontSize: number): number {
  return text.length * fontSize * AVG_GLYPH_EM;
}

/** Largest font size (<= `preferred`) whose line height fits a box of height `h`. */
export function fitFontSizeToHeight(h: number, preferred = 12): number {
  // A line of text needs about 1.25 x font size; leave 2pt of breathing room.
  return clamp(Math.min(preferred, (h - 2) / 1.25), MIN_FONT_SIZE, MAX_FONT_SIZE);
}

/** Font size suggested for a single-line box of `rect`. */
export function suggestBoxFontSize(rect: Rect, cellWidth = rect.w): number {
  return clamp(Math.min(rect.h * 0.55, cellWidth * 0.8), MIN_FONT_SIZE, 12);
}

/**
 * Baseline (model y) for text of `fontSize` inside a box: vertically centered for a single line,
 * first line near the top for tall (multi-line) boxes.
 */
export function boxBaseline(rect: Rect, fontSize: number): number {
  if (rect.h > fontSize * 2.6) return rect.y + fontSize + 3;
  return rect.y + rect.h / 2 + fontSize * 0.35;
}

/** Baseline for text that sits on an underline at model y `lineY`. */
export function underlineBaseline(lineY: number): number {
  return lineY - 2;
}
