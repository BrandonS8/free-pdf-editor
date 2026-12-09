import type { RgbaImage } from './perspective';

export type ScanFilter = 'original' | 'gray' | 'bw' | 'enhance';

export const SCAN_FILTERS: { value: ScanFilter; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'gray', label: 'Grayscale' },
  { value: 'bw', label: 'Black & white' },
  { value: 'enhance', label: 'Enhance contrast' },
];

/** Luma (Rec. 601) for every pixel, one byte each. */
export function toGrayscale(img: RgbaImage): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[i] = Math.round(0.299 * d[o]! + 0.587 * d[o + 1]! + 0.114 * d[o + 2]!);
  }
  return out;
}

/**
 * Adaptive (local mean) threshold: a pixel becomes white when it is brighter than the mean of its
 * `blockSize` x `blockSize` neighbourhood minus `C`. Works on uneven lighting where a global
 * threshold would blank out one side of the page. Uses an integral image, so cost is O(pixels).
 */
export function adaptiveThreshold(gray: Uint8Array, width: number, height: number, blockSize = 31, C = 10): Uint8Array {
  const r = Math.max(1, Math.floor(blockSize / 2));
  const stride = width + 1;
  // Integral image: sum of gray over [0..x) x [0..y).
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += gray[y * width + x]!;
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)]! + rowSum;
    }
  }
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width, x + r + 1);
      const sum =
        integral[y1 * stride + x1]! - integral[y0 * stride + x1]! - integral[y1 * stride + x0]! + integral[y0 * stride + x0]!;
      const count = (x1 - x0) * (y1 - y0);
      const mean = sum / count;
      out[y * width + x] = gray[y * width + x]! > mean - C ? 255 : 0;
    }
  }
  return out;
}

/** Stretch the 1st..99th percentile of luma to the full 0..255 range (same scale for all channels). */
export function enhanceContrast(img: RgbaImage, lowPct = 0.01, highPct = 0.99): RgbaImage {
  const gray = toGrayscale(img);
  const hist = new Uint32Array(256);
  for (const v of gray) hist[v]!++;
  const total = gray.length;
  let lo = 0;
  let hi = 255;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= total * lowPct) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= total * highPct) {
      hi = v;
      break;
    }
  }
  if (hi <= lo) return { ...img, data: new Uint8ClampedArray(img.data) };
  const scale = 255 / (hi - lo);
  const out = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out[i + c] = (img.data[i + c]! - lo) * scale;
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

/** Apply a scan filter. Output is always opaque RGBA. */
export function applyScanFilter(img: RgbaImage, filter: ScanFilter): RgbaImage {
  switch (filter) {
    case 'original':
      return { ...img, data: new Uint8ClampedArray(img.data) };
    case 'enhance':
      return enhanceContrast(img);
    case 'gray':
    case 'bw': {
      const gray = toGrayscale(img);
      const values = filter === 'bw' ? adaptiveThreshold(gray, img.width, img.height) : gray;
      const out = new Uint8ClampedArray(img.width * img.height * 4);
      for (let i = 0; i < values.length; i++) {
        const o = i * 4;
        out[o] = out[o + 1] = out[o + 2] = values[i]!;
        out[o + 3] = 255;
      }
      return { width: img.width, height: img.height, data: out };
    }
  }
}
