import type { EncodedJpeg, ImageCodec, ImageSource } from './types';

type Surface = OffscreenCanvas | HTMLCanvasElement;

function makeCanvas(w: number, h: number): Surface {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toJpeg(c: Surface, quality: number): Promise<Blob | null> {
  if ('convertToBlob' in c) return c.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((resolve) => (c as HTMLCanvasElement).toBlob(resolve, 'image/jpeg', quality));
}

/** Browser `ImageCodec`: decode with the browser, scale on a canvas, encode as JPEG. */
export function createCanvasImageCodec(): ImageCodec {
  return {
    async encode(src: ImageSource, outW: number, outH: number, quality: number): Promise<EncodedJpeg | null> {
      let bitmap: ImageBitmap | null = null;
      let inW: number;
      let inH: number;
      let drawSource: CanvasImageSource;
      if (src.kind === 'jpeg') {
        bitmap = await createImageBitmap(new Blob([new Uint8Array(src.bytes)], { type: 'image/jpeg' }), {
          imageOrientation: 'none',
        });
        inW = bitmap.width;
        inH = bitmap.height;
        drawSource = bitmap;
      } else {
        inW = src.width;
        inH = src.height;
        const rgba = new Uint8ClampedArray(inW * inH * 4);
        const d = src.data;
        for (let i = 0, j = 0, p = 0; i < inW * inH; i++, j += 4) {
          if (src.channels === 3) {
            rgba[j] = d[p++]!;
            rgba[j + 1] = d[p++]!;
            rgba[j + 2] = d[p++]!;
          } else {
            const g = d[p++]!;
            rgba[j] = rgba[j + 1] = rgba[j + 2] = g;
          }
          rgba[j + 3] = 255;
        }
        const full = makeCanvas(inW, inH);
        const fctx = full.getContext('2d') as CanvasRenderingContext2D | null;
        if (!fctx) return null;
        fctx.putImageData(new ImageData(rgba, inW, inH), 0, 0);
        drawSource = full as CanvasImageSource;
      }
      try {
        const out = makeCanvas(outW, outH);
        const ctx = out.getContext('2d') as CanvasRenderingContext2D | null;
        if (!ctx) return null;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, outW, outH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(drawSource, 0, 0, inW, inH, 0, 0, outW, outH);
        const blob = await toJpeg(out, quality);
        if (!blob) return null;
        return { bytes: new Uint8Array(await blob.arrayBuffer()), width: outW, height: outH, channels: 3 };
      } finally {
        bitmap?.close();
      }
    },
  };
}
