import { create } from 'zustand';
import type { Quad } from '../../model/types';
import { listImageStamps, addImageStamp, removeImageStamp } from './stamps';
import type { SavedImageStamp } from './stamps';

/** What the selection mini-menu is acting on. */
export interface SelectionInfo {
  pages: { pageId: string; quads: Quad[]; text: string }[];
  /** Client-space anchor (top-centre of the selection) and its bounds. */
  anchor: { x: number; y: number };
  bottom: number;
  text: string;
}

interface AnnotateUi {
  /** Note / markup whose comment popup is open. */
  popupId: string | null;
  /** Link whose editor is open. */
  linkEditId: string | null;
  /** External URL waiting for "Open external link?" confirmation. */
  pendingExternal: string | null;
  selection: SelectionInfo | null;
  /** Transient message (e.g. an image that could not be decoded). */
  notice: string | null;
  /** Page scale (screen px per point) of the page last hovered, for placement ghosts. */
  ghostScale: number;
  imageStamps: SavedImageStamp[];
  stampsLoaded: boolean;

  openPopup: (id: string | null) => void;
  openLinkEditor: (id: string | null) => void;
  askExternal: (url: string | null) => void;
  setSelection: (s: SelectionInfo | null) => void;
  setNotice: (n: string | null) => void;
  setGhostScale: (s: number) => void;
  loadStamps: () => Promise<void>;
  saveImageStamp: (s: Omit<SavedImageStamp, 'id' | 'createdAt'>) => Promise<void>;
  deleteImageStamp: (id: string) => Promise<void>;
}

export const useAnnotateUi = create<AnnotateUi>()((set, get) => ({
  popupId: null,
  linkEditId: null,
  pendingExternal: null,
  selection: null,
  notice: null,
  ghostScale: 1,
  imageStamps: [],
  stampsLoaded: false,

  openPopup: (popupId) => set({ popupId }),
  openLinkEditor: (linkEditId) => set({ linkEditId }),
  askExternal: (pendingExternal) => set({ pendingExternal }),
  setSelection: (selection) => set({ selection }),
  setNotice: (notice) => set({ notice }),
  setGhostScale: (ghostScale) => {
    if (get().ghostScale !== ghostScale) set({ ghostScale });
  },
  loadStamps: async () => {
    if (get().stampsLoaded) return;
    set({ stampsLoaded: true, imageStamps: await listImageStamps() });
  },
  saveImageStamp: async (s) => set({ imageStamps: await addImageStamp(s) }),
  deleteImageStamp: async (id) => set({ imageStamps: await removeImageStamp(id) }),
}));
