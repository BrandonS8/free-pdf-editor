import { create } from 'zustand';

export type SaveTab = 'pdf' | 'images';

interface SaveUi {
  open: boolean;
  tab: SaveTab;
  /** Ctrl+Shift+S: always show the file picker. */
  saveAs: boolean;
  openDialog: (opts?: { tab?: SaveTab; saveAs?: boolean }) => void;
  closeDialog: () => void;
}

export const useSaveUi = create<SaveUi>()((set) => ({
  open: false,
  tab: 'pdf',
  saveAs: false,
  openDialog: (opts = {}) => set({ open: true, tab: opts.tab ?? 'pdf', saveAs: opts.saveAs ?? false }),
  closeDialog: () => set({ open: false }),
}));
