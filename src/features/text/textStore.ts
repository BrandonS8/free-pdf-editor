import { create } from 'zustand';
import type { TextObject } from '../../model/types';
import { DEFAULT_STYLE } from '../../core/text/runs';
import type { RunStyle } from '../../core/text/runs';
import type { Rect } from '../forms/types';

export interface TextDefaults {
  style: RunStyle;
  align: TextObject['align'];
  lineHeight: number;
}

export interface TextUiState {
  /** The text object being edited in place, if any. */
  editing: { id: string; pageId: string; created: boolean } | null;
  /** Selection inside the editor, as offsets into the concatenated run text. */
  sel: { start: number; end: number };
  /** Style for the next typed character when the caret is collapsed (set from the format bar). */
  pending: Partial<RunStyle> | null;
  /** Style given to new text boxes (follows the last formatting the user chose). */
  defaults: TextDefaults;
  /** Rubber-band box while dragging out a text box with the text tool. */
  draft: { pageId: string; rect: Rect } | null;
  /** Detected form target under the pointer (text tool). */
  hover: { pageId: string; targetId: string } | null;

  setEditing: (e: TextUiState['editing']) => void;
  setSel: (start: number, end: number) => void;
  setPending: (p: Partial<RunStyle> | null) => void;
  patchDefaults: (patch: Partial<RunStyle>) => void;
  setDefaults: (d: Partial<TextDefaults>) => void;
  setDraft: (d: TextUiState['draft']) => void;
  setHover: (h: TextUiState['hover']) => void;
}

export const initialDefaults = (): TextDefaults => ({ style: { ...DEFAULT_STYLE }, align: 'left', lineHeight: 1.2 });

export const useTextStore = create<TextUiState>()((set, get) => ({
  editing: null,
  sel: { start: 0, end: 0 },
  pending: null,
  defaults: initialDefaults(),
  draft: null,
  hover: null,
  setEditing: (editing) => set({ editing, sel: { start: 0, end: 0 }, pending: null }),
  setSel: (start, end) => {
    const s = get().sel;
    if (s.start !== start || s.end !== end) set({ sel: { start, end }, pending: s.start === start && s.end === end ? get().pending : null });
  },
  setPending: (pending) => set({ pending }),
  patchDefaults: (patch) => set({ defaults: { ...get().defaults, style: { ...get().defaults.style, ...patch } } }),
  setDefaults: (d) => set({ defaults: { ...get().defaults, ...d } }),
  setDraft: (draft) => set({ draft }),
  setHover: (hover) => {
    const h = get().hover;
    if (h?.pageId === hover?.pageId && h?.targetId === hover?.targetId) return;
    set({ hover });
  },
}));
