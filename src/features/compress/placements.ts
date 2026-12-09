import type { M } from '../../core/content/pdfutil';

/** Displayed size of the unit square under `m`, in points. */
export function displayedSize(m: M): { w: number; h: number } {
  return { w: Math.hypot(m[0], m[1]), h: Math.hypot(m[2], m[3]) };
}

/** Pixels per inch an image of `px` pixels has when shown `points` points wide. */
export function effectiveDpi(px: number, points: number): number {
  return points > 0 ? (px * 72) / points : Infinity;
}

export interface Use {
  w: number;
  h: number;
}

/** The largest displayed size over all uses of one image. */
export function maxUse(uses: readonly Use[]): Use {
  let w = 0;
  let h = 0;
  for (const u of uses) {
    if (u.w > w) w = u.w;
    if (u.h > h) h = u.h;
  }
  return { w, h };
}

/**
 * Pixel size to downsample to so the most demanding use stays at or below `targetDpi`.
 * Never upscales, and returns the original size when the saving would be under ~10% per side.
 */
export function targetPixelSize(
  width: number,
  height: number,
  use: Use,
  targetDpi: number,
): { width: number; height: number; changed: boolean } {
  if (use.w <= 0 || use.h <= 0) return { width, height, changed: false };
  const tw = Math.min(width, Math.max(1, Math.ceil((use.w / 72) * targetDpi)));
  const th = Math.min(height, Math.max(1, Math.ceil((use.h / 72) * targetDpi)));
  if (tw >= width * 0.9 && th >= height * 0.9) return { width, height, changed: false };
  return { width: tw, height: th, changed: true };
}
