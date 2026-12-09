import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_SIDE, clampCrop, cropBox, cropPixels, downscaleSize, imageBox, imageObject, isImageFile, isPdfFile, svgRasterSize } from './images';

describe('downscaleSize', () => {
  it('leaves images within the limit alone', () => {
    expect(downscaleSize(1000, 500)).toEqual({ w: 1000, h: 500, scale: 1 });
    expect(downscaleSize(MAX_IMAGE_SIDE, 10)).toEqual({ w: MAX_IMAGE_SIDE, h: 10, scale: 1 });
  });

  it('scales the longer side down to the max, keeping aspect', () => {
    expect(downscaleSize(8192, 4096)).toEqual({ w: 4096, h: 2048, scale: 0.5 });
    const t = downscaleSize(3000, 12000);
    expect(t.h).toBe(4096);
    expect(t.w).toBe(1024);
  });

  it('never returns a zero side and handles bad input', () => {
    expect(downscaleSize(100000, 1).h).toBe(1);
    expect(downscaleSize(0, 10)).toEqual({ w: 0, h: 0, scale: 1 });
  });
});

describe('svgRasterSize', () => {
  it('rasterises near the target and respects the cap', () => {
    expect(svgRasterSize(100, 50)).toEqual({ w: 1536, h: 768 });
    expect(svgRasterSize(0, 0)).toEqual({ w: 1536, h: 1536 });
    expect(svgRasterSize(100, 50, 9000, 4096)).toEqual({ w: 4096, h: 2048 });
  });
});

describe('imageBox', () => {
  const page = { width: 600, height: 800 };
  it('uses the 96-dpi size when it fits and centres on the page', () => {
    expect(imageBox(400, 200, page)).toEqual({ x: 150, y: 325, w: 300, h: 150 });
  });
  it('limits big images to 60% of the page, keeping aspect', () => {
    const b = imageBox(4000, 3000, page);
    expect(b.w).toBeCloseTo(360);
    expect(b.h).toBeCloseTo(270);
  });
  it('centres on a point and clamps inside the page', () => {
    const b = imageBox(400, 200, page, { x: 0, y: 0 });
    expect(b.x).toBe(0);
    expect(b.y).toBe(0);
    const c = imageBox(400, 200, page, { x: 600, y: 800 });
    expect(c.x + c.w).toBe(600);
    expect(c.y + c.h).toBe(800);
  });
});

describe('crop math', () => {
  it('clamps crop fractions', () => {
    expect(clampCrop({ x: -1, y: 2, w: 5, h: 0 })).toMatchObject({ x: 0 });
    const c = clampCrop({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 });
    expect(c.x + c.w).toBeLessThanOrEqual(1);
    expect(c.y + c.h).toBeLessThanOrEqual(1);
  });

  it('keeps the kept region in place for an unrotated image', () => {
    const o = { x: 100, y: 200, w: 200, h: 100, rotation: 0 };
    expect(cropBox(o, { x: 0.25, y: 0, w: 0.5, h: 1 })).toEqual({ x: 150, y: 200, w: 100, h: 100 });
    expect(cropBox(o, { x: 0, y: 0.5, w: 1, h: 0.5 })).toEqual({ x: 100, y: 250, w: 200, h: 50 });
  });

  it('keeps the kept region in place for a rotated image', () => {
    // 90 degrees clockwise about the centre (200, 250): the image's left half ends up at the top.
    const o = { x: 100, y: 200, w: 200, h: 100, rotation: 90 };
    const b = cropBox(o, { x: 0, y: 0, w: 0.5, h: 1 });
    expect(b.w).toBe(100);
    expect(b.h).toBe(100);
    // Local centre of the left half is (-50, 0) from the centre; rotated 90 deg cw -> (0, -50).
    expect(b.x + b.w / 2).toBeCloseTo(200);
    expect(b.y + b.h / 2).toBeCloseTo(200);
  });

  it('converts to pixel rectangles', () => {
    expect(cropPixels(1000, 500, { x: 0.1, y: 0.2, w: 0.5, h: 0.5 })).toEqual({ sx: 100, sy: 100, sw: 500, sh: 250 });
    const px = cropPixels(10, 10, { x: 0.99, y: 0.99, w: 1, h: 1 });
    expect(px.sw).toBeGreaterThanOrEqual(1);
    expect(px.sx + px.sw).toBeLessThanOrEqual(10);
  });
});

describe('file classification and object', () => {
  it('detects images and PDFs by type or extension', () => {
    expect(isImageFile({ type: 'image/webp', name: 'a' })).toBe(true);
    expect(isImageFile({ type: '', name: 'photo.HEIC' })).toBe(true);
    expect(isImageFile({ type: 'application/pdf', name: 'a.pdf' })).toBe(false);
    expect(isPdfFile({ type: '', name: 'A.PDF' })).toBe(true);
  });

  it('builds an image object with natural size', () => {
    const o = imageObject({ dataUrl: 'data:image/png;base64,AA', mime: 'image/png', width: 400, height: 200 }, 'p', { width: 600, height: 800 }, undefined, { id: 'i', now: 3 });
    expect(o).toMatchObject({ id: 'i', type: 'image', naturalW: 400, naturalH: 200, w: 300, h: 150, mime: 'image/png', createdAt: 3 });
  });
});
