import { makeRedact, makeWhiteout } from '../../features/content/boxObjects';
import { useContentStore } from '../../features/content/contentStore';
import { intersects, rectFromPoints, snapRectToGlyphs } from '../../features/content/geometry';
import type { Box } from '../../features/content/geometry';
import { REDACT_TOOL_ID, WHITEOUT_TOOL_ID } from '../../features/content/ids';
import { loadPageText } from '../../features/content/lines';
import { sampleBackground } from '../../features/content/sample';
import { useViewerStore } from '../../features/viewer/viewerStore';
import { useEditorStore } from '../../model/store';
import type { EditorObject, PageRef, Point } from '../../model/types';
import { actionFor, createPan, notePointer, setDrawTouchCapture } from '../draw/input';
import type { Tool } from '../types';

export { REDACT_TOOL_ID, WHITEOUT_TOOL_ID };

const store = () => useEditorStore.getState();
const MIN_SIZE = 2;
const DRAG_PX = 3;

interface Gesture {
  page: PageRef;
  start: Point;
  startClient: { x: number; y: number };
  moved: boolean;
  id: string;
}

type Make = (page: PageRef, box: Box, id: string) => EditorObject;

let seq = 0;

function createRectTool(id: string, make: Make, after: (page: PageRef, box: Box, id: string) => void): Tool {
  let g: Gesture | 'pan' | null = null;
  const pan = createPan();
  const preview = (gg: Gesture, end: Point): Box => {
    const box = rectFromPoints(gg.start, end);
    const obj = make(gg.page, box, gg.id);
    store().preview((doc) => ({ ...doc, objects: { ...doc.objects, [obj.id]: obj } }));
    return box;
  };
  const cancel = (): void => {
    if (g && g !== 'pan') store().cancelPreview();
    pan.end();
    g = null;
  };
  return {
    id,
    cursor: 'crosshair',
    onActivate: () => setDrawTouchCapture(true),
    onDeactivate: () => {
      cancel();
      setDrawTouchCapture(false);
    },
    onHover: (e) => notePointer(e.pointerType),
    onPointerDown: (e) => {
      if (actionFor(e) === 'pan') {
        pan.start(e);
        g = 'pan';
        return true;
      }
      g = {
        page: e.page,
        start: e.point,
        startClient: { x: e.clientX, y: e.clientY },
        moved: false,
        id: `${id}-${Date.now().toString(36)}-${seq++}`,
      };
      return true;
    },
    onPointerMove: (e, host) => {
      if (!g) return;
      if (g === 'pan') {
        pan.move(e, host);
        return;
      }
      if (e.pageId !== g.page.id) return;
      if (!g.moved) {
        if (Math.hypot(e.clientX - g.startClient.x, e.clientY - g.startClient.y) < DRAG_PX) return;
        g.moved = true;
      }
      preview(g, e.point);
    },
    onPointerUp: (e) => {
      if (!g) return;
      if (g === 'pan') {
        pan.end();
        g = null;
        return;
      }
      const done = g;
      g = null;
      if (!done.moved || e.pageId !== done.page.id) {
        store().cancelPreview();
        return;
      }
      const box = preview(done, e.point);
      if (box.w < MIN_SIZE || box.h < MIN_SIZE) {
        store().cancelPreview();
        return;
      }
      after(done.page, box, done.id);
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

export function createWhiteoutTool(): Tool {
  const make: Make = (page, box, id) => makeWhiteout(page.id, box, useContentStore.getState().whiteout.color, id);
  return createRectTool(WHITEOUT_TOOL_ID, make, (page, box, id) => {
    if (useContentStore.getState().whiteout.auto) {
      const c = sampleBackground(page, box, useViewerStore.getState().viewRotation);
      if (c) {
        const obj = makeWhiteout(page.id, box, c, id);
        store().preview((doc) => ({ ...doc, objects: { ...doc.objects, [id]: obj } }));
      }
    }
    store().commit('Add whiteout', (doc) => doc);
    store().select([id]);
  });
}

export function createRedactTool(): Tool {
  const make: Make = (page, box, id) => {
    const r = useContentStore.getState().redact;
    return makeRedact(page.id, box, r.fill, r.overlayText, id);
  };
  return createRectTool(REDACT_TOOL_ID, make, (page, box, id) => {
    const r = useContentStore.getState().redact;
    const commitOne = (): void => {
      store().commit('Add redaction', (doc) => doc);
      store().select([id]);
    };
    if (!r.snap) {
      commitOne();
      return;
    }
    // Snap to the glyphs the box covers (unless it also covers an image), one box per line.
    void loadPageText(page).then((text) => {
      const snapped = text && !text.images.some((im) => intersects(im, box)) ? snapRectToGlyphs(text.lines, box) : null;
      if (!snapped || snapped.length === 0) {
        commitOne();
        return;
      }
      store().cancelPreview();
      const objs = snapped.map((b, i) => makeRedact(page.id, b, r.fill, r.overlayText, i === 0 ? id : `${id}-${i}`));
      store().addObjects(objs, 'Add redaction');
      store().select(objs.map((o) => o.id));
    });
  });
}
