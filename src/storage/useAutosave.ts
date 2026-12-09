import { useEffect } from 'react';
import { startAutosave } from './session';

/** Call once in the Editor: debounced session autosave plus the unsaved-changes warning. */
export function useAutosave(): void {
  useEffect(() => startAutosave(), []);
}
