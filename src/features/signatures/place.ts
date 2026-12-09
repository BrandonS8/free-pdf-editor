import { nanoid } from 'nanoid';
import type { PageRef, SignatureObject, TextObject } from '../../model/types';
import type { Rect } from '../forms/types';
import type { SavedSignature, SignatureKind } from './types';

/** Default placement widths in points. */
export const DEFAULT_WIDTH: Record<SignatureKind, number> = { signature: 150, initials: 60 };

export interface Size {
  w: number;
  h: number;
}

/** Natural aspect-preserving size for a saved signature at its default width. */
export function naturalSize(sig: Pick<SavedSignature, 'kind' | 'width' | 'height'>, width = DEFAULT_WIDTH[sig.kind]): Size {
  const aspect = sig.width > 0 && sig.height > 0 ? sig.height / sig.width : 0.35;
  return { w: width, h: width * aspect };
}

// ---- fitting to a detected target ------------------------------------------------------------

export interface FitTarget {
  rect: Rect;
  shape: 'underline' | 'box' | 'comb' | 'checkbox' | 'cell' | 'widget';
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far a signature may rise above an underline (points). */
const LINE_RISE = 44;
const INITIALS_RISE = 26;

/**
 * Largest box of aspect `h/w` of `size` that fits the target. Underline targets are only a thin strip
 * sitting on the line, so the signature is allowed to rise above it; it is bottom-aligned on the
 * line and left-aligned (with a small inset). Boxes and widgets get the signature centred with a
 * margin. The result is never scaled up past 1.5x its default width.
 */
export function fitToTarget(size: Size, target: FitTarget, kind: SignatureKind): Box {
  const aspect = size.w > 0 ? size.h / size.w : 0.35;
  const { rect } = target;
  const underline = target.shape === 'underline';
  const inset = underline ? Math.min(6, rect.w * 0.05) : 0;
  const margin = underline ? inset : Math.min(rect.w, rect.h) * 0.08;
  const rise = kind === 'initials' ? INITIALS_RISE : LINE_RISE;
  const maxW = Math.max(4, rect.w - margin * 2);
  const maxH = Math.max(4, underline ? Math.max(rect.h, rise) : rect.h - margin * 2);
  const cap = DEFAULT_WIDTH[kind] * 1.5;
  const w = Math.max(1, Math.min(maxW, maxH / aspect, cap));
  const h = w * aspect;
  if (underline) {
    // sit slightly on the line so the pen stroke touches it
    return { x: rect.x + inset, y: rect.y + rect.h - h + Math.min(2, h * 0.06), w, h };
  }
  return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
}

/** Centre a default-size signature on a point, clamped to stay inside the page. */
export function boxAtPoint(size: Size, point: { x: number; y: number }, page: Pick<PageRef, 'width' | 'height'>): Box {
  const x = Math.min(Math.max(0, point.x - size.w / 2), Math.max(0, page.width - size.w));
  const y = Math.min(Math.max(0, point.y - size.h / 2), Math.max(0, page.height - size.h));
  return { x, y, w: size.w, h: size.h };
}

export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

/** Box for initials at a page corner with `margin` points of space. */
export function cornerBox(size: Size, corner: Corner, margin: number, page: Pick<PageRef, 'width' | 'height'>): Box {
  const x = corner.endsWith('right') ? page.width - margin - size.w : margin;
  const y = corner.startsWith('bottom') ? page.height - margin - size.h : margin;
  return { x: Math.max(0, x), y: Math.max(0, y), w: size.w, h: size.h };
}

// ---- object builders ----------------------------------------------------------------------------

export interface BuildOptions {
  id?: string;
  now?: number;
}

export function signatureObject(sig: SavedSignature, pageId: string, box: Box, opts: BuildOptions = {}): SignatureObject {
  const base = {
    id: opts.id ?? nanoid(),
    pageId,
    type: 'signature' as const,
    kind: sig.kind,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    rotation: 0,
    opacity: 1,
    color: sig.color,
    createdAt: opts.now ?? Date.now(),
  };
  if (sig.ink) {
    // ink points live in the object's box; scale the natural-size strokes to it
    const kx = sig.width > 0 ? box.w / sig.width : 1;
    const ky = sig.height > 0 ? box.h / sig.height : 1;
    return { ...base, ink: sig.ink.map((s) => s.map((p) => ({ x: box.x + p.x * kx, y: box.y + p.y * ky, p: p.p }))) };
  }
  if (sig.svgPath) return { ...base, svgPath: sig.svgPath, viewBox: { w: sig.width, h: sig.height } };
  return { ...base, dataUrl: sig.dataUrl ?? '' };
}

export const DATE_FONT_SIZE = 11;

export function dateObject(
  text: string,
  pageId: string,
  anchor: { x: number; baselineY: number },
  opts: BuildOptions & { fontSize?: number; color?: string; measure?: (text: string) => number } = {},
): TextObject {
  const fontSize = opts.fontSize ?? DATE_FONT_SIZE;
  const measure = opts.measure ?? ((t: string) => t.length * 0.55);
  const lh = 1.2;
  return {
    id: opts.id ?? nanoid(),
    pageId,
    type: 'text',
    x: anchor.x,
    y: anchor.baselineY - fontSize * 0.946,
    w: Math.ceil(measure(text) * fontSize) + 4,
    h: fontSize * lh,
    rotation: 0,
    opacity: 1,
    createdAt: opts.now ?? Date.now(),
    runs: [
      {
        text,
        fontFamily: 'Helvetica',
        fontSize,
        color: opts.color ?? '#000000',
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        script: 'normal',
        letterSpacing: 0,
      },
    ],
    align: 'left',
    lineHeight: lh,
    background: null,
    border: null,
    padding: 0,
    autoFit: false,
  };
}
