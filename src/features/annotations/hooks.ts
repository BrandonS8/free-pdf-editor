import type { Quad } from '../../model/types';

/**
 * Optional integration points other features may register. All are no-ops until registered.
 */

export interface SelectedTextPage {
  pageId: string;
  quads: Quad[];
  text: string;
}

export type RedactSelectionHandler = (pages: SelectedTextPage[]) => void;

let redactHandler: RedactSelectionHandler | null = null;

/**
 * Register the handler behind the "Redact" button of the text-selection mini-menu (`onRedactSelection`).
 * The button only shows while a handler is registered. Returns an unregister function.
 */
export function registerRedactSelection(fn: RedactSelectionHandler): () => void {
  redactHandler = fn;
  return () => {
    if (redactHandler === fn) redactHandler = null;
  };
}

export const getRedactSelectionHandler = (): RedactSelectionHandler | null => redactHandler;
