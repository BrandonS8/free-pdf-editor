import { nanoid } from 'nanoid';
import type { ImageObject, PageRef, Point } from '../../model/types';

/** Image insertion: decode -> normalise to PNG/JPEG data URL, downscale, place, flip, crop. */

export const MAX_IMAGE_SIDE = 4096;
export const SVG_RASTER_TARGET = 1536;
export const JPEG_QUALITY = 0.92;
/** CSS px -> points (images are placed at their 96-dpi size, then limited to the page). */
export const PX_TO_PT = 0.75;

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/heic', 'image/heif'] as const;
export const IMAGE_ACCEPT = `${ACCEPTED_IMAGE_TYPES.join(',')},.heic,.heif`;

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|heic|heif)$/i;

export function isImageFile(f: { type: string; name: string }): boolean {
  return f.type.startsWith('image/') || (f.type === '' && IMAGE_EXT.test(f.name));
}

export function isPdfFile(f: { type: string; name: string }): boolean {
  return f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
}

// ---- math ----------------------------------------------------------------------------------------------

/** Scale (w, h) down so the longer side is at most `max`. Never upscales. */
export function downscaleSize(w: number, h: number, max = MAX_IMAGE_SIDE): { w: number; h: number; scale: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0, scale: 1 };
  const longest = Math.max(w, h);
  if (longest <= max) return { w: Math.round(w), h: Math.round(h), scale: 1 };
  const scale = max / longest;
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), scale };
}

/** Size to rasterise an SVG with the given intrinsic size: long side near `target`, capped at `max`. */
export function svgRasterSize(w: number, h: number, target = SVG_RASTER_TARGET, max = MAX_IMAGE_SIDE): { w: number; h: number } {
  const sw = w > 0 ? w : 512;
  const sh = h > 0 ? h : 512;
  const k = target / Math.max(sw, sh);
  const d = downscaleSize(sw * k, sh * k, max);
  return { w: d.w, h: d.h };
}

/** Initial box (points) for an image of natural size: 96-dpi size, limited to 60% of the page, centred on `point`. */
export function imageBox(
  naturalW: number,
  naturalH: number,
  page: Pick<PageRef, 'width' | 'height'>,
  point?: Point,
): { x: number; y: number; w: number; h: number } {
  const aspect = naturalW > 0 && naturalH > 0 ? naturalH / naturalW : 1;
  let w = Math.max(1, naturalW * PX_TO_PT);
  let h = w * aspect;
  const maxW = page.width * 0.6;
  const maxH = page.height * 0.6;
  const k = Math.min(1, maxW / w, maxH / h);
  w *= k;
  h *= k;
  const c = point ?? { x: page.width / 2, y: page.height / 2 };
  const x = Math.min(Math.max(0, c.x - w / 2), Math.max(0, page.width - w));
  const y = Math.min(Math.max(0, c.y - h / 2), Math.max(0, page.height - h));
  return { x, y, w, h };
}

export interface CropFraction {
  /** Fractions of the current image (0..1), from its top-left. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_CROP = 0.02;

export function clampCrop(c: CropFraction): CropFraction {
  const x = Math.min(1 - MIN_CROP, Math.max(0, c.x));
  const y = Math.min(1 - MIN_CROP, Math.max(0, c.y));
  return { x, y, w: Math.min(1 - x, Math.max(MIN_CROP, c.w)), h: Math.min(1 - y, Math.max(MIN_CROP, c.h)) };
}

/**
 * New box for an image after cropping to `crop`: the kept region stays exactly where it was on the
 * page (works for rotated images: the offset of the kept region is rotated about the centre).
 */
export function cropBox(o: Pick<ImageObject, 'x' | 'y' | 'w' | 'h' | 'rotation'>, crop: CropFraction): { x: number; y: number; w: number; h: number } {
  const c = clampCrop(crop);
  const ox = (c.x + c.w / 2 - 0.5) * o.w;
  const oy = (c.y + c.h / 2 - 0.5) * o.h;
  const a = (o.rotation * Math.PI) / 180;
  const rx = ox * Math.cos(a) - oy * Math.sin(a);
  const ry = ox * Math.sin(a) + oy * Math.cos(a);
  const cx = o.x + o.w / 2 + rx;
  const cy = o.y + o.h / 2 + ry;
  const w = o.w * c.w;
  const h = o.h * c.h;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Pixel rectangle of a crop on an image of `naturalW` x `naturalH`. */
export function cropPixels(naturalW: number, naturalH: number, crop: CropFraction): { sx: number; sy: number; sw: number; sh: number } {
  const c = clampCrop(crop);
  const sx = Math.min(Math.max(0, naturalW - 1), Math.round(c.x * naturalW));
  const sy = Math.min(Math.max(0, naturalH - 1), Math.round(c.y * naturalH));
  const sw = Math.max(1, Math.min(naturalW - sx, Math.round(c.w * naturalW)));
  const sh = Math.max(1, Math.min(naturalH - sy, Math.round(c.h * naturalH)));
  return { sx, sy, sw, sh };
}

// ---- decoding (browser only) --------------------------------------------------------------------------

export interface NormalizedImage {
  dataUrl: string;
  mime: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

export class ImageDecodeError extends Error {}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ImageDecodeError('This image could not be decoded.'));
    img.src = url;
  });
}

