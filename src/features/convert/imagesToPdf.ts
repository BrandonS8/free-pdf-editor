import { PDFDocument } from '@cantoo/pdf-lib';

export type PageSizeOption = 'fit' | 'letter' | 'a4';

/** Points per pixel for "fit": images are treated as 150 dpi scans. */
export const FIT_DPI = 150;

export const PAGE_SIZES: Record<Exclude<PageSizeOption, 'fit'>, { width: number; height: number }> = {
  letter: { width: 612, height: 792 },
  a4: { width: 595.28, height: 841.89 },
};

export interface PageLayout {
  pageWidth: number;
  pageHeight: number;
  x: number;
  y: number;
  drawWidth: number;
  drawHeight: number;
}

/**
 * Page geometry for one image, in points. "fit" makes the page the image's size (at FIT_DPI)
 * plus margins. Letter / A4 pick orientation from the image (landscape images get a landscape
 * page) and scale the image to fit inside the margins, centred.
 */
export function pageLayout(
  image: { width: number; height: number },
  size: PageSizeOption,
  marginPt: number,
): PageLayout {
  const m = Math.max(0, marginPt);
  const landscape = image.width > image.height;
  if (size === 'fit') {
    const drawWidth = (image.width * 72) / FIT_DPI;
    const drawHeight = (image.height * 72) / FIT_DPI;
    return {
      pageWidth: drawWidth + 2 * m,
      pageHeight: drawHeight + 2 * m,
      x: m,
      y: m,
      drawWidth,
      drawHeight,
    };
  }
  const base = PAGE_SIZES[size];
  const pageWidth = landscape ? Math.max(base.width, base.height) : Math.min(base.width, base.height);
  const pageHeight = landscape ? Math.min(base.width, base.height) : Math.max(base.width, base.height);
  const availW = Math.max(1, pageWidth - 2 * m);
  const availH = Math.max(1, pageHeight - 2 * m);
  const scale = Math.min(availW / image.width, availH / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  return {
    pageWidth,
    pageHeight,
    x: (pageWidth - drawWidth) / 2,
    y: (pageHeight - drawHeight) / 2,
    drawWidth,
    drawHeight,
  };
}

/** An image ready to embed: JPEG or PNG bytes plus pixel size. */
export interface PreparedImage {
  bytes: Uint8Array;
  kind: 'jpg' | 'png';
  width: number;
  height: number;
}

export interface ImagesToPdfOptions {
  size: PageSizeOption;
  marginPt: number;
}

/** Build a PDF with one page per image. Pure pdf-lib work, no DOM. */
export async function buildImagesPdf(images: PreparedImage[], opts: ImagesToPdfOptions): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('No images to convert');
  const pdf = await PDFDocument.create();
  pdf.setProducer('Free PDF Editor');
  pdf.setCreationDate(new Date());
  for (const img of images) {
    const embedded = img.kind === 'jpg' ? await pdf.embedJpg(img.bytes) : await pdf.embedPng(img.bytes);
    const L = pageLayout(img, opts.size, opts.marginPt);
    const page = pdf.addPage([L.pageWidth, L.pageHeight]);
    page.drawImage(embedded, { x: L.x, y: L.y, width: L.drawWidth, height: L.drawHeight });
  }
  return pdf.save();
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality);
  });
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  return false;
}

/** Encode a canvas as PreparedImage: PNG when it has transparency, otherwise JPEG 0.92. */
export async function prepareCanvas(canvas: HTMLCanvasElement, forcePng = false): Promise<PreparedImage> {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  const { width, height } = canvas;
  const png = forcePng || hasTransparency(ctx, width, height);
  const blob = png ? await canvasToBlob(canvas, 'image/png') : await canvasToBlob(canvas, 'image/jpeg', 0.92);
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    kind: png ? 'png' : 'jpg',
    width,
    height,
  };
}

/**
 * Decode any browser-decodable image file (HEIC where the browser supports it) into embeddable
 * bytes. JPEG and PNG pass through untouched, except JPEG files with an EXIF rotation, which are
 * re-encoded upright. Other formats go through a canvas.
 */
export async function prepareImageFile(file: Blob): Promise<PreparedImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`This browser can't read the image${'name' in file ? ` "${(file as File).name}"` : ''}`);
  }
  const type = file.type;
  if (type === 'image/png') {
    return { bytes: new Uint8Array(await file.arrayBuffer()), kind: 'png', width: bitmap.width, height: bitmap.height };
  }
  if (type === 'image/jpeg' || type === 'image/jpg') {
    const raw = await createImageBitmap(file, { imageOrientation: 'none' });
    if (raw.width === bitmap.width && raw.height === bitmap.height) {
      return { bytes: new Uint8Array(await file.arrayBuffer()), kind: 'jpg', width: raw.width, height: raw.height };
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return prepareCanvas(canvas);
}
