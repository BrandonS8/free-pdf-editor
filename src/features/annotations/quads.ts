import { normalizeRotation, screenToPdf } from '../../core/geometry';
import type { PageGeometry, Rotation } from '../../core/geometry';
import type { MarkupKind, MarkupObject, Point, Quad } from '../../model/types';

/**
 * Pure helpers turning browser selection rectangles (CSS px, client space) into markup quads in
 * page model space (PDF points, y-down, unrotated).
 */

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const rectWidth = (r: ScreenRect): number => r.right - r.left;
export const rectHeight = (r: ScreenRect): number => r.bottom - r.top;

const MIN_SIDE = 0.5;

const contains = (a: ScreenRect, b: ScreenRect, slop = 0.5): boolean =>
  a.left <= b.left + slop && a.top <= b.top + slop && a.right >= b.right - slop && a.bottom >= b.bottom - slop;

const transpose = (r: ScreenRect): ScreenRect => ({ left: r.top, top: r.left, right: r.bottom, bottom: r.right });

/** Convert a DOMRect-like to ScreenRect. */
export const toScreenRect = (r: { left: number; top: number; right: number; bottom: number }): ScreenRect => ({
  left: r.left,
  top: r.top,
  right: r.right,
  bottom: r.bottom,
});

/** True when the rectangles describe vertical lines of text (taller than wide overall). */
export function looksVertical(rects: readonly ScreenRect[]): boolean {
  let w = 0;
  let h = 0;
  for (const r of rects) {
    w += rectWidth(r);
    h += rectHeight(r);
  }
  return h > w * 1.2;
}

/**
 * Merge raw client rects into one rect per text line:
 *  - tiny rects and rects fully inside another are dropped (getClientRects returns nested boxes),
 *  - rects on the same line that touch or nearly touch (gap up to ~0.6 of the line height, i.e.
 *    word spaces but not column gaps) are united.
 * Lines are detected along the horizontal axis unless the rects look vertical.
 */
export function mergeLineRects(input: readonly ScreenRect[], vertical = looksVertical(input)): ScreenRect[] {
  let rects = input.map(toScreenRect).filter((r) => rectWidth(r) >= MIN_SIDE && rectHeight(r) >= MIN_SIDE);
  if (vertical) rects = rects.map(transpose);

  // Drop rects contained in a larger one (ties: keep the first).
  rects = rects.filter((r, i) => !rects.some((o, j) => j !== i && contains(o, r) && (!contains(r, o) || j < i)));

  rects.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: ScreenRect[][] = [];
  for (const r of rects) {
    const h = rectHeight(r);
    const line = lines.find((l) => {
      const top = Math.min(...l.map((x) => x.top));
      const bottom = Math.max(...l.map((x) => x.bottom));
      const overlap = Math.min(bottom, r.bottom) - Math.max(top, r.top);
      return overlap > 0.5 * Math.min(h, bottom - top);
    });
    if (line) line.push(r);
    else lines.push([r]);
  }

  const out: ScreenRect[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.left - b.left);
    let cur: ScreenRect | null = null;
    for (const r of line) {
      if (cur && r.left - cur.right <= 0.6 * Math.max(rectHeight(cur), rectHeight(r))) {
        cur = {
          left: Math.min(cur.left, r.left),
          top: Math.min(cur.top, r.top),
          right: Math.max(cur.right, r.right),
          bottom: Math.max(cur.bottom, r.bottom),
        };
      } else {
        if (cur) out.push(cur);
        cur = { ...r };
      }
    }
    if (cur) out.push(cur);
  }
  out.sort((a, b) => a.top - b.top || a.left - b.left);
  return vertical ? out.map(transpose) : out;
}

/**
 * Corners [tl, tr, br, bl] of a screen rect in *text* order for text rotated `textRotation`
 * degrees clockwise on screen (so an underline always runs along the text baseline).
 */
export function cornersInTextOrder(r: ScreenRect, textRotation: Rotation): [Point, Point, Point, Point] {
  const tl = { x: r.left, y: r.top };
  const tr = { x: r.right, y: r.top };
  const br = { x: r.right, y: r.bottom };
  const bl = { x: r.left, y: r.bottom };
  switch (textRotation) {
    case 0:
      return [tl, tr, br, bl];
    case 90:
      return [tr, br, bl, tl];
    case 180:
      return [br, bl, tl, tr];
    case 270:
      return [bl, tl, tr, br];
  }
}

/**
 * Pick the on-screen text rotation: the page's displayed rotation when the line direction agrees
 * with it, otherwise a quarter turn from it (content authored sideways).
 */
export function textRotationFor(displayRotation: number, vertical: boolean): Rotation {
  const rot = normalizeRotation(displayRotation);
  const rotIsVertical = rot === 90 || rot === 270;
  if (rotIsVertical === vertical) return rot;
  return normalizeRotation(rot + 90);
}

export interface PageMapping {
  /** The page element's bounding client rect. */
  pageRect: { left: number; top: number };
  /** Displayed (rotated) geometry of the page, including any view rotation. */
  geometry: PageGeometry;
  /** Screen px per point. */
  scale: number;
}

/** Map client-space rects to markup quads in page model space. */
export function clientRectsToQuads(rects: readonly ScreenRect[], page: PageMapping, merge = true): Quad[] {
  const vertical = looksVertical(rects);
  const lines = merge ? mergeLineRects(rects, vertical) : rects.map(toScreenRect);
  const rot = textRotationFor(page.geometry.rotation, vertical);
  const toModel = (p: Point): Point =>
    screenToPdf({ x: p.x - page.pageRect.left, y: p.y - page.pageRect.top }, page.geometry, page.scale);
  return lines.map((r) => cornersInTextOrder(r, rot).map(toModel) as Quad);
}

/** Axis-aligned bounds of a set of quads. */
export function quadsBounds(quads: readonly Quad[]): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of quads) {
    for (const p of q) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The quad of an axis-aligned model rect (for the drag-a-rectangle fallback). */
export const rectQuad = (x: number, y: number, w: number, h: number): Quad => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

export const HIGHLIGHT_OPACITY = 0.45;

export interface MarkupInit {
  id: string;
  pageId: string;
  kind: MarkupKind;
  quads: Quad[];
  color: string;
  opacity?: number;
  text?: string;
  author?: string;
  now?: number;
}

/** Build a MarkupObject covering `quads`. */
export function buildMarkup(init: MarkupInit): MarkupObject {
  const b = quadsBounds(init.quads);
  const o: MarkupObject = {
    id: init.id,
    pageId: init.pageId,
    type: 'markup',
    markup: init.kind,
    quads: init.quads,
    color: init.color,
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
    rotation: 0,
    // The overlay <svg> is an isolated stacking context, so `multiply` cannot reach the page canvas
    // on screen: highlights are translucent instead (viewers still multiply the exported stream).
    opacity: init.opacity ?? (init.kind === 'highlight' ? HIGHLIGHT_OPACITY : 1),
    createdAt: init.now ?? Date.now(),
  };
  if (init.text) o.text = init.text;
  if (init.author) o.author = init.author;
  return o;
}
