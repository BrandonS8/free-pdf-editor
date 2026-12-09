/** Selection and drag-and-drop maths shared by the organizer and the sidebar thumbnails. */

export interface SelectionState {
  selected: string[];
  anchor: string | null;
}

export const emptySelection: SelectionState = { selected: [], anchor: null };

/**
 * Click semantics: plain = only this page; ctrl/cmd (or `toggle`, touch select mode) = toggle it;
 * shift = range from the anchor. `order` is the current page id order.
 */
export function applyClick(
  state: SelectionState,
  order: string[],
  id: string,
  mods: { shift?: boolean; ctrl?: boolean },
): SelectionState {
  if (mods.shift && state.anchor && order.includes(state.anchor)) {
    const a = order.indexOf(state.anchor);
    const b = order.indexOf(id);
    if (b < 0) return state;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const range = order.slice(lo, hi + 1);
    // Ctrl+Shift extends the existing selection; plain Shift replaces it.
    const selected = mods.ctrl ? order.filter((x) => state.selected.includes(x) || range.includes(x)) : range;
    return { selected, anchor: state.anchor };
  }
  if (mods.ctrl) {
    const has = state.selected.includes(id);
    const selected = has ? state.selected.filter((x) => x !== id) : order.filter((x) => x === id || state.selected.includes(x));
    return { selected, anchor: id };
  }
  return { selected: [id], anchor: id };
}

/** Drop selected ids that no longer exist. */
export function pruneSelection(state: SelectionState, order: string[]): SelectionState {
  const alive = new Set(order);
  const selected = state.selected.filter((x) => alive.has(x));
  const anchor = state.anchor && alive.has(state.anchor) ? state.anchor : null;
  return selected.length === state.selected.length && anchor === state.anchor ? state : { selected, anchor };
}

export interface ItemRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Gap index (0..n) where a dragged item would be dropped for a pointer at (x, y), given the item
 * rects in order. The pointer is compared with the midpoint of the item it is over (axis 'x' for
 * grids read left-to-right, 'y' for vertical lists); outside every item the nearest item decides.
 */
export function dropIndexFromPoint(rects: ItemRect[], x: number, y: number, axis: 'x' | 'y'): number {
  if (rects.length === 0) return 0;
  let best = 0;
  let bestDist = Infinity;
  rects.forEach((r, i) => {
    const dx = x < r.left ? r.left - x : x > r.left + r.width ? x - (r.left + r.width) : 0;
    const dy = y < r.top ? r.top - y : y > r.top + r.height ? y - (r.top + r.height) : 0;
    // Rows dominate in a grid: compare vertical distance first.
    const d = dy * 1000 + dx;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  const r = rects[best]!;
  const after = axis === 'x' ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
  return best + (after ? 1 : 0);
}
