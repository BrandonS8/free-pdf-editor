import type { PageImage } from './pageOps';

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,.png,.jpg,.jpeg,.webp,.gif,.bmp';

export const isImageFile = (f: { name: string; type: string }): boolean =>
  f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name);

export const isPdfFile = (f: { name: string; type: string }): boolean =>
  f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be read.'));
    img.src = url;
  });
}

/**
 * Decode an image file into a PNG/JPEG data URL (the only formats export can embed). Drawing
 * through a canvas also applies EXIF orientation, which a raw JPEG embed would ignore.
 */
export async function readImageFile(file: File): Promise<PageImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('The image has no size.');
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available.');
    const jpeg = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
    if (jpeg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0);
    const mime = jpeg ? 'image/jpeg' : 'image/png';
    const dataUrl = canvas.toDataURL(mime, 0.92);
    canvas.width = 0;
    return { dataUrl, mime, naturalW: w, naturalH: h };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Open the system file picker. Resolves with the chosen files (never resolves if cancelled on older browsers). */
export function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(Array.from(input.files ?? []));
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
