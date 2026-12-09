import type { Tool } from '../types';

export const HAND_TOOL_ID = 'hand';

/**
 * Pan tool. Touch is left to native scrolling (the scroller already has touch-action pan),
 * so only mouse/pen drags are handled here.
 */
export function createHandTool(): Tool {
  let last: { x: number; y: number } | null = null;
  return {
    id: HAND_TOOL_ID,
    cursor: 'grab',
    onDeactivate: () => {
      last = null;
    },
    onPointerDown: (e) => {
      if (e.pointerType === 'touch') return false;
      last = { x: e.clientX, y: e.clientY };
      return true;
    },
    onPointerMove: (e, host) => {
      if (!last) return;
      host.scrollBy(last.x - e.clientX, last.y - e.clientY);
      last = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: () => {
      last = null;
    },
    onPointerCancel: () => {
      last = null;
    },
  };
}
