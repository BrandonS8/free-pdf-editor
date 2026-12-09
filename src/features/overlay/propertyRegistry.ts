import type { ComponentType } from 'react';
import type { EditorObject, ObjectType } from '../../model/types';

/** Props every type-specific editor receives: the selected objects (all of the same type). */
export interface PropertyEditorProps {
  objects: EditorObject[];
}
export type PropertyEditor = ComponentType<PropertyEditorProps>;

const editors = new Map<ObjectType, { id: string; Component: PropertyEditor }[]>();

/**
 * Register a properties section for an object type (e.g. text formatting for 'text').
 * Re-registering the same `id` replaces it. Returns an unregister function.
 */
export function registerPropertyEditor(type: ObjectType, id: string, Component: PropertyEditor): () => void {
  const list = (editors.get(type) ?? []).filter((e) => e.id !== id);
  list.push({ id, Component });
  editors.set(type, list);
  return () => {
    editors.set(
      type,
      (editors.get(type) ?? []).filter((e) => e.id !== id),
    );
  };
}

export const getPropertyEditors = (type: ObjectType): { id: string; Component: PropertyEditor }[] =>
  editors.get(type) ?? [];
