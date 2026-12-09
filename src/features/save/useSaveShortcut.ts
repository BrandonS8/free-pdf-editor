import { useEffect } from 'react';
import { useSaveUi } from './saveStore';

/**
 * Ctrl/Cmd+S opens the save dialog, Ctrl/Cmd+Shift+S opens it in "save as" mode.
 * Call once in the Editor. Requires <SaveButton /> (which hosts the dialog) to be mounted.
 */
export function useSaveShortcut(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      useSaveUi.getState().openDialog({ saveAs: e.shiftKey });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
