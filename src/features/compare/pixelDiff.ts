/** Pixel comparison of two rendered pages. Works on plain RGBA buffers (no DOM needed). */

export interface ImageDataLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PixelDiff {
  width: number;
  height: number;
  /** 1 where the pixel differs by more than the threshold. */
  mask: Uint8Array;
  changed: number;
}

/**
 * Compare two images on a canvas as large as the bigger one; anywhere an image does not reach counts
 * as white paper. A difference is a channel delta above `threshold` (0..255). A null image is blank.
 */
export function diffImages(a: ImageDataLike | null, b: ImageDataLike | null, threshold: number): PixelDiff {
  const width = Math.max(a?.width ?? 0, b?.width ?? 0);
  const height = Math.max(a?.height ?? 0, b?.height ?? 0);
  const mask = new Uint8Array(width * height);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inA = a && x < a.width && y < a.height;
      const inB = b && x < b.width && y < b.height;
      const pa = inA ? (y * a.width + x) * 4 : -1;
      const pb = inB ? (y * b.width + x) * 4 : -1;
      const dr = Math.abs((pa >= 0 ? a!.data[pa]! : 255) - (pb >= 0 ? b!.data[pb]! : 255));
      const dg = Math.abs((pa >= 0 ? a!.data[pa + 1]! : 255) - (pb >= 0 ? b!.data[pb + 1]! : 255));
      const db = Math.abs((pa >= 0 ? a!.data[pa + 2]! : 255) - (pb >= 0 ? b!.data[pb + 2]! : 255));
      if (dr > threshold || dg > threshold || db > threshold) {
        mask[y * width + x] = 1;
        changed++;
      }
    }
  }
  return { width, height, mask, changed };
}

export type Mode = 'overlay' | 'before' | 'after';

const pix = (img: ImageDataLike | null, x: number, y: number, c: number): number =>
  img && x < img.width && y < img.height ? img.data[(y * img.width + x) * 4 + c]! : 255;

/** RGBA image of the diff: faded page (the "after" one when present) with changed pixels in magenta. */
export function renderOverlay(
  a: ImageDataLike | null,
  b: ImageDataLike | null,
  diff: PixelDiff,
  mode: Mode = 'overlay',
): ImageDataLike {
  const { width, height, mask } = diff;
  const data = new Uint8ClampedArray(width * height * 4);
  const base = mode === 'before' ? a : mode === 'after' ? b : (b ?? a);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (mode === 'overlay') {
        if (mask[y * width + x]) {
          data[o] = 255;
          data[o + 1] = 0;
          data[o + 2] = 255;
        } else {
          for (let c = 0; c < 3; c++) data[o + c] = 255 - (255 - pix(base, x, y, c)) * 0.35;
        }
      } else {
        for (let c = 0; c < 3; c++) data[o + c] = pix(base, x, y, c);
      }
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Scale at which both pages are rendered: the larger page fits `targetWidth` px, capped at 2x. */
export function commonScale(sizesPts: Array<{ w: number; h: number } | null>, targetWidth = 1000, maxPixels = 8_000_000): number {
  let maxW = 1;
  let maxH = 1;
  for (const s of sizesPts) {
    if (!s) continue;
    maxW = Math.max(maxW, s.w);
    maxH = Math.max(maxH, s.h);
  }
  const byWidth = Math.min(2, targetWidth / maxW);
  const byArea = Math.sqrt(maxPixels / (maxW * maxH));
  return Math.max(0.1, Math.min(byWidth, byArea));
}
