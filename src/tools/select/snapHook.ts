import type { EditorObject, PageRef } from '../../model/types';

/** Context passed to a move-snap hook while the select tool drags objects. */
export interface MoveSnapContext {
  origin: readonly EditorObject[];
  /** Proposed translation (points). */
  dx: number;
  dy: number;
  page: PageRef;
  /** Screen px per point. */
  scale: number;
}

export interface MoveSnapResult {
  dx: number;
  dy: number;
  /** Extra fields to set on the moved objects, by id (e.g. `snapTargetId`). */
  patches?: Record<string, Partial<EditorObject>>;
}

export interface MoveSnapHook {
  /** Adjust a drag (never called while Alt is held). Return null for no snapping. */
  snap: (ctx: MoveSnapContext) => MoveSnapResult | null;
  /** The drag ended or was cancelled: drop any highlight. */
  end: () => void;
}

let hook: MoveSnapHook | null = null;

/** Let another feature (form targets) snap dragged objects. */
export const setMoveSnapHook = (h: MoveSnapHook | null): void => {
  hook = h;
};
export const getMoveSnapHook = (): MoveSnapHook | null => hook;
