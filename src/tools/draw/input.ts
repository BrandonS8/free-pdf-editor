import type { PointerKind, ToolHostApi, ToolPointerEvent } from '../types';
import { drawSettings } from './settings';

/**
 * Pointer policy shared by the drawing tools: stylus detection + palm rejection, and keeping the
 * pages from scrolling natively while a draw tool owns touches.
 */

let penSeen = false;

export const hasSeenPen = (): boolean => penSeen;
export const resetPenSeen = (): void => {
  penSeen = false;
};

/** Call for every pointer event a draw tool receives (down and hover). */
export function notePointer(kind: PointerKind): void {
  if (kind === 'pen') penSeen = true;
}

export type InputAction = 'draw' | 'pan';

/**
 * Pens and mice always draw. Touch draws too, unless palm rejection is on and a stylus has
 * been seen this session, in which case touch pans.
 */
export function inputAction(kind: PointerKind, palmRejection: boolean, penWasSeen: boolean = penSeen): InputAction {
  return kind === 'touch' && palmRejection && penWasSeen ? 'pan' : 'draw';
}

/** Classify `e` using the persisted palm-rejection setting. */
export function actionFor(e: Pick<ToolPointerEvent, 'pointerType'>): InputAction {
  notePointer(e.pointerType);
  return inputAction(e.pointerType, drawSettings().palmRejection);
}

/** Manual touch panning, used when the tool claims a touch pointer it will not draw with. */
export function createPan(): {
  start: (e: ToolPointerEvent) => void;
  move: (e: ToolPointerEvent, host: ToolHostApi) => boolean;
  end: () => void;
} {
  let last: { x: number; y: number } | null = null;
  return {
    start: (e) => {
      last = { x: e.clientX, y: e.clientY };
    },
    move: (e, host) => {
      if (!last) return false;
      host.scrollBy(last.x - e.clientX, last.y - e.clientY);
      last = { x: e.clientX, y: e.clientY };
      return true;
    },
    end: () => {
      last = null;
    },
  };
}

// ---- native touch handling ---------------------------------------------------------------

const STYLE_ID = 'draw-tools-touch-style';
const ATTR = 'data-draw-tool';

/**
 * While a draw tool is active the pages must not start a native pan/zoom on touch (that would
 * cancel the stroke), so touch-action is switched off on them. Touch panning is then done by
 * the tools themselves (see `createPan`).
 */
export function setDrawTouchCapture(on: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (on) {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `html[${ATTR}] [data-page-index]{touch-action:none}`;
      document.head.appendChild(style);
    }
    root.setAttribute(ATTR, '1');
  } else {
    root.removeAttribute(ATTR);
  }
}
