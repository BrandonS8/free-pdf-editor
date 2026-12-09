import { topForBaseline } from '../../../core/text/layout';
import type { MoveSnapHook } from '../../../tools/select/snapHook';
import { isText } from '../../../model/types';
import { useTextStore } from '../../text/textStore';
import { findSnapTarget, snapToTarget } from '../snap';
import { targetsFor } from './formsStore';

/**
 * While the select tool drags a single-line text object, snap it onto a nearby detected
 * form target (baseline on underlines, centred in boxes/checkboxes, first cell of combs) and
 * highlight that target. Alt (handled by the select tool) disables it.
 */
export const formMoveSnap: MoveSnapHook = {
  snap: ({ origin, dx, dy, page, scale }) => {
    const set = useTextStore.getState().setHover;
    const o = origin.length === 1 ? origin[0] : undefined;
    if (!o || !isText(o) || o.rotation) return null;
    const pad = o.padding ?? 0;
    const fs = o.runs[0]?.fontSize ?? 12;
    const lh = o.lineHeight > 0 ? o.lineHeight : 1.2;
    // Only snap labels / single lines; big paragraphs would snap to everything near them.
    if (o.h > fs * lh * 1.6 + pad * 2) {
      set(null);
      return null;
    }
    const targets = targetsFor(page);
    const rect = { x: o.x + dx, y: o.y + dy, w: o.w, h: o.h };
    const hit = targets.length ? findSnapTarget(rect, targets, { zoom: scale }) : null;
    if (!hit) {
      set(null);
      return o.snapTargetId ? { dx, dy, patches: { [o.id]: { snapTargetId: undefined } } } : null;
    }
    const t = hit.target;
    set({ pageId: page.id, targetId: t.id });
    const snap = snapToTarget(t, { zoom: 1, preferredFontSize: fs }, hit.distance);
    let x: number;
    let y: number;
    if (t.shape === 'checkbox' && snap.center) {
      x = snap.center.x - o.w / 2;
      y = topForBaseline(snap.center.y + fs * 0.35, fs, lh, pad);
    } else if (t.shape === 'comb') {
      x = t.rect.x - pad;
      y = topForBaseline(snap.baselineY, fs, lh, pad);
    } else {
      x = snap.x - pad;
      y = topForBaseline(snap.baselineY, fs, lh, pad);
    }
    return { dx: x - o.x, dy: y - o.y, patches: { [o.id]: { snapTargetId: t.id } } };
  },
  end: () => useTextStore.getState().setHover(null),
};
