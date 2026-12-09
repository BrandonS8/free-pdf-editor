// @vitest-environment node
import type { PDFRef } from '@cantoo/pdf-lib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { N, streamBytes } from '../../core/content/pdfutil';
import { addPage, newDoc, setRes } from '../../core/content/testutil';
import { compressPdf, percentSaved } from './compress';
import type { EncodedJpeg, ImageCodec, ImageSource } from './types';

function noise(n: number, seed = 1): Uint8Array {
  const out = new Uint8Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s >>> 24;
  }
  return out;
}

function rawImage(pdf: PDFDocument, w: number, h: number, seed = 1): PDFRef {
  const ctx = pdf.context;
  const dict = ctx.obj({
    Type: 'XObject',
    Subtype: 'Image',
    Width: w,
    Height: h,
    ColorSpace: 'DeviceRGB',
    BitsPerComponent: 8,
  }) as PDFDict;
  return ctx.register(PDFRawStream.of(dict, noise(w * h * 3, seed)));
}

function imageDict(pdf: PDFDocument, ref: PDFRef): PDFDict {
  return (pdf.context.lookup(ref) as PDFRawStream).dict;
}
const num = (_pdf: PDFDocument, d: PDFDict, k: string): number => (d.lookup(N(k)) as PDFNumber).asNumber();

class FakeCodec implements ImageCodec {
  calls: Array<{ w: number; h: number; q: number; kind: string }> = [];
  constructor(private readonly size: (w: number, h: number) => number) {}
  async encode(src: ImageSource, w: number, h: number, q: number): Promise<EncodedJpeg | null> {
    this.calls.push({ w, h, q, kind: src.kind });
    return { bytes: noise(this.size(w, h), 9), width: w, height: h, channels: 3 };
  }
}

async function imagePdf(w: number, h: number, shownPts: number, extra?: (pdf: PDFDocument, ref: PDFRef) => void) {
  const { pdf, helvRef } = await newDoc();
  const img = rawImage(pdf, w, h);
  addPage(pdf, `q ${shownPts} 0 0 ${shownPts} 50 50 cm /Im1 Do Q`, helvRef, (page) => setRes(page, 'XObject', 'Im1', img));
  extra?.(pdf, img);
  return { bytes: await pdf.save({ useObjectStreams: false }), img };
}

