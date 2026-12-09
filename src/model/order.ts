import type { DocState, EditorObject } from './types';

/** Effective stacking value: explicit `z`, else creation time (so legacy docs keep their order). */
export const objectZ = (o: Pick<EditorObject, 'z' | 'createdAt'>): number => o.z ?? o.createdAt;

/** Back-to-front comparator (stable for ties because Array.sort is stable). */
export const compareZ = (a: EditorObject, b: EditorObject): number => objectZ(a) - objectZ(b);

/** Objects of one page, back to front. */
export function pageObjects(doc: DocState, pageId: string): EditorObject[] {
  return Object.values(doc.objects)
    .filter((o) => o.pageId === pageId)
    .sort(compareZ);
}

export type ReorderMode = 'front' | 'back' | 'forward' | 'backward';

/**
 * Re-stack `ids` within their page(s). Returns a new objects map (or the same one when
 * nothing moved). All objects on an affected page receive explicit, dense `z` values.
 */
export function reorderObjects(
  objects: DocState['objects'],
  ids: readonly string[],
  mode: ReorderMode,
): DocState['objects'] {
  const selected = new Set(ids.filter((id) => id in objects));
  if (selected.size === 0) return objects;
  const pages = new Set<string>();
  for (const id of selected) pages.add(objects[id]!.pageId);

  let next = objects;
  for (const pageId of pages) {
    const stack = Object.values(objects)
      .filter((o) => o.pageId === pageId)
      .sort(compareZ)
      .map((o) => o.id);
    const picked = stack.filter((id) => selected.has(id));
    const rest = stack.filter((id) => !selected.has(id));
    let result: string[];
    if (mode === 'front') result = [...rest, ...picked];
    else if (mode === 'back') result = [...picked, ...rest];
    else {
      result = stack.slice();
      if (mode === 'forward') {
        for (let i = result.length - 2; i >= 0; i--) {
          if (selected.has(result[i]!) && !selected.has(result[i + 1]!)) {
            [result[i], result[i + 1]] = [result[i + 1]!, result[i]!];
          }
        }
      } else {
        for (let i = 1; i < result.length; i++) {
          if (selected.has(result[i]!) && !selected.has(result[i - 1]!)) {
            [result[i], result[i - 1]] = [result[i - 1]!, result[i]!];
          }
        }
      }
    }
    if (result.every((id, i) => id === stack[i])) continue;
    if (next === objects) next = { ...objects };
    result.forEach((id, i) => {
      next[id] = { ...objects[id]!, z: i } as EditorObject;
    });
  }
  return next;
}
