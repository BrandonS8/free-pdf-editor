import type { PathCmd } from './path';

/**
 * Minimal SVG path-data parser producing the renderer-agnostic `PathCmd` list. Supports
 * M/L/H/V/C/S/Q/T/Z in absolute and relative form (quadratics are promoted to cubics). Elliptical
 * arcs (A) are approximated by a straight line to their end point: font outlines never use them.
 */
export function parseSvgPath(d: string): PathCmd[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const out: PathCmd[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  // last control point for S/T reflection
  let lcx = 0;
  let lcy = 0;
  let lastKind: 'C' | 'Q' | '' = '';

  const num = (): number => Number(tokens[i++]);

  while (i < tokens.length) {
    const t = tokens[i]!;
    if (/^[a-zA-Z]$/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'z' || cmd === 'Z') {
        out.push(['Z']);
        cx = sx;
        cy = sy;
        lastKind = '';
        continue;
      }
    } else if (cmd === '') {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const up = cmd.toUpperCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    switch (up) {
      case 'M': {
        const x = num() + ox;
        const y = num() + oy;
        out.push(['M', x, y]);
        cx = sx = x;
        cy = sy = y;
        cmd = rel ? 'l' : 'L';
        lastKind = '';
        break;
      }
      case 'L': {
        const x = num() + ox;
        const y = num() + oy;
        out.push(['L', x, y]);
        cx = x;
        cy = y;
        lastKind = '';
        break;
      }
      case 'H': {
        const x = num() + ox;
        out.push(['L', x, cy]);
        cx = x;
        lastKind = '';
        break;
      }
      case 'V': {
        const y = num() + oy;
        out.push(['L', cx, y]);
        cy = y;
        lastKind = '';
        break;
      }
      case 'C': {
        const x1 = num() + ox;
        const y1 = num() + oy;
        const x2 = num() + ox;
        const y2 = num() + oy;
        const x = num() + ox;
        const y = num() + oy;
        out.push(['C', x1, y1, x2, y2, x, y]);
        lcx = x2;
        lcy = y2;
        cx = x;
        cy = y;
        lastKind = 'C';
        break;
      }
      case 'S': {
        const x1 = lastKind === 'C' ? 2 * cx - lcx : cx;
        const y1 = lastKind === 'C' ? 2 * cy - lcy : cy;
        const x2 = num() + ox;
        const y2 = num() + oy;
        const x = num() + ox;
        const y = num() + oy;
        out.push(['C', x1, y1, x2, y2, x, y]);
        lcx = x2;
        lcy = y2;
        cx = x;
        cy = y;
        lastKind = 'C';
        break;
      }
      case 'Q':
      case 'T': {
        let qx: number;
        let qy: number;
        if (up === 'Q') {
          qx = num() + ox;
          qy = num() + oy;
        } else {
          qx = lastKind === 'Q' ? 2 * cx - lcx : cx;
          qy = lastKind === 'Q' ? 2 * cy - lcy : cy;
        }
        const x = num() + ox;
        const y = num() + oy;
        out.push([
          'C',
          cx + (2 / 3) * (qx - cx),
          cy + (2 / 3) * (qy - cy),
          x + (2 / 3) * (qx - x),
          y + (2 / 3) * (qy - y),
          x,
          y,
        ]);
        lcx = qx;
        lcy = qy;
        cx = x;
        cy = y;
        lastKind = 'Q';
        break;
      }
      case 'A': {
        i += 5; // rx ry rot large sweep
        const x = num() + ox;
        const y = num() + oy;
        out.push(['L', x, y]);
        cx = x;
        cy = y;
        lastKind = '';
        break;
      }
      default:
        i++; // unknown command: skip a token to guarantee progress
    }
  }
  return out;
}

/** Axis-aligned bounds of path control points (exact enough for fitting a viewBox). */
export function vectorBounds(cmds: readonly PathCmd[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number): void => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const c of cmds) {
    if (c[0] === 'M' || c[0] === 'L') add(c[1], c[2]);
    else if (c[0] === 'C') {
      add(c[1], c[2]);
      add(c[3], c[4]);
      add(c[5], c[6]);
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

export interface VectorViewBox {
  w: number;
  h: number;
}

/**
 * Commands for a vector signature in object-local coordinates (origin at the box centre): the
 * path, defined in a `viewBox.w x viewBox.h` space with its origin at the top-left, is stretched
 * to the `w x h` box. Shared by the SVG overlay and the PDF export so both draw the same outline.
 */
export function vectorPathCmds(svgPath: string, viewBox: VectorViewBox, w: number, h: number): PathCmd[] {
  const kx = viewBox.w > 0 ? w / viewBox.w : 1;
  const ky = viewBox.h > 0 ? h / viewBox.h : 1;
  const tx = (x: number): number => x * kx - w / 2;
  const ty = (y: number): number => y * ky - h / 2;
  return parseSvgPath(svgPath).map((c): PathCmd => {
    switch (c[0]) {
      case 'M':
      case 'L':
        return [c[0], tx(c[1]), ty(c[2])];
      case 'C':
        return ['C', tx(c[1]), ty(c[2]), tx(c[3]), ty(c[4]), tx(c[5]), ty(c[6])];
      default:
        return ['Z'];
    }
  });
}
