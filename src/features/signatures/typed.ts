import { toSvgPath } from '../../core/shapes';
import { parseSvgPath, vectorBounds } from '../../core/shapes/svgPath';
import type { PathCmd } from '../../core/shapes';

/**
 * Typed signatures: text is laid out with fontkit and converted to glyph outlines (SVG path data),
 * so the stored signature does not depend on any font at render or export time.
 */

export interface ScriptFont {
  id: 'dancing-script' | 'great-vibes' | 'caveat';
  family: string;
  /** Font file URL (resolved by the bundler); empty in tests, which pass bytes directly. */
  url: string;
}

interface FkGlyph {
  path: { toSVG(): string };
}
interface FkPosition {
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}
interface FkFont {
  unitsPerEm: number;
  layout(text: string): { glyphs: FkGlyph[]; positions: FkPosition[] };
}
interface FkModule {
  create(data: Uint8Array): FkFont;
  default?: { create(data: Uint8Array): FkFont };
}

export interface TypedPath {
  /** SVG path data, y-down, origin (0,0) at the top-left of the ink bounds plus margin. */
  svgPath: string;
  width: number;
  height: number;
}

/** Fixed cap so natural sizes are comparable between fonts: height of a 1em line. */
const NATURAL_EM = 48;

/** Convert `text` to a vector path using the font file in `fontBytes`. Null for blank text. */
export async function typedToPath(fontBytes: Uint8Array, text: string, margin = 1): Promise<TypedPath | null> {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  const mod = (await import('@cantoo/fontkit')) as unknown as FkModule;
  const create = mod.create ?? mod.default?.create;
  if (!create) throw new Error('fontkit is unavailable');
  const font = create(fontBytes);
  const run = font.layout(trimmed);
  const k = NATURAL_EM / font.unitsPerEm;
  const cmds: PathCmd[] = [];
  let pen = 0;
  run.glyphs.forEach((g, i) => {
    const pos = run.positions[i]!;
    const gx = pen + pos.xOffset;
    const gy = pos.yOffset;
    for (const c of parseSvgPath(g.path.toSVG())) {
      // font units are y-up: flip to the model's y-down
      const fx = (x: number): number => (gx + x) * k;
      const fy = (y: number): number => -(gy + y) * k;
      if (c[0] === 'Z') cmds.push(['Z']);
      else if (c[0] === 'C') cmds.push(['C', fx(c[1]), fy(c[2]), fx(c[3]), fy(c[4]), fx(c[5]), fy(c[6])]);
      else cmds.push([c[0], fx(c[1]), fy(c[2])]);
    }
    pen += pos.xAdvance;
  });
  const b = vectorBounds(cmds);
  if (!b) return null;
  const dx = margin - b.minX;
  const dy = margin - b.minY;
  const moved = cmds.map((c): PathCmd => {
    if (c[0] === 'Z') return ['Z'];
    if (c[0] === 'C') return ['C', c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy, c[5] + dx, c[6] + dy];
    return [c[0], c[1] + dx, c[2] + dy];
  });
  return {
    svgPath: toSvgPath(moved, 2),
    width: b.maxX - b.minX + margin * 2,
    height: b.maxY - b.minY + margin * 2,
  };
}
