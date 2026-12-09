import { create } from 'zustand';
import type { ModelTextLine } from '../../core/content';
import type { Box } from './geometry';
import type { EditStyle } from './textEdits';

/** Inline editor session for one line. */
export interface EditingState {
  pageId: string;
  line: ModelTextLine;
  /** Existing TextEditObject being edited, if any. */
  objectId: string | null;
  initial: string;
  style: EditStyle;
  background: string;
}

export interface Hits {
  /** Boxes (model coordinates) per page. */
  byPage: Record<string, Box[]>;
  current: { pageId: string; index: number } | null;
}

export interface ContentState {
  hover: { pageId: string; key: string } | null;
  editing: EditingState | null;
  whiteout: { color: string; auto: boolean };
  redact: { fill: string; overlayText: string; snap: boolean };
  /** Find & replace matches to highlight. */
  hits: Hits;
  /** Search-and-redact preview boxes per page. */
  redactPreview: Record<string, Box[]>;
  replaceOpen: boolean;
  /** Bumped whenever page runs finish loading, so views re-read the cache. */
  runsVersion: number;
  setHover: (h: ContentState['hover']) => void;
  setEditing: (e: EditingState | null) => void;
  setWhiteout: (p: Partial<ContentState['whiteout']>) => void;
  setRedact: (p: Partial<ContentState['redact']>) => void;
  setHits: (h: Hits) => void;
  setRedactPreview: (p: Record<string, Box[]>) => void;
  setReplaceOpen: (open: boolean) => void;
  bumpRuns: () => void;
}

export const noHits: Hits = { byPage: {}, current: null };

export const useContentStore = create<ContentState>()((set) => ({
  hover: null,
  editing: null,
  whiteout: { color: '#ffffff', auto: true },
  redact: { fill: '#000000', overlayText: '', snap: true },
  hits: noHits,
  redactPreview: {},
  replaceOpen: false,
  runsVersion: 0,
  setHover: (hover) =>
    set((s) => (s.hover?.pageId === hover?.pageId && s.hover?.key === hover?.key ? s : { hover })),
  setEditing: (editing) => set({ editing }),
  setWhiteout: (p) => set((s) => ({ whiteout: { ...s.whiteout, ...p } })),
  setRedact: (p) => set((s) => ({ redact: { ...s.redact, ...p } })),
  setHits: (hits) => set({ hits }),
  setRedactPreview: (redactPreview) => set({ redactPreview }),
  setReplaceOpen: (replaceOpen) => set({ replaceOpen }),
  bumpRuns: () => set((s) => ({ runsVersion: s.runsVersion + 1 })),
}));

export const openReplace = (): void => useContentStore.getState().setReplaceOpen(true);
