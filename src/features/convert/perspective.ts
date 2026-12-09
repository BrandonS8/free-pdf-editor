/** Pixel buffer compatible with ImageData (RGBA, row-major). */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Point {
  x: number;
  y: number;
}

/** Four corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

/** Row-major 3x3 matrix [h0..h8] with h8 = 1 for a homography. */
export type Matrix3 = [number, number, number, number, number, number, number, number, number];

/**
 * Solve for the homography H that maps src[i] to dst[i] (four point pairs). Uses the standard
 * 8x8 linear system with h8 fixed to 1, solved by Gaussian elimination with partial pivoting.
 */
export function homography(src: Quad, dst: Quad): Matrix3 {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]!;
    const { x: u, y: v } = dst[i]!;
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    b.push(v);
  }
  const h = solveLinear(A, b);
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r]![col]!) > Math.abs(M[pivot]![col]!)) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot]!, M[col]!];
    const p = M[col]![col]!;
    if (Math.abs(p) < 1e-12) throw new Error('Degenerate corner positions');
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / p;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r]![c] = M[r]![c]! - f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

export function applyHomography(H: Matrix3, p: Point): Point {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  };
}

export function invertHomography(H: Matrix3): Matrix3 {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const Hh = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-300) throw new Error('Singular homography');
  return [A / det, D / det, G / det, B / det, E / det, Hh / det, C / det, F / det, I / det];
}

export function quadSides(q: Quad): { top: number; bottom: number; left: number; right: number } {
  const d = (p: Point, r: Point) => Math.hypot(r.x - p.x, r.y - p.y);
  return {
    top: d(q[0], q[1]),
    right: d(q[1], q[2]),
    bottom: d(q[3], q[2]),
    left: d(q[0], q[3]),
  };
}

/** Output size for a warped quad: the longer of each pair of opposite sides, capped. */
export function outputSize(q: Quad, maxSide = 3000): { width: number; height: number } {
  const s = quadSides(q);
  let width = Math.max(1, Math.round(Math.max(s.top, s.bottom)));
  let height = Math.max(1, Math.round(Math.max(s.left, s.right)));
  const scale = Math.min(1, maxSide / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));
  return { width, height };
}

/** Quad inset from the image edges by `inset` (fraction of each dimension). */
export function defaultQuad(width: number, height: number, inset = 0.08): Quad {
  const x0 = width * inset;
  const y0 = height * inset;
  const x1 = width * (1 - inset);
  const y1 = height * (1 - inset);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/**
 * Rectify the quadrilateral `quad` (pixel coords in `src`) into an upright rectangle. Each output
 * pixel is mapped back into the source and bilinearly sampled; outside pixels are clamped.
 */
export function warpPerspective(src: RgbaImage, quad: Quad, size = outputSize(quad)): RgbaImage {
  const { width: W, height: H } = size;
  const out = new Uint8ClampedArray(W * H * 4);
  const rect: Quad = [
    { x: 0, y: 0 },
    { x: W - 1, y: 0 },
    { x: W - 1, y: H - 1 },
    { x: 0, y: H - 1 },
  ];
  // Maps output pixels to source pixels.
  const M = homography(rect, quad);
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = applyHomography(M, { x, y });
      const sx = Math.min(Math.max(p.x, 0), sw - 1);
      const sy = Math.min(Math.max(p.y, 0), sh - 1);
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, sw - 1);
      const y1 = Math.min(y0 + 1, sh - 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = sd[i00 + c]! * (1 - fx) + sd[i10 + c]! * fx;
        const bot = sd[i01 + c]! * (1 - fx) + sd[i11 + c]! * fx;
        out[o + c] = top * (1 - fy) + bot * fy + 0.5;
      }
      out[o + 3] = 255;
    }
  }
  return { width: W, height: H, data: out };
}
