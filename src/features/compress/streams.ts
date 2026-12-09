/** Structural clean-ups on a pdf-lib document: deflate, dedupe, sweep, strip. Pure TS. */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from '@cantoo/pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from '@cantoo/pdf-lib';
import { zlibSync } from 'fflate';
import { N, lookup, makeStream, nameOf, streamBytes } from '../../core/content/pdfutil';

const MIN_STREAM = 64;

function filterNames(ctx: PDFContext, dict: PDFDict): string[] | null {
  const f = lookup(ctx, dict.get(N('Filter')));
  if (!f) return [];
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) {
    const out: string[] = [];
    for (const e of f.asArray()) {
      const n = nameOf(lookup(ctx, e));
      if (!n) return null;
      out.push(n);
    }
    return out;
  }
  return null;
}

function hasParms(dict: PDFDict): boolean {
  return dict.has(N('DecodeParms')) || dict.has(N('DP'));
}

/**
 * Deflate streams: uncompressed ones always (when it helps), plain-Flate ones again at level 9
 * when `recompress` is set. pdf-lib's own content streams (not raw) are converted too.
 * Streams that are only worth touching when smaller are left alone otherwise.
 */
export function deflateStreams(ctx: PDFContext, recompress: boolean): number {
  let changed = 0;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const dict = obj.dict;
      const type = nameOf(lookup(ctx, dict.get(N('Type'))));
      if (type === 'Metadata' || type === 'XRef' || type === 'ObjStm' || dict.has(N('F'))) continue;
      const filters = filterNames(ctx, dict);
      if (filters === null) continue;
      const data = obj.getContents();
      if (filters.length === 0) {
        if (data.length < MIN_STREAM) continue;
        const z = zlibSync(data, { level: 9 });
        if (z.length >= data.length) continue;
        const next = dict.clone(ctx);
        next.set(N('Filter'), N('FlateDecode'));
        next.set(N('Length'), PDFNumber.of(z.length));
        ctx.assign(ref, PDFRawStream.of(next, z));
        changed++;
      } else if (recompress && filters.length === 1 && filters[0] === 'FlateDecode' && !hasParms(dict)) {
        const plain = streamBytes(obj);
        if (plain.length === 0) continue;
        const z = zlibSync(plain, { level: 9 });
        if (z.length >= data.length) continue;
        const next = dict.clone(ctx);
        next.set(N('Length'), PDFNumber.of(z.length));
        ctx.assign(ref, PDFRawStream.of(next, z));
        changed++;
      }
    } else if (obj instanceof PDFStream) {
      const plain = streamBytes(obj);
      if (plain.length < MIN_STREAM) continue;
      ctx.assign(ref, makeStream(ctx, obj.dict, plain, true));
      changed++;
    }
  }
  return changed;
}

function fnv(data: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Replace every reference to `from` by `to`, in every object and in the trailer. */
export function rewriteRefs(ctx: PDFContext, map: Map<string, PDFRef>): void {
  if (map.size === 0) return;
  const fix = (v: PDFObject | undefined): PDFObject | undefined =>
    v instanceof PDFRef ? map.get(v.tag) : undefined;
  const visit = (o: PDFObject | undefined): void => {
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) {
      for (const [k, v] of o.entries()) {
        const r = fix(v);
        if (r) o.set(k, r);
        else if (v instanceof PDFDict || v instanceof PDFArray) visit(v);
      }
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) {
        const v = o.get(i);
        const r = fix(v);
        if (r) o.set(i, r);
        else if (v instanceof PDFDict || v instanceof PDFArray) visit(v);
      }
    }
  };
  for (const [, obj] of ctx.enumerateIndirectObjects()) visit(obj);
  const t = ctx.trailerInfo;
  for (const key of ['Root', 'Info', 'Encrypt'] as const) {
    const r = fix(t[key]);
    if (r) t[key] = r;
  }
  visit(t.ID);
}

/** Merge byte-identical streams with identical dictionaries. Returns how many were merged. */
export function dedupeStreams(ctx: PDFContext): number {
  const buckets = new Map<string, Array<{ ref: PDFRef; data: Uint8Array }>>();
  const merge = new Map<string, PDFRef>();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const data = obj.getContents();
    if (data.length < 32) continue;
    const d = obj.dict.clone(ctx);
    d.delete(N('Length'));
    const key = `${d.toString()}|${data.length}|${fnv(data)}`;
    const list = buckets.get(key);
    if (!list) {
      buckets.set(key, [{ ref, data }]);
      continue;
    }
    const hit = list.find((e) => sameBytes(e.data, data));
    if (hit) merge.set(ref.tag, hit.ref);
    else list.push({ ref, data });
  }
  rewriteRefs(ctx, merge);
  return merge.size;
}

/** Delete indirect objects not reachable from the trailer. Returns how many were removed. */
export function sweepUnreachable(ctx: PDFContext): number {
  const seen = new Set<string>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const v of [t.Root, t.Info, t.Encrypt, t.ID]) if (v) stack.push(v);
  while (stack.length) {
    let o = stack.pop()!;
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      const t2 = ctx.lookup(o);
      if (t2) stack.push(t2);
      continue;
    }
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) for (const [, v] of o.entries()) stack.push(v);
    else if (o instanceof PDFArray) for (const v of o.asArray()) stack.push(v);
  }
  let removed = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!seen.has(ref.tag)) {
      ctx.delete(ref);
      removed++;
    }
  }
  return removed;
}

/** Remove thumbnails (/Thumb) and private application data (/PieceInfo). Returns entries dropped. */
export function stripExtras(pdf: PDFDocument, metadata: boolean): { dropped: number; metadata: boolean } {
  const ctx = pdf.context;
  let dropped = 0;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (!dict) continue;
    const type = nameOf(lookup(ctx, dict.get(N('Type'))));
    const isPage = type === 'Page' || (type === undefined && dict.has(N('Contents')) && dict.has(N('Parent')));
    if (isPage && dict.has(N('Thumb'))) {
      dict.delete(N('Thumb'));
      dropped++;
    }
    if (dict.has(N('PieceInfo')) && (isPage || type === 'Catalog' || type === 'Pages')) {
      dict.delete(N('PieceInfo'));
      dropped++;
    }
  }
  let removedMeta = false;
  if (metadata) {
    const info = ctx.trailerInfo.Info ? ctx.lookup(ctx.trailerInfo.Info) : undefined;
    if (info instanceof PDFDict) {
      for (const key of info.keys()) {
        if (key.decodeText() !== 'Producer') {
          info.delete(key);
          removedMeta = true;
        }
      }
    }
    if (pdf.catalog.has(N('Metadata'))) {
      pdf.catalog.delete(N('Metadata'));
      removedMeta = true;
    }
  }
  return { dropped, metadata: removedMeta };
}
