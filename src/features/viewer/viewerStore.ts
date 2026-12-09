import { create } from 'zustand';
import type { PageRotation } from '../../model/types';

export type FitMode = 'width' | 'page' | null;
export type SidebarTab = 'thumbnails' | 'outline' | 'comments';

/** Viewer-only UI state (nothing here is part of the document or its history). */
export interface ViewerState {
  fitMode: FitMode;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  searchOpen: boolean;
  /** View-only rotation added to each page's own rotation. */
  viewRotation: PageRotation;
  setFitMode: (m: FitMode) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarTab: (t: SidebarTab) => void;
  setSearchOpen: (open: boolean) => void;
  rotateView: () => void;
}

export const MOBILE_QUERY_WIDTH = 768;

export const useViewerStore = create<ViewerState>()((set) => ({
  fitMode: 'width',
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= MOBILE_QUERY_WIDTH : true,
  sidebarTab: 'thumbnails',
  searchOpen: false,
  viewRotation: 0,
  setFitMode: (fitMode) => set({ fitMode }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  rotateView: () => set((s) => ({ viewRotation: (((s.viewRotation + 90) % 360) as PageRotation) })),
}));
