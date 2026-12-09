/**
 * Renderer-agnostic path commands. Used by both the SVG overlay and the PDF export so that
 * what is drawn on screen matches the saved file exactly.
 *
 * Coordinates are "object-local": the origin is the centre of the object's box, x right, y DOWN
 * (the model's orientation). The PDF exporter flips y when emitting operators.
 */
export type PathCmd =
  | ['M', number, number]
  | ['L', number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z'];

const fmt = (v: number, precision: number): string => {
  const f = 10 ** precision;
  const s = (Math.round(v * f) / f).toString();
  return s === '-0' ? '0' : s;
};

/** SVG `d` attribute for a list of commands. */
export function toSvgPath(cmds: readonly PathCmd[], precision = 3): string {
  const parts: string[] = [];
  for (const c of cmds) {
    if (c[0] === 'Z') parts.push('Z');
    else parts.push(`${c[0]}${c.slice(1).map((n) => fmt(n as number, precision)).join(' ')}`);
  }
  return parts.join('');
}

export function translatePath(cmds: readonly PathCmd[], dx: number, dy: number): PathCmd[] {
  return cmds.map((c): PathCmd => {
    switch (c[0]) {
      case 'M':
      case 'L':
        return [c[0], c[1] + dx, c[2] + dy];
      case 'C':
        return ['C', c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy, c[5] + dx, c[6] + dy];
      default:
        return ['Z'];
    }
  });
}

/** Mirror vertically (y -> -y), e.g. into PDF's y-up space. */
export function flipPathY(cmds: readonly PathCmd[]): PathCmd[] {
  return cmds.map((c): PathCmd => {
    switch (c[0]) {
      case 'M':
      case 'L':
        return [c[0], c[1], 0 - c[2]];
      case 'C':
        return ['C', c[1], 0 - c[2], c[3], 0 - c[4], c[5], 0 - c[6]];
      default:
        return ['Z'];
    }
  });
}

/** Every coordinate pair in the path (control points included). */
export function pathPoints(cmds: readonly PathCmd[]): [number, number][] {
  const out: [number, number][] = [];
  for (const c of cmds) {
    if (c[0] === 'M' || c[0] === 'L') out.push([c[1], c[2]]);
    else if (c[0] === 'C') out.push([c[1], c[2]], [c[3], c[4]], [c[5], c[6]]);
  }
  return out;
}

/** Bounds of the path's points (control points included, so slightly conservative). */
export function pathBounds(cmds: readonly PathCmd[]): { x0: number; y0: number; x1: number; y1: number } | null {
  const pts = pathPoints(cmds);
  if (pts.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}
