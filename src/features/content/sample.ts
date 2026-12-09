/** Sampling of the rendered page canvas: page background colour and text ink colour. */
import { pdfToScreen, rotatedSize } from '../../core/geometry';
import type { Point } from '../../model/types';
import type { PageRef } from '../../model/types';
import { displayGeometry } from '../viewer/layout';
import type { Box } from './geometry';

export type RGB = [number, number, number];

export const toHex = ([r, g, b]: RGB): string =>
  `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** Per-channel median (robust against stray text pixels on the ring). */
export function medianColor(samples: readonly RGB[]): RGB | null {
  if (samples.length === 0) return null;
  const med = (i: 0 | 1 | 2): number => {
    const v = samples.map((s) => s[i]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)]!;
  };
  return [med(0), med(1), med(2)];
}

/** Points on a ring `offset` points outside `box`, `perSide` per edge (model coordinates). */
export function ringPoints(box: Box, offset: number, perSide = 8): Point[] {
  const x0 = box.x - offset;
  const y0 = box.y - offset;
  const x1 = box.x + box.w + offset;
  const y1 = box.y + box.h + offset;
  const pts: Point[] = [];
  for (let i = 0; i < perSide; i++) {
    const t = (i + 0.5) / perSide;
    pts.push({ x: x0 + (x1 - x0) * t, y: y0 }, { x: x0 + (x1 - x0) * t, y: y1 });
    pts.push({ x: x0, y: y0 + (y1 - y0) * t }, { x: x1, y: y0 + (y1 - y0) * t });
  }
  return pts;
}

const dist2 = (a: RGB, b: RGB): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** The pixel colour (RGBA bytes) furthest from `bg`: the text ink. Returns null when nothing differs. */
export function dominantInk(data: ArrayLike<number>, bg: RGB, minDist = 40): RGB | null {
  let best: RGB | null = null;
  let bestD = minDist * minDist;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    const c: RGB = [data[i]!, data[i + 1]!, data[i + 2]!];
    const d = dist2(c, bg);
    if (d > bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

export function pageCanvas(pageId: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(pageId) : pageId;
  return document.querySelector<HTMLCanvasElement>(`[data-page-id="${esc}"] [data-canvas-host] canvas`);
}

interface Mapper {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  toPx: (p: Point) => Point;
}

function mapperFor(page: PageRef, viewRotation: number): Mapper | null {
  const canvas = pageCanvas(page.id);
  if (!canvas || canvas.width === 0) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const geo = displayGeometry(page, viewRotation);
  const size = rotatedSize(geo);
  const k = canvas.width / size.width;
  return { canvas, ctx, toPx: (p) => pdfToScreen(p, geo, k) };
}

function pixel(m: Mapper, p: Point): RGB | null {
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= m.canvas.width || y >= m.canvas.height) return null;
  try {
    const d = m.ctx.getImageData(x, y, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!];
  } catch {
    return null;
  }
}

/** Background colour of the rendered page around `box` (hex), or null when the page isn't rendered. */
export function sampleBackground(page: PageRef, box: Box, viewRotation: number): string | null {
  const m = mapperFor(page, viewRotation);
  if (!m) return null;
  const samples: RGB[] = [];
  for (const p of ringPoints(box, 1.5)) {
    const c = pixel(m, m.toPx(p));
    if (c) samples.push(c);
  }
  const med = medianColor(samples);
  return med ? toHex(med) : null;
}

/** Ink colour of the text inside `box` (hex), given its background, or null when unknown. */
export function sampleInk(page: PageRef, box: Box, bgHex: string, viewRotation: number): string | null {
  const m = mapperFor(page, viewRotation);
  if (!m) return null;
  const corners = [
    m.toPx({ x: box.x, y: box.y }),
    m.toPx({ x: box.x + box.w, y: box.y + box.h }),
  ];
  const x0 = Math.max(0, Math.floor(Math.min(corners[0]!.x, corners[1]!.x)));
  const y0 = Math.max(0, Math.floor(Math.min(corners[0]!.y, corners[1]!.y)));
  const x1 = Math.min(m.canvas.width, Math.ceil(Math.max(corners[0]!.x, corners[1]!.x)));
  const y1 = Math.min(m.canvas.height, Math.ceil(Math.max(corners[0]!.y, corners[1]!.y)));
  if (x1 - x0 < 1 || y1 - y0 < 1 || (x1 - x0) * (y1 - y0) > 4_000_000) return null;
  const bg = parseHex(bgHex);
  if (!bg) return null;
  try {
    const ink = dominantInk(m.ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, bg);
    return ink ? toHex(ink) : null;
  } catch {
    return null;
  }
}

export function parseHex(hex: string): RGB | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
