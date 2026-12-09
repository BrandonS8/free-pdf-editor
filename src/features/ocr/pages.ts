import { parsePageRange } from '../save/filename';

export interface PageTextInfo {
  /** Non-whitespace characters of real (non-OCR) text on the page. */
  chars: number;
  hasImages: boolean;
  /** The page can be rendered (it comes from a source PDF, not a blank page). */
  renderable: boolean;
  /** Page already has OCR results. */
  recognized: boolean;
}

/** Fewer characters than this counts as "no text" (page numbers and stray marks do not count). */
export const MIN_TEXT_CHARS = 12;

export function needsOcr(p: PageTextInfo): boolean {
  return p.renderable && !p.recognized && p.chars < MIN_TEXT_CHARS && p.hasImages;
}

export type PageSelectionMode = 'all' | 'missing' | 'range';

export type PageSelection = { ok: true; pages: number[] } | { ok: false; error: string };

/** 0-based page indexes to recognize. `all` skips pages that cannot be rendered (blank pages). */
export function selectPages(mode: PageSelectionMode, info: PageTextInfo[], range = ''): PageSelection {
  const total = info.length;
  let pages: number[];
  if (mode === 'all') pages = info.flatMap((p, i) => (p.renderable ? [i] : []));
  else if (mode === 'missing') pages = info.flatMap((p, i) => (needsOcr(p) ? [i] : []));
  else {
    const r = parsePageRange(range, total);
    if (!r.ok) return r;
    pages = r.pages.filter((i) => info[i]?.renderable);
  }
  if (pages.length === 0) {
    return {
      ok: false,
      error: mode === 'missing' ? 'No scanned pages without text were found.' : 'No pages to recognize.',
    };
  }
  return { ok: true, pages };
}

/** True when the operator list paints at least one image. */
export function hasImageOps(fnArray: ArrayLike<number>, imageOps: ReadonlySet<number>): boolean {
  for (let i = 0; i < fnArray.length; i++) if (imageOps.has(fnArray[i]!)) return true;
  return false;
}

export const IMAGE_OP_NAMES = [
  'paintImageXObject',
  'paintInlineImageXObject',
  'paintInlineImageXObjectGroup',
  'paintImageXObjectRepeat',
  'paintImageMaskXObject',
  'paintImageMaskXObjectGroup',
  'paintImageMaskXObjectRepeat',
  'paintJpegXObject',
] as const;
