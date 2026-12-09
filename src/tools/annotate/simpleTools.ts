import { useEditorStore } from '../../model/store';
import { placeNote, placeStamp } from '../../features/annotations/actions';
import { imageObject } from '../../features/annotations/images';
import type { NormalizedImage } from '../../features/annotations/images';
import { linkObject } from '../../features/annotations/links';
import { useAnnotateUi } from '../../features/annotations/uiStore';
import { useImageArm } from '../../features/annotations/imageArm';
import type { Tool } from '../types';
import { createPlaceTool, createRectDragTool } from './rectDrag';

export const NOTE_TOOL_ID = 'note';
export const STAMP_TOOL_ID = 'stamp';
export const IMAGE_TOOL_ID = 'image';
export const LINK_TOOL_ID = 'link';

const toSelect = (): void => useEditorStore.getState().setTool('select');

export function createNoteTool(): Tool {
  return createPlaceTool({
    id: NOTE_TOOL_ID,
    cursor: 'copy',
    onHover: (e) => useAnnotateUi.getState().setGhostScale(e.scale),
    place: (e) => {
      placeNote(e.page, e.point);
      toSelect();
    },
    onEscape: toSelect,
  });
}

export function createStampTool(): Tool {
  return createPlaceTool({
    id: STAMP_TOOL_ID,
    cursor: 'copy',
    onActivate: () => void useAnnotateUi.getState().loadStamps(),
    onHover: (e) => useAnnotateUi.getState().setGhostScale(e.scale),
    place: (e) => {
      placeStamp(e.page, e.point);
    },
    onEscape: toSelect,
  });
}

/**
 * Image tool: the options bar (or the picker opened on activation) arms an image; a click/tap on a
 * page places it. Pasting or dropping an image anywhere inserts it directly (see AnnotateHost).
 */
export function createImageTool(): Tool {
  const place = (img: NormalizedImage, e: Parameters<NonNullable<Tool['onTap']>>[0]): void => {
    const obj = imageObject(img, e.page.id, e.page, e.point);
    const s = useEditorStore.getState();
    s.addObject(obj, 'Insert image');
    s.select([obj.id]);
    useImageArm.getState().arm(null);
    s.setTool('select');
  };
  return createPlaceTool({
    id: IMAGE_TOOL_ID,
    cursor: 'copy',
    onActivate: () => useImageArm.getState().pick(),
    onDeactivate: () => useImageArm.getState().arm(null),
    onHover: (e) => useAnnotateUi.getState().setGhostScale(e.scale),
    place: (e) => {
      const armed = useImageArm.getState().armed;
      if (armed) place(armed, e);
      else useImageArm.getState().pick();
    },
    onEscape: toSelect,
  });
}

export function createLinkTool(): Tool {
  return createRectDragTool({
    id: LINK_TOOL_ID,
    claimTouch: true,
    minPx: 8,
    onRect: (e, rect) => {
      const o = linkObject(e.pageId, { x: rect.x0, y: rect.y0, w: rect.x1 - rect.x0, h: rect.y1 - rect.y0 });
      const s = useEditorStore.getState();
      s.addObject(o, 'Add link');
      s.select([o.id]);
      useAnnotateUi.getState().openLinkEditor(o.id);
      s.setTool('select');
    },
    onEscape: toSelect,
  });
}
