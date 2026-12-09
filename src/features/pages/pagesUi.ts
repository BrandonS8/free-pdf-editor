import { create } from 'zustand';
import { applyClick, emptySelection, pruneSelection } from './selection';
import type { SelectionState } from './selection';

export type PagesDialog = 'organizer' | 'merge' | 'split' | 'crop' | 'stamps' | 'insertBlank' | null;

export interface PageMenuState {
  x: number;
  y: number;
  pageId: string;
  /** Where the menu was opened; the organizer hides "Open organizer". */
  from: 'sidebar' | 'organizer';
}

interface PagesUi {
  dialog: PagesDialog;
  /** Stamp dialog starts on this tab. */
  stampTab: 'text' | 'watermark';
  /** Gap index for "insert blank page" opened from a menu. */
  insertAt: number;
  selection: SelectionState;
  menu: PageMenuState | null;
  /** Transient message (errors from async actions, confirmations). */
  notice: { kind: 'ok' | 'error'; text: string } | null;
  setNotice: (n: { kind: 'ok' | 'error'; text: string } | null) => void;
  open: (d: Exclude<PagesDialog, null>, opts?: { stampTab?: 'text' | 'watermark'; insertAt?: number }) => void;
  close: () => void;
  click: (order: string[], id: string, mods: { shift?: boolean; ctrl?: boolean }) => void;
  setSelection: (selected: string[], anchor?: string | null) => void;
  prune: (order: string[]) => void;
  openMenu: (m: PageMenuState) => void;
  closeMenu: () => void;
}

export const usePagesUi = create<PagesUi>()((set, get) => ({
  dialog: null,
  stampTab: 'text',
  insertAt: 0,
  selection: emptySelection,
  menu: null,
  notice: null,
  setNotice: (notice) => set({ notice }),
  open: (dialog, opts = {}) =>
    set({ dialog, menu: null, stampTab: opts.stampTab ?? 'text', insertAt: opts.insertAt ?? get().insertAt }),
  close: () => set({ dialog: null, menu: null }),
  click: (order, id, mods) => set({ selection: applyClick(get().selection, order, id, mods), menu: null }),
  setSelection: (selected, anchor) => set({ selection: { selected, anchor: anchor ?? selected[selected.length - 1] ?? null } }),
  prune: (order) => {
    const next = pruneSelection(get().selection, order);
    if (next !== get().selection) set({ selection: next });
  },
  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),
}));
