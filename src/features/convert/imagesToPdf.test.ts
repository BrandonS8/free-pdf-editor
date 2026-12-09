// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { buildImagesPdf, FIT_DPI, pageLayout, type PreparedImage } from './imagesToPdf';

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('pageLayout', () => {
  it('fit: page is the image at FIT_DPI plus margins', () => {
    const L = pageLayout({ width: 300, height: 150 }, 'fit', 0);
    expect(FIT_DPI).toBe(150);
    expect(L.pageWidth).toBeCloseTo(144, 6);
    expect(L.pageHeight).toBeCloseTo(72, 6);
    expect(L.drawWidth).toBeCloseTo(144, 6);
    expect(L.x).toBe(0);

    const withMargin = pageLayout({ width: 300, height: 150 }, 'fit', 10);
    expect(withMargin.pageWidth).toBeCloseTo(164, 6);
    expect(withMargin.x).toBe(10);
    expect(withMargin.y).toBe(10);
  });

  it('letter portrait: scales into the margins and centres', () => {
    const L = pageLayout({ width: 1000, height: 2000 }, 'letter', 36);
    expect(L.pageWidth).toBe(612);
    expect(L.pageHeight).toBe(792);
    // limited by height: (792 - 72) / 2000 = 0.36
    expect(L.drawWidth).toBeCloseTo(360, 6);
    expect(L.drawHeight).toBeCloseTo(720, 6);
    expect(L.x).toBeCloseTo((612 - 360) / 2, 6);
    expect(L.y).toBeCloseTo(36, 6);
  });

  it('landscape images get a landscape page', () => {
    const L = pageLayout({ width: 2000, height: 1000 }, 'letter', 36);
    expect(L.pageWidth).toBe(792);
    expect(L.pageHeight).toBe(612);
  });

  it('A4 uses A4 points and never leaves the image outside the margins', () => {
    const L = pageLayout({ width: 4000, height: 3000 }, 'a4', 20);
    expect(L.pageWidth).toBeCloseTo(841.89, 2);
    expect(L.pageHeight).toBeCloseTo(595.28, 2);
    expect(L.drawWidth).toBeLessThanOrEqual(L.pageWidth - 40 + 1e-9);
    expect(L.drawHeight).toBeLessThanOrEqual(L.pageHeight - 40 + 1e-9);
  });
});

describe('buildImagesPdf', () => {
  it('makes one page per image with the layout page size', async () => {
    const png: PreparedImage = {
      bytes: new Uint8Array(Buffer.from(PNG_1X1, 'base64')),
      kind: 'png',
      width: 1,
      height: 1,
    };
    const bytes = await buildImagesPdf([png, png, png], { size: 'fit', marginPt: 0 });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(3);
    const { width, height } = pdf.getPage(0).getSize();
    expect(width).toBeCloseTo(72 / FIT_DPI, 6);
    expect(height).toBeCloseTo(72 / FIT_DPI, 6);
  });

  it('rejects an empty list', async () => {
    await expect(buildImagesPdf([], { size: 'fit', marginPt: 0 })).rejects.toThrow();
  });
});
