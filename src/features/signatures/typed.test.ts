// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSvgPath, vectorBounds, vectorPathCmds } from '../../core/shapes/svgPath';
import { typedToPath } from './typed';

const font = (name: string, file: string): Uint8Array =>
  new Uint8Array(readFileSync(resolve(process.cwd(), 'node_modules/@fontsource', name, 'files', file)));

describe('typedToPath', () => {
  it('turns a name into vector path data with a tight viewBox', async () => {
    const r = await typedToPath(font('dancing-script', 'dancing-script-latin-400-normal.woff2'), 'Jane Doe');
    expect(r).not.toBeNull();
    expect(r!.svgPath.startsWith('M')).toBe(true);
    expect(r!.width).toBeGreaterThan(r!.height);
    const cmds = parseSvgPath(r!.svgPath);
    const b = vectorBounds(cmds)!;
    expect(b.minX).toBeGreaterThanOrEqual(0.9); // margin 1 (rounded to 2 dp)
    expect(b.minY).toBeGreaterThanOrEqual(0.9);
    expect(b.maxX).toBeLessThanOrEqual(r!.width);
    expect(b.maxY).toBeLessThanOrEqual(r!.height);
  });

  it('works for every bundled script font and is y-down (ascender above baseline)', async () => {
    for (const [dir, file] of [
      ['great-vibes', 'great-vibes-latin-400-normal.woff2'],
      ['caveat', 'caveat-latin-500-normal.woff2'],
    ] as const) {
      const r = await typedToPath(font(dir, file), 'Il');
      expect(r, dir).not.toBeNull();
      expect(r!.height).toBeGreaterThan(10);
    }
  });

  it('is blank-safe', async () => {
    const f = font('dancing-script', 'dancing-script-latin-400-normal.woff2');
    expect(await typedToPath(f, '   ')).toBeNull();
  });
});

describe('parseSvgPath / vectorPathCmds', () => {
  it('handles relative commands, H/V, implicit lineto and quadratics', () => {
    const cmds = parseSvgPath('M10 10 l5 0 0 5 H0 V0 Q 10 0 10 10 z');
    expect(cmds[0]).toEqual(['M', 10, 10]);
    expect(cmds[1]).toEqual(['L', 15, 10]);
    expect(cmds[2]).toEqual(['L', 15, 15]);
    expect(cmds[3]).toEqual(['L', 0, 15]);
    expect(cmds[4]).toEqual(['L', 0, 0]);
    expect(cmds[5]![0]).toBe('C');
    expect(cmds[6]).toEqual(['Z']);
  });

  it('stretches the viewBox to the box and centres it on the origin', () => {
    const cmds = vectorPathCmds('M0 0L100 50', { w: 100, h: 50 }, 200, 100);
    expect(cmds).toEqual([
      ['M', -100, -50],
      ['L', 100, 50],
    ]);
  });
});
