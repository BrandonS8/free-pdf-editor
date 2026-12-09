import { nanoid } from 'nanoid';
import { pageObjects } from '../../model/order';
import { useEditorStore } from '../../model/store';
import type { EditorObject, Point } from '../../model/types';
import { hitTestObject, hitTestTop } from '../select/math';
import type { Tool } from '../types';
import { eraseInkAt, sweepPoints } from './erase';
import { actionFor, createPan, notePointer, setDrawTouchCapture } from './input';
import { drawSettings } from './settings';

export const ERASER_TOOL_ID = 'eraser';

const store = () => useEditorStore.getState();

/** Types the eraser can remove. */
const erasable = (o: EditorObject): boolean => (o.type === 'ink' || o.type === 'shape') && !o.locked;

interface Gesture {
  pageId: string;
  /** Eraser radius in page points. */
  radius: number;
  mode: 'object' | 'stroke';
  last: Point;
  changed: boolean;
}

/**
 * Apply the eraser at `pt` to the (previewed) document. In "object" mode every touched ink or
 * shape is removed; in "stroke" mode ink is cut where the eraser passes (splitting strokes into
 * new objects) while shapes are still removed whole. `topOnly` (object mode) limits a plain
 * tap to the topmost object. Returns true if the document changed.
 */
export function eraseAt(pageId: string, pt: Point, radius: number, mode: 'object' | 'stroke', topOnly: boolean): boolean {
  const doc = store().doc;
  const ordered = pageObjects(doc, pageId).filter(erasable);
  const remove = new Set<string>();
  const replace: Record<string, EditorObject[]> = {};

  if (mode === 'object') {
    if (topOnly) {
      const top = hitTestTop(ordered, pt, radius);
      if (top) remove.add(top.id);
    } else {
      for (const o of ordered) if (hitTestObject(o, pt, radius)) remove.add(o.id);
    }
  } else {
    for (const o of ordered) {
      if (o.type === 'ink') {
        const res = eraseInkAt(o, pt, radius, () => nanoid());
        if (res) replace[o.id] = res.objects;
      } else if (hitTestObject(o, pt, radius)) remove.add(o.id);
    }
  }
  if (remove.size === 0 && Object.keys(replace).length === 0) return false;

  store().preview((d) => {
    const objects = { ...d.objects };
    for (const id of remove) delete objects[id];
    for (const [id, list] of Object.entries(replace)) {
      delete objects[id];
      for (const n of list) objects[n.id] = n;
    }
    return { ...d, objects };
  });
  return true;
}

export function createEraserTool(): Tool {
  let g: Gesture | { kind: 'pan' } | null = null;
  const pan = createPan();

  const cancel = (): void => {
    if (g && !('kind' in g)) store().cancelPreview();
    pan.end();
    g = null;
  };

  return {
    id: ERASER_TOOL_ID,
    cursor: 'cell',
    onActivate: () => setDrawTouchCapture(true),
    onDeactivate: () => {
      cancel();
      setDrawTouchCapture(false);
    },
    onHover: (e) => notePointer(e.pointerType),
    onPointerDown: (e) => {
      if (actionFor(e) === 'pan') {
        pan.start(e);
        g = { kind: 'pan' };
        return true;
      }
      const s = drawSettings().eraser;
      const radius = s.size / 2 / e.scale;
      const g0: Gesture = { pageId: e.pageId, radius, mode: s.mode, last: e.point, changed: false };
      g0.changed = eraseAt(e.pageId, e.point, radius, s.mode, true);
      g = g0;
      return true;
    },
    onPointerMove: (e, host) => {
      if (!g) return;
      if ('kind' in g) {
        pan.move(e, host);
        return;
      }
      if (e.pageId !== g.pageId) return;
      for (const sample of e.samples) {
        for (const p of sweepPoints(g.last, sample.point, g.radius / 2)) {
          if (eraseAt(g.pageId, p, g.radius, g.mode, false)) g.changed = true;
        }
        g.last = sample.point;
      }
    },
    onPointerUp: () => {
      if (!g) return;
      if ('kind' in g) {
        pan.end();
        g = null;
        return;
      }
      const done = g;
      g = null;
      if (done.changed) store().commit(done.mode === 'stroke' ? 'Erase strokes' : 'Erase', (doc) => doc);
      else store().cancelPreview();
    },
    onPointerCancel: cancel,
    onKeyDown: (e) => {
      if (e.key === 'Escape' && g) {
        e.preventDefault();
        cancel();
      }
    },
  };
}