async function decode(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; svg: boolean; release: () => void }> {
  const svg = blob.type === 'image/svg+xml';
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    return { source: img, width: img.naturalWidth || 0, height: img.naturalHeight || 0, svg, release: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    if (!svg && typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(blob);
        return { source: bmp, width: bmp.width, height: bmp.height, svg: false, release: () => bmp.close() };
      } catch {
        /* fall through */
      }
    }
    throw err;
  }
}

const readAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new ImageDecodeError('The file could not be read.'));
    r.readAsDataURL(blob);
  });

/**
 * Decode any browser-supported image (PNG, JPEG, WebP, GIF, SVG, HEIC where the browser can) and
 * return a PNG or JPEG data URL no larger than `MAX_IMAGE_SIDE`. JPEGs that already fit are kept
 * byte-for-byte; everything else is redrawn on a canvas.
 */
export async function normalizeImage(blob: Blob): Promise<NormalizedImage> {
  const dec = await decode(blob);
  try {
    let { width, height } = dec;
    if (dec.svg) {
      const s = svgRasterSize(width, height);
      width = s.w;
      height = s.h;
    }
    if (!(width > 0) || !(height > 0)) throw new ImageDecodeError('This image has no size.');
    const fit = downscaleSize(width, height);
    if (blob.type === 'image/jpeg' && fit.scale === 1) {
      return { dataUrl: await readAsDataUrl(blob), mime: 'image/jpeg', width, height };
    }
    if (blob.type === 'image/png' && fit.scale === 1 && !dec.svg) {
      return { dataUrl: await readAsDataUrl(blob), mime: 'image/png', width, height };
    }
    const canvas = document.createElement('canvas');
    canvas.width = fit.w;
    canvas.height = fit.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ImageDecodeError('Canvas is not available.');
    ctx.drawImage(dec.source, 0, 0, fit.w, fit.h);
    const jpeg = blob.type === 'image/jpeg';
    const dataUrl = canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', JPEG_QUALITY);
    canvas.width = 0;
    return { dataUrl, mime: jpeg ? 'image/jpeg' : 'image/png', width: fit.w, height: fit.h };
  } finally {
    dec.release();
  }
}

/** Redraw an image data URL through a canvas transform (flip / crop). */
async function redraw(
  dataUrl: string,
  mime: string,
  draw: (ctx: CanvasRenderingContext2D, img: HTMLImageElement) => { w: number; h: number },
  size: (img: HTMLImageElement) => { w: number; h: number },
): Promise<NormalizedImage> {
  const img = await loadImage(dataUrl);
  const s = size(img);
  const canvas = document.createElement('canvas');
  canvas.width = s.w;
  canvas.height = s.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageDecodeError('Canvas is not available.');
  draw(ctx, img);
  const out: 'image/png' | 'image/jpeg' = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  const url = canvas.toDataURL(out, JPEG_QUALITY);
  canvas.width = 0;
  return { dataUrl: url, mime: out, width: s.w, height: s.h };
}

export function flipImage(dataUrl: string, mime: string, horizontal: boolean, vertical: boolean): Promise<NormalizedImage> {
  return redraw(
    dataUrl,
    mime,
    (ctx, img) => {
      ctx.translate(horizontal ? img.naturalWidth : 0, vertical ? img.naturalHeight : 0);
      ctx.scale(horizontal ? -1 : 1, vertical ? -1 : 1);
      ctx.drawImage(img, 0, 0);
      return { w: img.naturalWidth, h: img.naturalHeight };
    },
    (img) => ({ w: img.naturalWidth, h: img.naturalHeight }),
  );
}

export function cropImage(dataUrl: string, mime: string, crop: CropFraction): Promise<NormalizedImage> {
  let px = { sx: 0, sy: 0, sw: 1, sh: 1 };
  return redraw(
    dataUrl,
    mime,
    (ctx, img) => {
      ctx.drawImage(img, px.sx, px.sy, px.sw, px.sh, 0, 0, px.sw, px.sh);
      return { w: px.sw, h: px.sh };
    },
    (img) => {
      px = cropPixels(img.naturalWidth, img.naturalHeight, crop);
      return { w: px.sw, h: px.sh };
    },
  );
}

// ---- object ---------------------------------------------------------------------------------------------

export function imageObject(
  img: NormalizedImage,
  pageId: string,
  page: Pick<PageRef, 'width' | 'height'>,
  point?: Point,
  opts: { id?: string; now?: number } = {},
): ImageObject {
  const box = imageBox(img.width, img.height, page, point);
  return {
    id: opts.id ?? nanoid(),
    pageId,
    type: 'image',
    ...box,
    rotation: 0,
    opacity: 1,
    createdAt: opts.now ?? Date.now(),
    dataUrl: img.dataUrl,
    mime: img.mime,
    naturalW: img.width,
    naturalH: img.height,
  };
}
