/**
 * Compress PDF bytes. Pure TS: runs in the browser and in node (images need an `ImageCodec`).
 * Never returns a larger file: when nothing helps, the input is returned and `unchanged` is set.
 */
import { EncryptedPDFError, PDFDocument } from '@cantoo/pdf-lib';
import { dedupeStreams, deflateStreams, stripExtras, sweepUnreachable } from './streams';
import { recompressImages } from './images';
import { LEVELS } from './types';
import type { CompressOptions, CompressResult } from './types';

export async function compressPdf(input: Uint8Array, opts: CompressOptions): Promise<CompressResult> {
  const settings = LEVELS[opts.level];
  const progress = opts.onProgress ?? (() => undefined);
  const warnings: string[] = [];
  const stats = {
    imagesRecompressed: 0,
    imagesDownsampled: 0,
    streamsDeflated: 0,
    streamsDeduped: 0,
    objectsRemoved: 0,
    metadataRemoved: false,
  };
  const abortCheck = () => {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  };

  progress(0.02, 'Reading');
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(input, { updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError) throw Object.assign(new Error('This PDF is password-protected. Remove the protection before compressing.'), { cause: e });
    throw e;
  }

  const extras = stripExtras(pdf, settings.stripMetadata);
  stats.metadataRemoved = extras.metadata;
  abortCheck();

  if (opts.codec) {
    progress(0.1, 'Images');
    const r = await recompressImages(pdf, opts.codec, settings, (f) => progress(0.1 + f * 0.6, 'Images'), opts.signal);
    stats.imagesRecompressed = r.recompressed;
    stats.imagesDownsampled = r.downsampled;
    warnings.push(...r.warnings);
  }
  abortCheck();

  progress(0.75, 'Streams');
  stats.streamsDeflated = deflateStreams(pdf.context, settings.recompressFlate);
  stats.streamsDeduped = dedupeStreams(pdf.context);
  stats.objectsRemoved = sweepUnreachable(pdf.context);

  progress(0.9, 'Saving');
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  progress(1, 'Done');
  if (bytes.length >= input.length) {
    return { bytes: input, originalSize: input.length, newSize: input.length, unchanged: true, stats, warnings };
  }
  return { bytes, originalSize: input.length, newSize: bytes.length, unchanged: false, stats, warnings };
}

/** Percentage saved, 0..100, one decimal. */
export function percentSaved(original: number, now: number): number {
  return original > 0 ? Math.max(0, Math.round(((original - now) / original) * 1000) / 10) : 0;
}
