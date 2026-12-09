import { describe, expect, it } from 'vitest';
import { splitByBookmarks, splitByRanges, splitEveryN, splitFileNames } from './split';
import { clampCrop, displayRectToModel, modelRectToDisplay, resizeTarget } from './crop';

describe('split', () => {
  it('splits by ranges', () => {
    const r = splitByRanges('1-3, 4-6', 8);
    expect(r.ok && r.groups.map((g) => g.pages)).toEqual([[0, 1, 2], [3, 4, 5]]);
    expect(splitByRanges('1-9', 8).ok).toBe(false);
    expect(splitByRanges('', 8).ok).toBe(false);
    const open = splitByRanges('7-', 8);
    expect(open.ok && open.groups[0]!.pages).toEqual([6, 7]);
  });
  it('splits every N pages', () => {
    expect(splitEveryN(3, 7).map((g) => g.pages)).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
    expect(splitEveryN(0, 2).map((g) => g.pages)).toEqual([[0], [1]]);
  });
  it('maps top-level bookmarks to page groups', () => {
    const g = splitByBookmarks(
      [
        { title: 'Two', pageIndex: 4 },
        { title: 'One', pageIndex: 1 },
        { title: 'Dup', pageIndex: 4 },
        { title: 'Broken', pageIndex: 99 },
      ],
      8,
    );
    expect(g.map((x) => [x.title, x.pages[0], x.pages[x.pages.length - 1]])).toEqual([
      ['Front matter', 0, 0],
      ['One', 1, 3],
      ['Two', 4, 7],
    ]);
    expect(splitByBookmarks([{ title: 'A', pageIndex: 0 }], 3)).toEqual([{ title: 'A', pages: [0, 1, 2] }]);
    expect(splitByBookmarks([], 3)).toEqual([]);
  });
  it('builds unique safe file names', () => {
    const names = splitFileNames('doc', [
      { title: 'A/B', pages: [0] },
      { title: 'a/b', pages: [1] },
      { title: '', pages: [2] },
    ]);
    expect(names).toEqual(['doc-01-AB', 'doc-02-ab', 'doc-03']);
  });
});

describe('crop helpers', () => {
  it('clamps into the page with a minimum size', () => {
    expect(clampCrop({ x: -5, y: 790, w: 2000, h: 1 }, 600, 800)).toEqual({ x: 0, y: 788, w: 600, h: 12 });
  });
  it('maps display rects to model and back for each rotation', () => {
    const model = { x: 10, y: 20, w: 100, h: 50 };
    for (const rotation of [0, 90, 180, 270] as const) {
      const g = { width: 600, height: 800, rotation };
      const disp = modelRectToDisplay(model, g);
      const back = displayRectToModel(disp, g);
      expect(back.x).toBeCloseTo(model.x);
      expect(back.y).toBeCloseTo(model.y);
      expect(back.w).toBeCloseTo(model.w);
      expect(back.h).toBeCloseTo(model.h);
    }
    // 90deg: display x runs along model y.
    expect(modelRectToDisplay(model, { width: 600, height: 800, rotation: 90 })).toMatchObject({ w: 50, h: 100 });
  });
  it('picks the resize target in the page orientation', () => {
    expect(resizeTarget({ width: 600, height: 800 }, 'letter')).toEqual({ width: 612, height: 792 });
    expect(resizeTarget({ width: 800, height: 600 }, 'letter')).toEqual({ width: 792, height: 612 });
  });
});
