// Generates the PWA PNG icons into public/icons/ from a tiny software rasteriser (no dependencies,
// only node:zlib). Run with: node scripts/make-icons.ts   (Node 26 strips TypeScript types natively)
// The vector design lives in public/icons/favicon.svg; keep the two visually in sync.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

type RGB = [number, number, number];
const BLUE: RGB = [37, 99, 235];
const WHITE: RGB = [255, 255, 255];
const FOLD: RGB = [191, 219, 254];
const LINE: RGB = [148, 163, 184];
const PEN: RGB = [245, 158, 11];
const TIP: RGB = [30, 41, 59];

/** Inside a rounded rectangle given in unit coordinates. */
function inRoundRect(x: number, y: number, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x;
  const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** Colour of the logo at (x, y) in [0,1]^2 (artwork occupies the same layout as favicon.svg), or null for transparent. */
function artwork(x: number, y: number): RGB | null {
  // Page with a cut top-right corner (fold).
  const pageL = 132 / 512;
  const pageR = 380 / 512;
  const pageT = 96 / 512;
  const pageB = 432 / 512;
  const cut = 84 / 512;
  const inPage = inRoundRect(x, y, pageL, pageT, pageR, pageB, 16 / 512) && !(x > pageR - cut - 0 && y < pageT + cut && x - (pageR - cut) > y - pageT);
  // The fold triangle.
  const fx = x - (pageR - cut - 0);
  const fy = y - pageT;
  const inFold = fx >= 0 && fy >= 0 && fx <= cut && fy <= cut && fy >= fx;
  // Pen: a rect rotated 45 degrees around (360,360)/512.
  const a = Math.PI / 4;
  const dx = x - 360 / 512;
  const dy = y - 360 / 512;
  const rx = dx * Math.cos(a) + dy * Math.sin(a);
  const ry = -dx * Math.sin(a) + dy * Math.cos(a);
  const penX0 = (344 - 360) / 512;
  const penX1 = (376 - 360) / 512;
  const bodyTop = (268 - 360) / 512;
  const bodyBot = (418 - 360) / 512;
  const tipBot = (452 - 360) / 512;
  if (rx >= penX0 && rx <= penX1 && ry >= bodyTop && ry <= bodyBot) return PEN;
  if (ry > bodyBot && ry <= tipBot) {
    const t = (ry - bodyBot) / (tipBot - bodyBot);
    const half = (penX1 - penX0) / 2;
    if (Math.abs(rx - (penX0 + penX1) / 2) <= half * (1 - t)) return TIP;
  }
  if (inFold) return FOLD;
  const bars: [number, number, number][] = [
    [224, 172, 292],
    [262, 172, 332],
    [300, 172, 272],
  ];
  for (const [by, bx0, bx1] of bars) {
    if (inRoundRect(x, y, bx0 / 512, by / 512, bx1 / 512, (by + 14) / 512, 7 / 512)) return LINE;
  }
  if (inPage) return WHITE;
  return null;
}

interface Opts {
  size: number;
  /** Background: 'rounded' (transparent corners), 'full' (full-bleed square). */
  bg: 'rounded' | 'full';
  /** Scale of the artwork inside the canvas (maskable icons need a safe zone). */
  scale: number;
}

function render({ size, bg, scale }: Opts): Uint8Array {
  const buf = new Uint8Array(size * size * 4);
  const SS = 3; // supersampling per axis
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          let c: RGB | null = null;
          if (bg === 'full' || inRoundRect(x, y, 0, 0, 1, 1, 112 / 512)) c = BLUE;
          const ax = (x - 0.5) / scale + 0.5;
          const ay = (y - 0.5) / scale + 0.5;
          const art = ax >= 0 && ax <= 1 && ay >= 0 && ay <= 1 ? artwork(ax, ay) : null;
          if (art) c = art;
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 255;
          }
        }
      }
      const n = SS * SS;
      const o = (py * size + px) * 4;
      const cov = a / 255; // number of covered samples
      buf[o] = cov ? Math.round(r / cov) : 0;
      buf[o + 1] = cov ? Math.round(g / cov) : 0;
      buf[o + 2] = cov ? Math.round(b / cov) : 0;
      buf[o + 3] = Math.round((cov / n) * 255);
    }
  }
  return buf;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(rgba: Uint8Array, size: number): Buffer {
  const raw = new Uint8Array((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    raw.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), y * (size * 4 + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, size);
  v.setUint32(4, size);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ];
  return Buffer.concat(parts);
}

const outDir = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });
const jobs: [string, Opts][] = [
  ['icon-192.png', { size: 192, bg: 'rounded', scale: 1 }],
  ['icon-512.png', { size: 512, bg: 'rounded', scale: 1 }],
  ['icon-maskable-512.png', { size: 512, bg: 'full', scale: 0.7 }],
  ['apple-touch-icon.png', { size: 180, bg: 'full', scale: 0.86 }],
];
for (const [name, opts] of jobs) {
  writeFileSync(join(outDir, name), encodePng(render(opts), opts.size));
  console.log('wrote', name);
}
