/**
 * True redaction engine: removes (not just hides) page content under rectangles.
 * - Text: glyphs whose box overlaps a region are cut out of the strings; neighbours keep their place.
 * - Images: pixels inside the region are painted black in the image data (raw / Flate 8-bit
 *   Gray, RGB, CMYK). Other encodings go through the injectable `imageProcessor` (e.g. canvas in the
 *   browser); without one the image is replaced by a solid black image and reported.
 * - Vector paths fully inside a region are deleted; partially covered ones are left (the caller
 *   paints a box over them).
 * - Annotations whose /Rect intersects are deleted (with their appearance streams).
 * Limitations: page content only (not tagged-structure text, XMP, bookmarks); text drawn in Type3
 * fonts is removed like other text; Form XObjects used several times are edited for all uses.
 */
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
import type { PDFDocument, PDFObject } from '@cantoo/pdf-lib';
import { PageEditor } from './editor';
import { removeGlyphOps } from './edit';
import type { ImagePlacement } from './interpreter';
import {
  N,
  asDict,
  countRefs,
  dictGet,
  intersects,
  lookup,
  makeStream,
  nameOf,
  numArray,
  numOf,
  streamBytes,
} from './pdfutil';
import type { M, Rect } from './pdfutil';
import { mkOp, num } from './tokenizer';
import type { Op } from './tokenizer';

export interface ImageProcessRequest {
  width: number;
  height: number;
  /** Stored (still encoded) bytes and filter names of the image stream. */
  data: Uint8Array;
  filters: string[];
  /** Regions to blacken in pixel space (y-down, origin top-left). */
  blackRects: Rect[];
}

export interface ImageProcessResult {
  data: Uint8Array;
  width: number;
  height: number;
  colorSpace: 'DeviceRGB' | 'DeviceGray';
  /** 'DCTDecode' for JPEG output; omit/'FlateDecode' for raw samples (compressed for you). */
  filter?: 'DCTDecode' | 'FlateDecode';
}

export type ImageProcessor = (req: ImageProcessRequest) => Promise<ImageProcessResult | null>;

export interface RedactEngineOptions {
  imageProcessor?: ImageProcessor;
  /**
   * Minimum fraction of a glyph box that must lie inside a region to remove the glyph. Default 0:
   * any glyph whose box intersects a region is removed (redaction must not leave partial text).
   */
  minGlyphCoverage?: number;
}

export interface RedactEngineResult {
  glyphsRemoved: number;
  imagesRedacted: number;
  /** Images that could not be edited pixel-wise and were replaced by black. */
  imageRasterizationRequired: Array<{
    resourceName?: string;
    streamKey: string;
    width: number;
    height: number;
  }>;
  pathsRemoved: number;
  annotsRemoved: number;
  warnings: string[];
}

function overlapFraction(box: Rect, r: Rect): number {
  const w = Math.min(box.x + box.w, r.x + r.w) - Math.max(box.x, r.x);
  const h = Math.min(box.y + box.h, r.y + r.h) - Math.max(box.y, r.y);
  if (w <= 0 || h <= 0) return 0;
  const area = box.w * box.h;
  return area > 0 ? (w * h) / area : 1;
}

interface Edit {
  start: number;
  end: number; // inclusive
  repl: Op[];
}

const PATH_OPS = new Set(['m', 'l', 'c', 'v', 'y', 're', 'h']);

function describeFilters(ctx: PDFDocument['context'], d: PDFDict): string[] {
  const f = dictGet(ctx, d, 'Filter') ?? dictGet(ctx, d, 'F');
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) {
    const out: string[] = [];
    for (let i = 0; i < f.size(); i++) {
      const n = lookup(ctx, f.get(i));
      if (n instanceof PDFName) out.push(n.decodeText());
    }
    return out;
  }
  return [];
}

