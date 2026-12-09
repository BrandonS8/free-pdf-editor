import type { PDFDocument, PDFFont, PDFImage, PDFRef } from '@cantoo/pdf-lib';
import type { BaseObject, Point } from '../../model/types';

/** Format a number compactly for content streams. */
export const num = (v: number): string => {
  const s = (Math.round(v * 1000) / 1000).toString();
  return s === '-0' ? '0' : s;
};

export type Bbox = [number, number, number, number];

/**
 * Per-object coordinate frame.
 *
 * Model space is y-down page points with the origin at the top-left of the page view box.
 * "Local" space is y-up PDF units centred on the object's box centre, so rotating the object
 * is a single `cm`. `top` is the view box's top edge in PDF user space (cropBox.y + height).
 */
export class Frame {
  readonly cx: number;
  readonly cy: number;
  readonly cos: number;
  readonly sin: number;
  /** Centre of the object in PDF user space. */
  readonly px: number;
  readonly py: number;

  constructor(
    obj: Pick<BaseObject, 'x' | 'y' | 'w' | 'h' | 'rotation'>,
    readonly originX: number,
    readonly top: number,
    ignoreRotation = false,
  ) {
    this.cx = obj.x + obj.w / 2;
    this.cy = obj.y + obj.h / 2;
    // Model rotation is clockwise on screen; in y-up PDF space that is negative.
    const phi = ignoreRotation ? 0 : (-obj.rotation * Math.PI) / 180;
    this.cos = Math.cos(phi);
    this.sin = Math.sin(phi);
    this.px = originX + this.cx;
    this.py = top - this.cy;
  }

  /** Model point -> local y-up coordinates. */
  local(p: Point): [number, number] {
    return [p.x - this.cx, this.cy - p.y];
  }

  /** Local -> PDF user space. */
  page(lx: number, ly: number): [number, number] {
    return [this.px + lx * this.cos - ly * this.sin, this.py + lx * this.sin + ly * this.cos];
  }

  /** Model point -> PDF user space. */
  modelToPage(p: Point): [number, number] {
    const [lx, ly] = this.local(p);
    return this.page(lx, ly);
  }

  get cm(): string {
    return `${num(this.cos)} ${num(this.sin)} ${num(-this.sin)} ${num(this.cos)} ${num(this.px)} ${num(this.py)} cm`;
  }
}

/** Collects operators (in local coordinates) plus the resources and bounds they need. */
export class Appearance {
  readonly ops: string[] = [];
  private fonts = new Map<PDFFont, string>();
  private images = new Map<PDFImage, string>();
  private minX = Infinity;
  private minY = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;
  /** Extra margin around the bounds (e.g. half a stroke width). */
  pad = 0;
  /** Fill / stroke alpha for the whole appearance (already multiplied by object opacity). */
  fillAlpha = 1;
  strokeAlpha = 1;
  multiply = false;

  push(...lines: string[]): void {
    this.ops.push(...lines);
  }

  expand(lx: number, ly: number): void {
    if (lx < this.minX) this.minX = lx;
    if (lx > this.maxX) this.maxX = lx;
    if (ly < this.minY) this.minY = ly;
    if (ly > this.maxY) this.maxY = ly;
  }

  expandRect(x0: number, y0: number, x1: number, y1: number): void {
    this.expand(x0, y0);
    this.expand(x1, y1);
  }

  fontName(font: PDFFont): string {
    let n = this.fonts.get(font);
    if (!n) {
      n = `F${this.fonts.size + 1}`;
      this.fonts.set(font, n);
    }
    return n;
  }

  imageName(img: PDFImage): string {
    let n = this.images.get(img);
    if (!n) {
      n = `Im${this.images.size + 1}`;
      this.images.set(img, n);
    }
    return n;
  }

  get isEmpty(): boolean {
    return this.ops.length === 0 || this.minX === Infinity;
  }

  /** Build the form XObject; BBox is in PDF user space (the same as the annotation /Rect). */
  finish(pdfDoc: PDFDocument, frame: Frame): { ref: PDFRef; bbox: Bbox } {
    const x0 = this.minX - this.pad;
    const y0 = this.minY - this.pad;
    const x1 = this.maxX + this.pad;
    const y1 = this.maxY + this.pad;
    const pts = [frame.page(x0, y0), frame.page(x1, y0), frame.page(x1, y1), frame.page(x0, y1)];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const bbox: Bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];

    const ctx = pdfDoc.context;
    const gs: Record<string, unknown> = { Type: 'ExtGState', ca: this.fillAlpha, CA: this.strokeAlpha };
    if (this.multiply) gs['BM'] = 'Multiply';
    const fontDict: Record<string, PDFRef> = {};
    for (const [f, n] of this.fonts) fontDict[n] = f.ref;
    const xobj: Record<string, PDFRef> = {};
    for (const [i, n] of this.images) xobj[n] = i.ref;
    const resources: Record<string, unknown> = { ExtGState: { GS0: gs } };
    if (this.fonts.size) resources['Font'] = fontDict;
    if (this.images.size) resources['XObject'] = xobj;

    const content = `q\n/GS0 gs\n${frame.cm}\n${this.ops.join('\n')}\nQ`;
    const stream = ctx.flateStream(content, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: bbox,
      Resources: resources,
    } as never);
    return { ref: ctx.register(stream), bbox };
  }
}
