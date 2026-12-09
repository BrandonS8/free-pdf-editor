import { nanoid } from 'nanoid';
import type { EditorObject } from '../model/types';
import { translateObject } from './select/math';

/** Internal object clipboard (not the OS clipboard). Objects are immutable so sharing is safe. */
let buffer: EditorObject[] = [];
let pastes = 0;

export const PASTE_OFFSET = 10;

export function copyToClipboard(objs: readonly EditorObject[]): void {
  buffer = objs.slice();
  pastes = 0;
}

export const clipboardObjects = (): readonly EditorObject[] => buffer;
export const clipboardIsEmpty = (): boolean => buffer.length === 0;
export const clearClipboard = (): void => {
  buffer = [];
  pastes = 0;
};

/** Number of pastes since the last copy; each one is offset a little further. */
export const nextPasteIndex = (): number => ++pastes;

export interface CloneOptions {
  /** Page to place the copies on (default: each object's own page). */
  pageId?: string;
  offset: number;
  newId?: () => string;
  now?: number;
}

/**
 * Copies of `objs` with fresh ids, shifted by `offset`, stacked above existing objects
 * (explicit `z` dropped so they take their creation time) and unlocked.
 */
export function cloneObjects(objs: readonly EditorObject[], opts: CloneOptions): EditorObject[] {
  const { pageId, offset, newId = () => nanoid(), now = Date.now() } = opts;
  return objs.map((o, i) => {
    const copy = shift(o, offset);
    const { z: _z, locked: _locked, ...rest } = copy;
    void _z;
    void _locked;
    return { ...rest, id: newId(), pageId: pageId ?? o.pageId, createdAt: now + i } as EditorObject;
  });
}

const shift = (o: EditorObject, d: number): EditorObject => (d === 0 ? o : translateObject(o, d, d));