async function reopen(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

describe('compressPdf: structure', () => {
  it('deflates uncompressed streams', async () => {
    const { pdf, helvRef } = await newDoc();
    const content = 'BT /F1 12 Tf 72 700 Td (hello world) Tj ET\n'.repeat(500);
    addPage(pdf, content, helvRef);
    const input = await pdf.save({ useObjectStreams: false });
    const res = await compressPdf(input, { level: 'recommended' });
    expect(res.unchanged).toBe(false);
    expect(res.newSize).toBeLessThan(input.length / 2);
    expect(res.stats.streamsDeflated).toBeGreaterThan(0);
    const out = await reopen(res.bytes);
    const c = out.getPage(0).node.Contents() as PDFRef | PDFArray | undefined;
    const stream = out.context.lookup(c instanceof PDFArray ? c.get(0) : c!);
    expect(new TextDecoder().decode(streamBytes(stream))).toBe(content);
  });

  it('merges identical streams and rewrites references', async () => {
    const { pdf, helvRef } = await newDoc();
    const data = noise(3000, 5);
    const mk = () => pdf.context.register(PDFRawStream.of(pdf.context.obj({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }) as PDFDict, data));
    const a = mk();
    const b = mk();
    addPage(pdf, 'q /A Do /B Do Q', helvRef, (page) => {
      setRes(page, 'XObject', 'A', a);
      setRes(page, 'XObject', 'B', b);
    });
    const input = await pdf.save({ useObjectStreams: false });
    const res = await compressPdf(input, { level: 'light' });
    expect(res.stats.streamsDeduped).toBe(1);
    const out = await reopen(res.bytes);
    const xo = out.getPage(0).node.Resources()!.lookup(N('XObject'), PDFDict);
    expect((xo.get(N('A')) as PDFRef).tag).toBe((xo.get(N('B')) as PDFRef).tag);
    expect(res.newSize).toBeLessThan(input.length - 2500);
  });

  it('removes unreachable objects, thumbnails and PieceInfo', async () => {
    const { pdf, helvRef } = await newDoc();
    const page = addPage(pdf, 'q Q', helvRef);
    const orphan = pdf.context.register(pdf.context.stream(noise(4000, 3)));
    expect(orphan).toBeTruthy();
    const thumb = pdf.context.register(pdf.context.stream(noise(2000, 4)));
    page.node.set(N('Thumb'), thumb);
    page.node.set(N('PieceInfo'), pdf.context.obj({ Foo: { Private: 1 } }));
    const input = await pdf.save({ useObjectStreams: false });
    const res = await compressPdf(input, { level: 'light' });
    const out = await reopen(res.bytes);
    const p = out.getPage(0).node;
    expect(p.has(N('Thumb'))).toBe(false);
    expect(p.has(N('PieceInfo'))).toBe(false);
    expect(res.newSize).toBeLessThan(input.length - 5000);
  });

  it('strips metadata only on Strong', async () => {
    const { pdf, helvRef } = await newDoc();
    addPage(pdf, 'q Q'.repeat(100), helvRef);
    pdf.setTitle('Secret title');
    pdf.setAuthor('Someone');
    const input = await pdf.save({ useObjectStreams: false });
    const strong = await reopen((await compressPdf(input, { level: 'strong' })).bytes);
    expect(strong.getTitle()).toBeUndefined();
    expect(strong.getAuthor()).toBeUndefined();
    const light = await reopen((await compressPdf(input, { level: 'light' })).bytes);
    expect(light.getTitle()).toBe('Secret title');
  });

  it('object streams shrink a document with many small objects', async () => {
    const { pdf, helvRef } = await newDoc();
    const page = addPage(pdf, 'q Q', helvRef);
    const refs: PDFRef[] = [];
    for (let i = 0; i < 400; i++) refs.push(pdf.context.register(pdf.context.obj({ Index: i, Name: `item-${i}`, Rect: [0, 0, i, i] })));
    page.node.set(PDFName.of('Extra'), pdf.context.obj(refs));
    const input = await pdf.save({ useObjectStreams: false });
    const res = await compressPdf(input, { level: 'light' });
    expect(res.newSize).toBeLessThan(input.length * 0.7);
    expect(new TextDecoder('latin1').decode(res.bytes)).toContain('/ObjStm');
    const out = await reopen(res.bytes);
    expect(out.getPageCount()).toBe(1);
  });

  it('never returns a bigger file', async () => {
    const { pdf, helvRef } = await newDoc();
    addPage(pdf, 'q Q', helvRef);
    const once = await compressPdf(await pdf.save({ useObjectStreams: false }), { level: 'recommended' });
    const twice = await compressPdf(once.bytes, { level: 'recommended' });
    expect(twice.newSize).toBeLessThanOrEqual(once.newSize);
    expect(twice.bytes.length).toBeLessThanOrEqual(once.bytes.length);
    if (twice.unchanged) expect(twice.bytes).toBe(once.bytes);
  });

  it('rejects encrypted input with a clear message', async () => {
    const { readFileSync } = await import('node:fs');
    const bytes = new Uint8Array(readFileSync('tests/fixtures/encrypted.pdf'));
    await expect(compressPdf(bytes, { level: 'light' })).rejects.toThrow(/password/i);
  });

  it('percentSaved', () => {
    expect(percentSaved(1000, 250)).toBe(75);
    expect(percentSaved(1000, 1200)).toBe(0);
    expect(percentSaved(0, 0)).toBe(0);
  });
});

describe('compressPdf: images (fake codec)', () => {
  it('downsamples an oversized image to the level dpi and re-encodes as JPEG', async () => {
    // 1200 px shown at 200 pt = 432 dpi; Recommended = 150 dpi -> ceil(200/72*150) = 417 px
    const { bytes, img } = await imagePdf(1200, 1200, 200);
    const codec = new FakeCodec(() => 20_000);
    const res = await compressPdf(bytes, { level: 'recommended', codec });
    expect(codec.calls).toHaveLength(1);
    expect(codec.calls[0]).toMatchObject({ w: 417, h: 417, q: 0.75, kind: 'raw' });
    expect(res.stats.imagesDownsampled).toBe(1);
    const out = await reopen(res.bytes);
    const d = imageDict(out, img);
    expect(num(out, d, 'Width')).toBe(417);
    expect((d.lookup(N('Filter')) as PDFName).decodeText()).toBe('DCTDecode');
    expect(res.newSize).toBeLessThan(bytes.length / 10);
  });

  it('uses the largest placement when an image is used twice', async () => {
    const { pdf, helvRef } = await newDoc();
    const img = rawImage(pdf, 1000, 1000);
    addPage(pdf, 'q 100 0 0 100 0 0 cm /Im1 Do Q q 400 0 0 400 0 0 cm /Im1 Do Q', helvRef, (p) => setRes(p, 'XObject', 'Im1', img));
    const codec = new FakeCodec(() => 10_000);
    await compressPdf(await pdf.save({ useObjectStreams: false }), { level: 'strong', codec });
    // 400 pt at 96 dpi = 534 px
    expect(codec.calls[0]).toMatchObject({ w: 534, h: 534, q: 0.6 });
  });

  it('keeps the original when the codec result is bigger', async () => {
    const { bytes, img } = await imagePdf(1200, 1200, 200);
    const codec = new FakeCodec(() => 5_000_000);
    const res = await compressPdf(bytes, { level: 'recommended', codec });
    expect(res.stats.imagesRecompressed).toBe(0);
    const out = await reopen(res.bytes);
    expect(num(out, imageDict(out, img), 'Width')).toBe(1200);
    expect(res.newSize).toBeLessThanOrEqual(bytes.length);
  });

  it('does not touch low-resolution images at Light, and never upscales', async () => {
    const { bytes } = await imagePdf(300, 300, 300); // 72 dpi
    const codec = new FakeCodec(() => 100);
    await compressPdf(bytes, { level: 'light', codec });
    expect(codec.calls).toHaveLength(0);
    const r = await compressPdf(bytes, { level: 'recommended', codec });
    expect(codec.calls.every((c) => c.w <= 300 && c.h <= 300)).toBe(true);
    expect(r.newSize).toBeLessThanOrEqual(bytes.length);
  });

  it('skips images with masks, Decode arrays or unsupported colour spaces', async () => {
    for (const mutate of [
      (d: PDFDict) => d.set(N('Mask'), PDFArray.withContext(d.context)),
      (d: PDFDict) => d.set(N('Decode'), d.context.obj([1, 0, 1, 0, 1, 0])),
      (d: PDFDict) => d.set(N('ColorSpace'), N('DeviceCMYK')),
      (d: PDFDict) => d.set(N('BitsPerComponent'), PDFNumber.of(16)),
    ]) {
      const { bytes } = await imagePdf(1200, 1200, 200, (pdf, ref) => mutate(imageDict(pdf, ref)));
      const codec = new FakeCodec(() => 100);
      await compressPdf(bytes, { level: 'strong', codec });
      expect(codec.calls).toHaveLength(0);
    }
  });

  it('leaves the soft mask alone', async () => {
    let sm: PDFRef | undefined;
    const { bytes, img } = await imagePdf(1200, 1200, 200, (pdf, ref) => {
      const maskDict = pdf.context.obj({ Type: 'XObject', Subtype: 'Image', Width: 50, Height: 50, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }) as PDFDict;
      sm = pdf.context.register(PDFRawStream.of(maskDict, noise(2500, 7)));
      imageDict(pdf, ref).set(N('SMask'), sm);
    });
    const codec = new FakeCodec(() => 10_000);
    const res = await compressPdf(bytes, { level: 'recommended', codec });
    expect(res.stats.imagesRecompressed).toBe(1);
    const out = await reopen(res.bytes);
    const d = imageDict(out, img);
    expect(d.has(N('SMask'))).toBe(true);
  });
});
