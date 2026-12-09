/**
 * Turn a photo/scan of a handwritten signature into a transparent PNG. The algorithms are pure
 * functions over RGBA `Uint8ClampedArray`s (so they run in node/jsdom tests); the canvas wrapper at
 * the bottom is the only browser-dependent part.
 */

export interface RemoveBackgroundOptions {
  /** 0..255: luminance at or above this (relative to the estimated paper) is fully transparent. Default auto. */
  cutoff?: number;
  /** Width of the soft edge between opaque and transparent, in luminance levels. Default 50. */
  softness?: number;
  /** Contrast multiplier for the ink colour (1 = none). Default 1. */
  contrast?: number;
}

const lum = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** Paper brightness: the 90th percentile of luminance (ink is a small minority of pixels). */
export function estimatePaperLevel(data: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 16) continue;
    hist[Math.round(lum(data[i]!, data[i + 1]!, data[i + 2]!))]!++;
    n++;
  }
  if (n === 0) return 255;
  const target = n * 0.9;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= target) return v;
  }
  return 255;
}

/**
 * Make paper-coloured pixels transparent, keep ink opaque (with a soft anti-aliased edge).
 * Returns a new array; the input is not modified.
 */
export function removeBackground(data: Uint8ClampedArray, opts: RemoveBackgroundOptions = {}): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const paper = estimatePaperLevel(data);
  const soft = Math.max(1, opts.softness ?? 50);
  // Everything within ~15% of the paper level counts as paper.
  const cutoff = opts.cutoff ?? Math.max(60, paper - Math.max(12, paper * 0.15));
  const contrast = opts.contrast ?? 1;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const a0 = data[i + 3]!;
    const l = lum(r, g, b);
    // 1 at/below (cutoff - soft), 0 at/above cutoff.
    const ink = Math.min(1, Math.max(0, (cutoff - l) / soft));
    const alpha = Math.round(ink * a0);
    const k = contrast;
    out[i] = clampByte((r - 128) * k + 128 - (k > 1 ? (k - 1) * 40 : 0));
    out[i + 1] = clampByte((g - 128) * k + 128 - (k > 1 ? (k - 1) * 40 : 0));
    out[i + 2] = clampByte((b - 128) * k + 128 - (k > 1 ? (k - 1) * 40 : 0));
    out[i + 3] = alpha;
  }
  return out;
}

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bounding box of pixels with alpha above `alphaMin`, grown by `pad` (clamped), or null when blank. */
export function cropBounds(data: Uint8ClampedArray, width: number, height: number, alphaMin = 24, pad = 0): PixelRect | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > alphaMin) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad);
  y1 = Math.min(height - 1, y1 + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copy a rectangle out of an RGBA buffer. */
export function cropData(data: Uint8ClampedArray, width: number, r: PixelRect): Uint8ClampedArray {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const src = ((r.y + y) * width + r.x) * 4;
    out.set(data.subarray(src, src + r.w * 4), y * r.w * 4);
  }
  return out;
}

/** Recolour every pixel's RGB (keeping alpha), e.g. to force a single ink colour. */
export function tint(data: Uint8ClampedArray, hex: string): Uint8ClampedArray {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return data;
  const [r, g, b] = [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = data[i + 3]!;
  }
  return out;
}

/** Full pipeline on raw pixels: remove background, then auto-crop. Null when nothing was found. */
export function processPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  opts: RemoveBackgroundOptions & { pad?: number; recolor?: string | null } = {},
): { data: Uint8ClampedArray; width: number; height: number } | null {
  let cleaned = removeBackground(data, opts);
  if (opts.recolor) cleaned = tint(cleaned, opts.recolor);
  const box = cropBounds(cleaned, width, height, 24, opts.pad ?? 4);
  if (!box) return null;
  return { data: cropData(cleaned, width, box), width: box.w, height: box.h };
}

// ---- browser wrapper -------------------------------------------------------------------------

const MAX_SIDE = 1600;

export class ImageDecodeError extends Error {
  constructor(message = 'This image could not be read. Try a PNG or JPG.') {
    super(message);
    this.name = 'ImageDecodeError';
  }
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new ImageDecodeError();
  }
}

/** Decode a file, downscale, and return its RGBA pixels (cap on the longest side). */
export async function readImagePixels(file: Blob): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const img = await decode(file);
  try {
    const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * k));
    const h = Math.max(1, Math.round(img.height * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new ImageDecodeError('Canvas is not available in this browser.');
    ctx.drawImage(img.source, 0, 0, w, h);
    return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
  } finally {
    img.close();
  }
}

/** RGBA pixels -> PNG data URL. */
export function pixelsToDataUrl(data: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageDecodeError('Canvas is not available in this browser.');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas.toDataURL('image/png');
}
