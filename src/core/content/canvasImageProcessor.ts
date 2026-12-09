import type { ImageProcessor } from './redact';

/**
 * Browser `ImageProcessor`: decodes DCT/JPX/other browser-decodable images through a canvas,
 * blackens the regions and re-encodes as JPEG. Returns null (so the engine falls back to a solid
 * black image) when no canvas / decoder is available or the filter is not browser-decodable.
 */
export function createCanvasImageProcessor(quality = 0.92): ImageProcessor {
  return async (req) => {
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined')
      return null;
    const isJpeg = req.filters.length === 1 && req.filters[0] === 'DCTDecode';
    if (!isJpeg) return null;
    try {
      const bmp = await createImageBitmap(new Blob([req.data as BlobPart], { type: 'image/jpeg' }));
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      const g = canvas.getContext('2d');
      if (!g) return null;
      g.drawImage(bmp, 0, 0);
      g.fillStyle = '#000';
      const sx = bmp.width / req.width;
      const sy = bmp.height / req.height;
      for (const r of req.blackRects) g.fillRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      return {
        data: new Uint8Array(await blob.arrayBuffer()),
        width: bmp.width,
        height: bmp.height,
        colorSpace: 'DeviceRGB',
        filter: 'DCTDecode',
      };
    } catch {
      return null;
    }
  };
}
