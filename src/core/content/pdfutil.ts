/** Small helpers over @cantoo/pdf-lib's low-level object model. */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from '@cantoo/pdf-lib';
import type { PDFContext, PDFObject } from '@cantoo/pdf-lib';
import { zlibSync } from 'fflate';

export const N = (s: string): PDFName => PDFName.of(s);

export function lookup(ctx: PDFContext, o: PDFObject | undefined): PDFObject | undefined {
  let cur = o;
  for (let i = 0; i < 16 && cur instanceof PDFRef; i++) cur = ctx.lookup(cur);
  return cur;
}

export function dictGet(
  ctx: PDFContext,
  d: PDFDict | undefined,
  key: string,
): PDFObject | undefined {
  if (!d) return undefined;
  return lookup(ctx, d.get(N(key)));
}

export function asDict(o: PDFObject | undefined): PDFDict | undefined {
  if (o instanceof PDFDict) return o;
  if (o instanceof PDFStream) return o.dict;
  return undefined;
}

export function numOf(o: PDFObject | undefined, dflt: number): number {
  return o instanceof PDFNumber ? o.asNumber() : dflt;
}

export function nameOf(o: PDFObject | undefined): string | undefined {
  return o instanceof PDFName ? o.decodeText() : undefined;
}

export function numArray(ctx: PDFContext, o: PDFObject | undefined): number[] | undefined {
  const a = lookup(ctx, o);
  if (!(a instanceof PDFArray)) return undefined;
  const out: number[] = [];
  for (let i = 0; i < a.size(); i++) {
    const v = lookup(ctx, a.get(i));
    out.push(v instanceof PDFNumber ? v.asNumber() : 0);
  }
  return out;
}

/** Decoded bytes of a stream object (filters applied). Empty array when undecodable. */
export function streamBytes(s: PDFObject | undefined): Uint8Array {
  if (s instanceof PDFRawStream) {
    try {
      return decodePDFRawStream(s).decode();
    } catch {
      return new Uint8Array(0);
    }
  }
  if (s instanceof PDFStream) {
    try {
      return s.getContents();
    } catch {
      return new Uint8Array(0);
    }
  }
  return new Uint8Array(0);
}

/** Create a (Flate-compressed) raw stream with `dict` (Filter/DecodeParms/Length are replaced). */
export function makeStream(
  ctx: PDFContext,
  dict: PDFDict,
  bytes: Uint8Array,
  compress = true,
): PDFRawStream {
  const d = dict.clone(ctx);
  d.delete(N('Filter'));
  d.delete(N('DecodeParms'));
  d.delete(N('DP'));
  d.delete(N('F'));
  d.delete(N('Length'));
  let data = bytes;
  if (compress && bytes.length > 64) {
    data = zlibSync(bytes);
    d.set(N('Filter'), N('FlateDecode'));
  }
  d.set(N('Length'), PDFNumber.of(data.length));
  return PDFRawStream.of(d, data);
}

/** Count of references to each indirect object across the whole document. */
export function countRefs(ctx: PDFContext): Map<string, number> {
  const counts = new Map<string, number>();
  const visit = (o: PDFObject | undefined, depth: number): void => {
    if (!o || depth > 40) return;
    if (o instanceof PDFRef) {
      counts.set(o.tag, (counts.get(o.tag) ?? 0) + 1);
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) visit(v, depth + 1);
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) visit(o.get(i), depth + 1);
    } else if (o instanceof PDFStream) {
      visit(o.dict, depth + 1);
    }
  };
  for (const [, obj] of ctx.enumerateIndirectObjects()) visit(obj, 0);
  const t = ctx.trailerInfo;
  visit(t.Root, 0);
  visit(t.Info, 0);
  return counts;
}

export type M = [number, number, number, number, number, number];
export const IDENTITY: M = [1, 0, 0, 1, 0, 0];

/** a x b : apply a first, then b. */
export function mul(a: M, b: M): M {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

export function apply(m: M, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rectOfPoints(pts: Array<[number, number]>): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function transformRect(m: M, r: Rect): Rect {
  return rectOfPoints([
    apply(m, r.x, r.y),
    apply(m, r.x + r.w, r.y),
    apply(m, r.x, r.y + r.h),
    apply(m, r.x + r.w, r.y + r.h),
  ]);
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function contains(outer: Rect, inner: Rect, eps = 0.01): boolean {
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.w <= outer.x + outer.w + eps &&
    inner.y + inner.h <= outer.y + outer.h + eps
  );
}

export function unionRect(a: Rect | undefined, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
