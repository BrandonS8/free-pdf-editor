/** Image downsampling / JPEG re-encoding for the compressor. */
import { PDFArray, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import type { PDFContext, PDFDict, PDFDocument , PDFRef } from '@cantoo/pdf-lib';
import { analyzePage } from '../../core/content';
import { N, lookup, nameOf, numOf, streamBytes } from '../../core/content/pdfutil';
import { displayedSize, maxUse, targetPixelSize } from './placements';
import type { Use } from './placements';
import type { ImageCodec, ImageSource, LevelSettings } from './types';

const MIN_IMAGE_BYTES = 4096;

/** Largest displayed size of each image XObject (keyed by ref tag) across every page and form. */
export function collectImageUses(pdf: PDFDocument): Map<string, Use[]> {
  const uses = new Map<string, Use[]>();
  const n = pdf.getPageCount();
  for (let i = 0; i < n; i++) {
    try {
      for (const img of analyzePage(pdf, i).images) {
        if (img.kind !== 'xobject' || !img.ref) continue;
        const list = uses.get(img.ref.tag) ?? [];
        list.push(displayedSize(img.matrix));
        uses.set(img.ref.tag, list);
      }
    } catch {
      // A page the content engine cannot read: its images are simply left alone.
    }
  }
  return uses;
}

interface Eligible {
  width: number;
  height: number;
  channels: 1 | 3;
  kind: 'jpeg' | 'flate';
}

function channelsOf(ctx: PDFContext, dict: PDFDict): 1 | 3 | null {
  const cs = lookup(ctx, dict.get(N('ColorSpace')));
  if (cs instanceof PDFName) {
    const n = cs.decodeText();
    return n === 'DeviceRGB' ? 3 : n === 'DeviceGray' ? 1 : null;
  }
  if (cs instanceof PDFArray && cs.size() >= 2 && nameOf(lookup(ctx, cs.get(0))) === 'ICCBased') {
    const prof = lookup(ctx, cs.get(1));
    const d = prof && 'dict' in prof ? (prof as { dict: PDFDict }).dict : undefined;
    const nComp = d ? numOf(lookup(ctx, d.get(N('N'))), 0) : 0;
    return nComp === 1 ? 1 : nComp === 3 ? 3 : null;
  }
  return null;
}

/** Decide whether an image stream is safe to re-encode; null when it is not. */
export function classifyImage(ctx: PDFContext, stream: PDFRawStream): Eligible | null {
  const dict = stream.dict;
  if (nameOf(lookup(ctx, dict.get(N('Subtype')))) !== 'Image') return null;
  for (const k of ['Mask', 'Decode', 'OPI', 'Alternates']) if (dict.has(N(k))) return null;
  const im = lookup(ctx, dict.get(N('ImageMask')));
  if (im && String(im) === 'true') return null;
  if (numOf(lookup(ctx, dict.get(N('BitsPerComponent'))), 0) !== 8) return null;
  const sm = lookup(ctx, dict.get(N('SMask')));
  if (sm && 'dict' in sm && (sm as { dict: PDFDict }).dict.has(N('Matte'))) return null;
  const channels = channelsOf(ctx, dict);
  if (!channels) return null;
  const width = numOf(lookup(ctx, dict.get(N('Width'))), 0);
  const height = numOf(lookup(ctx, dict.get(N('Height'))), 0);
  if (width < 2 || height < 2) return null;
  const f = lookup(ctx, dict.get(N('Filter')));
  const fname = f instanceof PDFName ? f.decodeText() : f instanceof PDFArray && f.size() === 1 ? nameOf(lookup(ctx, f.get(0))) : undefined;
  if (fname === 'DCTDecode') {
    if (dict.has(N('DecodeParms'))) return null;
    return { width, height, channels, kind: 'jpeg' };
  }
  if (fname === 'FlateDecode' || (f === undefined && !dict.has(N('Filter')))) {
    return { width, height, channels, kind: 'flate' };
  }
  return null;
}

export interface ImagePassResult {
  recompressed: number;
  downsampled: number;
  warnings: string[];
}

/** Re-encode images in place (only when the result is clearly smaller). */
export async function recompressImages(
  pdf: PDFDocument,
  codec: ImageCodec,
  settings: LevelSettings,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<ImagePassResult> {
  const ctx = pdf.context;
  const uses = collectImageUses(pdf);
  const result: ImagePassResult = { recompressed: 0, downsampled: 0, warnings: [] };
  const jobs: Array<[PDFRef, PDFRawStream, Eligible, Use]> = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const list = uses.get(ref.tag);
    if (!list) continue;
    const info = classifyImage(ctx, obj);
    if (!info || obj.getContents().length < MIN_IMAGE_BYTES) continue;
    jobs.push([ref, obj, info, maxUse(list)]);
  }
  let failed = 0;
  for (let i = 0; i < jobs.length; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    onProgress?.(i / Math.max(1, jobs.length));
    const [ref, obj, info, use] = jobs[i]!;
    const target = targetPixelSize(info.width, info.height, use, settings.targetDpi);
    if (!target.changed && !settings.reencodeJpegs) continue;
    try {
      let src: ImageSource;
      if (info.kind === 'jpeg') src = { kind: 'jpeg', bytes: obj.getContents() };
      else {
        const data = streamBytes(obj);
        if (data.length !== info.width * info.height * info.channels) continue;
        src = { kind: 'raw', width: info.width, height: info.height, channels: info.channels, data };
      }
      const out = await codec.encode(src, target.width, target.height, settings.jpegQuality);
      if (!out) continue;
      const before = obj.getContents().length;
      // Same-size re-encodes must pay for the generation loss; downsampled ones just need to shrink.
      const need = target.changed ? 0.98 : 0.85;
      if (out.bytes.length >= before * need) continue;
      const dict = obj.dict.clone(ctx);
      dict.set(N('Width'), PDFNumber.of(out.width));
      dict.set(N('Height'), PDFNumber.of(out.height));
      dict.set(N('BitsPerComponent'), PDFNumber.of(8));
      dict.set(N('Filter'), N('DCTDecode'));
      dict.delete(N('DecodeParms'));
      dict.set(N('Length'), PDFNumber.of(out.bytes.length));
      if (out.channels !== info.channels) dict.set(N('ColorSpace'), N(out.channels === 3 ? 'DeviceRGB' : 'DeviceGray'));
      ctx.assign(ref, PDFRawStream.of(dict, out.bytes));
      result.recompressed++;
      if (target.changed) result.downsampled++;
    } catch {
      failed++;
    }
  }
  onProgress?.(1);
  if (failed) result.warnings.push(`${failed} image(s) could not be re-encoded and were kept as they are.`);
  return result;
}
