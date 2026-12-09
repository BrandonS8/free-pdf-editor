import type { EditorObject, Point } from '../../model/types';

/**
 * Extension point for object-specific selection handles (e.g. polygon vertices, a callout's
 * leader tip). A provider describes the extra handles for a single selected object and how
 * dragging one of them edits the object; the selection layer draws them and the select tool
 * runs the drag, so neither needs to know about any object type.
 *
 * Handle ids are opaque strings. They must not collide with the built-in resize/rotate handle
 * ids (n, ne, e, ..., rot), so providers conventionally use a `kind:index` form such as `v:3`.
 */

export interface ExtraHandle {
  id: string;
  /** Position in the object's own (unrotated) frame, i.e. the same space as its stored points. */
  point: Point;
  /** `vertex` = filled handle that moves a point; `mid` = hollow handle that inserts one. */
  kind: 'vertex' | 'mid';
}

export interface HandleSet {
  handles: ExtraHandle[];
  /** Hide the standard box resize/rotate handles (they make no sense for e.g. a plain line). */
  replaceBoxHandles?: boolean;
}

export interface HandleDragMods {
  shift: boolean;
  alt: boolean;
}

export interface HandleDrag {
  /** The edited object for the pointer at page point `pt`. Must be pure (called on every move). */
  update: (pt: Point, mods: HandleDragMods) => EditorObject;
  /** Undo label. */
  label?: string;
}

export interface HandleProvider {
  id: string;
  handlesFor: (o: EditorObject) => HandleSet | null;
  /** Start dragging handle `handleId` of `o`; null when the id is not this provider's. */
  begin: (o: EditorObject, handleId: string) => HandleDrag | null;
}

const providers = new Map<string, HandleProvider>();

/** Register (or replace, by id) a provider. Returns an unregister function. */
export function registerHandleProvider(p: HandleProvider): () => void {
  providers.set(p.id, p);
  return () => {
    if (providers.get(p.id) === p) providers.delete(p.id);
  };
}

/** Extra handles for `o` from the first provider that offers any. */
export function getHandleSet(o: EditorObject): HandleSet | null {
  for (const p of providers.values()) {
    const set = p.handlesFor(o);
    if (set && set.handles.length > 0) return set;
  }
  return null;
}

/** Start a drag of provider handle `handleId`, or null if no provider claims it. */
export function beginHandleDrag(o: EditorObject, handleId: string): HandleDrag | null {
  for (const p of providers.values()) {
    const d = p.begin(o, handleId);
    if (d) return d;
  }
  return null;
}