function colorComponents(
  ctx: PDFDocument['context'],
  d: PDFDict,
): { n: number; cmyk: boolean } | undefined {
  const cs = dictGet(ctx, d, 'ColorSpace');
  const byName = (s: string): { n: number; cmyk: boolean } | undefined => {
    if (s === 'DeviceGray' || s === 'G' || s === 'CalGray') return { n: 1, cmyk: false };
    if (s === 'DeviceRGB' || s === 'RGB' || s === 'CalRGB') return { n: 3, cmyk: false };
    if (s === 'DeviceCMYK' || s === 'CMYK') return { n: 4, cmyk: true };
    return undefined;
  };
  if (cs instanceof PDFName) return byName(cs.decodeText());
  if (cs instanceof PDFArray && cs.size() >= 1) {
    const t = nameOf(lookup(ctx, cs.get(0)));
    if (t === 'ICCBased') {
      const s = lookup(ctx, cs.get(1));
      const n = s instanceof PDFStream ? numOf(dictGet(ctx, s.dict, 'N'), 0) : 0;
      return n === 1 || n === 3 ? { n, cmyk: false } : n === 4 ? { n, cmyk: true } : undefined;
    }
    if (t) return byName(t);
  }
  return undefined;
}

/** Blacken pixels of a raw 8-bit image under the regions. Returns null when unsupported. */
function blackenRaw(
  ctx: PDFDocument['context'],
  stream: PDFStream,
  placements: ImagePlacement[],
  rects: Rect[],
): { bytes: Uint8Array } | null {
  const d = stream.dict;
  const w = numOf(dictGet(ctx, d, 'Width'), 0);
  const h = numOf(dictGet(ctx, d, 'Height'), 0);
  const bpc = numOf(dictGet(ctx, d, 'BitsPerComponent'), 8);
  const mask = dictGet(ctx, d, 'ImageMask');
  if (!w || !h || bpc !== 8 || (mask && String(mask) === 'true')) return null;
  const dec = dictGet(ctx, d, 'Decode');
  if (dec) return null;
  const cc = colorComponents(ctx, d);
  if (!cc) return null;
  const filters = describeFilters(ctx, d);
  if (filters.some((f) => /DCT|JPX|CCITT|JBIG2/.test(f))) return null;
  let data: Uint8Array;
  try {
    data =
      stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : streamBytes(stream);
  } catch {
    return null;
  }
  if (data.length < w * h * cc.n) return null;
  const out = data.slice(0, w * h * cc.n);
  for (const p of placements) {
    const m = p.matrix;
    const det = m[0] * m[3] - m[1] * m[2];
    if (Math.abs(det) < 1e-12) continue;
    for (const r of rects) {
      if (!intersects(p.bbox, r)) continue;
      // pixel bbox of the region
      let u0 = Infinity;
      let u1 = -Infinity;
      let v0 = Infinity;
      let v1 = -Infinity;
      for (const [x, y] of [
        [r.x, r.y],
        [r.x + r.w, r.y],
        [r.x, r.y + r.h],
        [r.x + r.w, r.y + r.h],
      ] as const) {
        const dx = x - m[4];
        const dy = y - m[5];
        const u = (dx * m[3] - dy * m[2]) / det;
        const v = (dy * m[0] - dx * m[1]) / det;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      const px0 = Math.max(0, Math.floor(u0 * w) - 1);
      const px1 = Math.min(w - 1, Math.ceil(u1 * w) + 1);
      const py0 = Math.max(0, Math.floor((1 - v1) * h) - 1);
      const py1 = Math.min(h - 1, Math.ceil((1 - v0) * h) + 1);
      for (let py = py0; py <= py1; py++) {
        for (let px = px0; px <= px1; px++) {
          const u = (px + 0.5) / w;
          const v = 1 - (py + 0.5) / h;
          const x = m[0] * u + m[2] * v + m[4];
          const y = m[1] * u + m[3] * v + m[5];
          if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue;
          const o = (py * w + px) * cc.n;
          for (let k = 0; k < cc.n; k++) out[o + k] = cc.cmyk && k === 3 ? 255 : 0;
        }
      }
    }
  }
  return { bytes: out };
}

function pixelRects(p: ImagePlacement, rects: Rect[], w: number, h: number): Rect[] {
  const m = p.matrix;
  const det = m[0] * m[3] - m[1] * m[2];
  const out: Rect[] = [];
  if (Math.abs(det) < 1e-12) return out;
  for (const r of rects) {
    if (!intersects(p.bbox, r)) continue;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, y] of [
      [r.x, r.y],
      [r.x + r.w, r.y],
      [r.x, r.y + r.h],
      [r.x + r.w, r.y + r.h],
    ] as const) {
      const dx = x - m[4];
      const dy = y - m[5];
      const u = (dx * m[3] - dy * m[2]) / det;
      const v = (dy * m[0] - dx * m[1]) / det;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const x0 = Math.max(0, Math.floor(u0 * w));
    const x1 = Math.min(w, Math.ceil(u1 * w));
    const y0 = Math.max(0, Math.floor((1 - v1) * h));
    const y1 = Math.min(h, Math.ceil((1 - v0) * h));
    if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

function solidBlackImage(ctx: PDFDocument['context']): PDFRawStream {
  const d = PDFDict.withContext(ctx);
  d.set(N('Type'), N('XObject'));
  d.set(N('Subtype'), N('Image'));
  d.set(N('Width'), PDFNumber.of(1));
  d.set(N('Height'), PDFNumber.of(1));
  d.set(N('ColorSpace'), N('DeviceGray'));
  d.set(N('BitsPerComponent'), PDFNumber.of(8));
  return makeStream(ctx, d, Uint8Array.of(0), false);
}

export async function redactRegions(
  pdfDoc: PDFDocument,
  pageIndex: number,
  rects: Rect[],
  opts: RedactEngineOptions = {},
): Promise<RedactEngineResult> {
  const result: RedactEngineResult = {
    glyphsRemoved: 0,
    imagesRedacted: 0,
    imageRasterizationRequired: [],
    pathsRemoved: 0,
    annotsRemoved: 0,
    warnings: [],
  };
  if (rects.length === 0) return result;
  const ctx = pdfDoc.context;
  const ed = new PageEditor(pdfDoc, pageIndex);
  const an = ed.analysis;
  const minCov = opts.minGlyphCoverage ?? 0;
  const edits = new Map<string, Edit[]>();
  const addEdit = (key: string, e: Edit): void => {
    let l = edits.get(key);
    if (!l) edits.set(key, (l = []));
    l.push(e);
  };

  // ---- text (a shared form executed several times yields several runs for one op: union them)
  const hit = (g: { bbox: Rect }): boolean =>
    rects.some((r) => intersects(g.bbox, r) && (minCov <= 0 || overlapFraction(g.bbox, r) >= minCov));
  const byTextOp = new Map<string, { run: (typeof an.runs)[number]; removed: Set<number> }>();
  for (const run of an.runs) {
    const tag = `${run.streamKey}:${run.opIndex}`;
    let e = byTextOp.get(tag);
    if (!e) byTextOp.set(tag, (e = { run, removed: new Set() }));
    run.glyphs.forEach((g, i) => {
      if (hit(g)) e!.removed.add(i);
    });
  }
  for (const { run, removed } of byTextOp.values()) {
    if (removed.size === 0) continue;
    const unit = ed.unit(run.streamKey);
    result.glyphsRemoved += removed.size;
    addEdit(run.streamKey, {
      start: run.opIndex,
      end: run.opIndex,
      repl: removeGlyphOps(run, unit.ops[run.opIndex]!, removed),
    });
  }

  // ---- paths fully inside
  for (const p of an.paths) {
    if (p.clip || !p.clean) continue;
    if (
      !rects.some(
        (r) =>
          p.bbox.x >= r.x - 0.01 &&
          p.bbox.y >= r.y - 0.01 &&
          p.bbox.x + p.bbox.w <= r.x + r.w + 0.01 &&
          p.bbox.y + p.bbox.h <= r.y + r.h + 0.01,
      )
    )
      continue;
    const unit = ed.unit(p.streamKey);
    let ok = true;
    for (let i = p.startOp; i < p.endOp; i++) if (!PATH_OPS.has(unit.ops[i]!.op)) ok = false;
    if (!ok) continue;
    addEdit(p.streamKey, { start: p.startOp, end: p.endOp, repl: [] });
    result.pathsRemoved++;
  }

  // ---- images
  const byOp = new Map<string, ImagePlacement[]>();
  for (const im of an.images) {
    if (!rects.some((r) => intersects(im.bbox, r))) continue;
    const k = `${im.streamKey}:${im.opIndex}`;
    byOp.set(k, [...(byOp.get(k) ?? []), im]);
  }
  const counts = countRefs(ctx);
  const processedRefs = new Set<string>();
  for (const [opTag, placements] of byOp) {
    if (processedRefs.has(opTag)) continue;
    const im = placements[0]!;
    const unit = ed.unit(im.streamKey);
    const op = unit.ops[im.opIndex]!;
    if (im.kind === 'inline' && op.inline) {
      // inline images: paint a black square over the unit square (removes the data entirely)
      addEdit(im.streamKey, {
        start: im.opIndex,
        end: im.opIndex,
        repl: [
          mkOp('q'),
          mkOp('g', num(0)),
          mkOp('re', num(0), num(0), num(1), num(1)),
          mkOp('f'),
          mkOp('Q'),
        ],
      });
      result.imagesRedacted++;
      continue;
    }
    if (!im.ref) continue;
    const obj = ctx.lookup(im.ref);
    if (!(obj instanceof PDFStream)) continue;
    const allForRef = an.images.filter((x) => x.ref?.tag === im.ref!.tag);
    const placementsHere = allForRef.filter((x) => rects.some((r) => intersects(x.bbox, r)));
    const w = numOf(dictGet(ctx, obj.dict, 'Width'), 0);
    const h = numOf(dictGet(ctx, obj.dict, 'Height'), 0);
    const shared = (counts.get(im.ref.tag) ?? 0) > 1 || allForRef.length > 1;
    let newStream: PDFRawStream | undefined;

    const raw = blackenRaw(ctx, obj, placementsHere, rects);
    if (raw) {
      newStream = makeStream(ctx, obj.dict, raw.bytes);
    } else {
      let processed: ImageProcessResult | null = null;
      if (opts.imageProcessor && w && h) {
        try {
          processed = await opts.imageProcessor({
            width: w,
            height: h,
            data: obj instanceof PDFRawStream ? obj.contents : streamBytes(obj),
            filters: describeFilters(ctx, obj.dict),
            blackRects: placementsHere.flatMap((p) => pixelRects(p, rects, w, h)),
          });
        } catch (e) {
          result.warnings.push(`Image processor failed: ${(e as Error).message}`);
        }
      }
      if (processed) {
        const d = obj.dict.clone(ctx);
        for (const k of ['Filter', 'DecodeParms', 'DP', 'Decode', 'Length', 'Mask']) d.delete(N(k));
        d.set(N('Width'), PDFNumber.of(processed.width));
        d.set(N('Height'), PDFNumber.of(processed.height));
        d.set(N('ColorSpace'), N(processed.colorSpace));
        d.set(N('BitsPerComponent'), PDFNumber.of(8));
        if (processed.filter === 'DCTDecode') {
          d.set(N('Filter'), N('DCTDecode'));
          d.set(N('Length'), PDFNumber.of(processed.data.length));
          newStream = PDFRawStream.of(d, processed.data);
        } else newStream = makeStream(ctx, d, processed.data);
      } else {
        newStream = solidBlackImage(ctx);
        result.imageRasterizationRequired.push({
          resourceName: im.resourceName,
          streamKey: im.streamKey,
          width: w,
          height: h,
        });
        result.warnings.push(
          `An image (${w}x${h}) could not be edited pixel-wise and was replaced by a black image; supply an imageProcessor to preserve the rest of it.`,
        );
      }
    }

    if (shared) {
      const newRef = ctx.register(newStream);
      counts.set(newRef.tag, 1);
      const nm = ed.addXObject(im.streamKey, newRef);
      for (const [k, pl] of byOp) {
        const first = pl[0]!;
        if (first.ref?.tag !== im.ref.tag || first.streamKey !== im.streamKey) continue;
        const o = unit.ops[first.opIndex]!;
        if (o.op === 'Do')
          addEdit(im.streamKey, {
            start: first.opIndex,
            end: first.opIndex,
            repl: [{ ...o, operands: [{ t: 'name', v: nm }] }],
          });
        processedRefs.add(k);
      }
    } else {
      ctx.assign(im.ref, newStream);
    }
    result.imagesRedacted++;
  }

  // ---- apply content edits
  for (const [key, list] of edits) {
    const unit = ed.unit(key);
    // de-duplicate edits for the same start (Do renames can be queued more than once)
    const uniq = new Map<number, Edit>();
    for (const e of list) uniq.set(e.start, e);
    const sorted = [...uniq.values()].sort((a, b) => b.start - a.start);
    const ops = unit.ops.slice();
    for (const e of sorted) ops.splice(e.start, e.end - e.start + 1, ...e.repl);
    ed.setOps(key, ops);
  }
  ed.commit();

  // ---- annotations (+ page thumbnail, which would show the old content)
  result.annotsRemoved = removeAnnotations(pdfDoc, pageIndex, rects);
  pdfDoc.getPage(pageIndex).node.delete(N('Thumb'));
  return result;
}

function collectRefs(
  ctx: PDFDocument['context'],
  o: PDFObject | undefined,
  out: Set<string>,
  refs: PDFRef[],
  depth = 0,
): void {
  if (!o || depth > 6) return;
  if (o instanceof PDFRef) {
    if (out.has(o.tag)) return;
    out.add(o.tag);
    refs.push(o);
    collectRefs(ctx, ctx.lookup(o), out, refs, depth + 1);
  } else if (o instanceof PDFDict) {
    for (const [, v] of o.entries()) collectRefs(ctx, v, out, refs, depth + 1);
  } else if (o instanceof PDFStream) {
    collectRefs(ctx, o.dict, out, refs, depth + 1);
  } else if (o instanceof PDFArray) {
    for (let i = 0; i < o.size(); i++) collectRefs(ctx, o.get(i), out, refs, depth + 1);
  }
}

const VALUE_KEYS = ['V', 'DV', 'AP'];

function clearValue(d: PDFDict): void {
  for (const k of VALUE_KEYS) d.delete(N(k));
}

/** Clear the value (and appearance) of sibling widgets that share the field of the removed one. */
function clearSharedKids(ctx: PDFDocument['context'], kids: PDFArray, depth = 0): void {
  if (depth > 8) return;
  for (let i = 0; i < kids.size(); i++) {
    const kd = asDict(lookup(ctx, kids.get(i)));
    // A kid with its own /T is a different field (partial name), not another view of this value.
    if (!kd || kd.has(N('T'))) continue;
    clearValue(kd);
    const sub = lookup(ctx, kd.get(N('Kids')));
    if (sub instanceof PDFArray) clearSharedKids(ctx, sub, depth + 1);
  }
}

/**
 * Detach a removed widget from the AcroForm tree. The field value lives on the /Parent chain, so
 * /V, /DV and /AP are deleted from every ancestor (even when other kids remain: the value is
 * shared), dead /Kids refs are pruned and emptied fields leave /Fields.
 */
function detachWidget(ctx: PDFDocument['context'], g: PDFRef, fields: PDFArray | undefined): void {
  let child: PDFRef = g;
  let childEmpty = true;
  let d = asDict(ctx.lookup(g));
  const visited = new Set<string>([g.tag]);
  for (;;) {
    const pRef = d?.get(N('Parent'));
    if (!(pRef instanceof PDFRef) || visited.has(pRef.tag)) break;
    visited.add(pRef.tag);
    const parent = asDict(ctx.lookup(pRef));
    if (!parent) break;
    clearValue(parent);
    const kids = lookup(ctx, parent.get(N('Kids')));
    if (kids instanceof PDFArray) {
      if (childEmpty) {
        for (let i = kids.size() - 1; i >= 0; i--) {
          const k = kids.get(i);
          if (k instanceof PDFRef && k.tag === child.tag) kids.remove(i);
        }
      }
      clearSharedKids(ctx, kids);
      childEmpty = kids.size() === 0;
    } else childEmpty = true;
    child = pRef;
    d = parent;
  }
  if (childEmpty && fields) {
    for (let i = fields.size() - 1; i >= 0; i--) {
      const f = fields.get(i);
      if (f instanceof PDFRef && f.tag === child.tag) fields.remove(i);
    }
  }
}

function removeAnnotations(pdfDoc: PDFDocument, pageIndex: number, rects: Rect[]): number {
  const ctx = pdfDoc.context;
  const node = pdfDoc.getPage(pageIndex).node;
  const annots = lookup(ctx, node.get(N('Annots')));
  if (!(annots instanceof PDFArray)) return 0;
  const keep: PDFObject[] = [];
  const gone: PDFRef[] = [];
  const popups = new Set<string>();
  for (let i = 0; i < annots.size(); i++) {
    const raw = annots.get(i);
    const d = asDict(lookup(ctx, raw));
    const r = numArray(ctx, d?.get(N('Rect')));
    if (d && r && r.length >= 4) {
      const box: Rect = {
        x: Math.min(r[0]!, r[2]!),
        y: Math.min(r[1]!, r[3]!),
        w: Math.abs(r[2]! - r[0]!),
        h: Math.abs(r[3]! - r[1]!),
      };
      if (rects.some((q) => intersects(box, q))) {
        if (raw instanceof PDFRef) gone.push(raw);
        else {
          // direct dict: nothing to delete besides dropping it
        }
        const pop = d.get(N('Popup'));
        if (pop instanceof PDFRef) popups.add(pop.tag);
        continue;
      }
    }
    keep.push(raw);
  }
  // Popups of removed annotations (and replies to them) carry the same comment text: drop them too.
  if (popups.size > 0 || gone.length > 0) {
    const goneNow = new Set(gone.map((g) => g.tag));
    for (let i = keep.length - 1; i >= 0; i--) {
      const raw = keep[i]!;
      if (!(raw instanceof PDFRef)) continue;
      const kd = asDict(ctx.lookup(raw));
      const irt = kd?.get(N('IRT'));
      if (popups.has(raw.tag) || (irt instanceof PDFRef && goneNow.has(irt.tag))) {
        keep.splice(i, 1);
        gone.push(raw);
      }
    }
  }
  const removed = annots.size() - keep.length;
  if (removed === 0) return 0;
  const counts = countRefs(ctx);
  const arr = PDFArray.withContext(ctx);
  for (const k of keep) arr.push(k);
  node.set(N('Annots'), arr);
  // Remove widgets from the AcroForm field tree and delete data we own.
  const form = asDict(dictGet(ctx, asDict(lookup(ctx, ctx.trailerInfo.Root)), 'AcroForm'));
  const fields = form ? dictGet(ctx, form, 'Fields') : undefined;
  for (const g of gone) detachWidget(ctx, g, fields instanceof PDFArray ? fields : undefined);
  for (const g of gone) {
    const d = asDict(ctx.lookup(g));
    if (d) {
      for (const k of ['V', 'DV', 'Contents', 'RC']) d.delete(N(k));
    }
    const refs: PDFRef[] = [];
    const seen = new Set<string>([g.tag]);
    collectRefs(ctx, d?.get(N('AP')), seen, refs);
    for (const r of refs) if ((counts.get(r.tag) ?? 0) <= 1) ctx.delete(r);
    ctx.delete(g);
  }
  return removed;
}

export type { M };
