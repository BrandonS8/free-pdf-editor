import { create } from 'zustand';
import type { Guide, Rect } from '../../tools/select/math';

/** Transient overlay-only state (never part of the document or its history). */
export interface OverlayState {
  guides: { pageId: string; guides: Guide[] } | null;
  marquee: { pageId: string; rect: Rect } | null;
  setGuides: (g: OverlayState['guides']) => void;
  setMarquee: (m: OverlayState['marquee']) => void;
}

export const useOverlayStore = create<OverlayState>()((set) => ({
  guides: null,
  marquee: null,
  setGuides: (guides) => set({ guides }),
  setMarquee: (marquee) => set({ marquee }),
}));
