import { create } from 'zustand';
import { IMAGE_ACCEPT, ImageDecodeError, normalizeImage } from './images';
import type { NormalizedImage } from './images';
import { useAnnotateUi } from './uiStore';

/** The image waiting to be placed by the Image tool. */
interface ImageArm {
  armed: NormalizedImage | null;
  arm: (img: NormalizedImage | null) => void;
  /** Decode a chosen file and arm it. */
  choose: (file: Blob) => Promise<void>;
  /** Open the file picker. */
  pick: () => void;
}

export const useImageArm = create<ImageArm>()((set, get) => ({
  armed: null,
  arm: (armed) => set({ armed }),
  choose: async (file) => {
    try {
      set({ armed: await normalizeImage(file) });
    } catch (err) {
      useAnnotateUi.getState().setNotice(err instanceof ImageDecodeError ? `${err.message} Try PNG or JPEG.` : 'The image could not be opened.');
    }
  },
  pick: () => {
    if (typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMAGE_ACCEPT;
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void get().choose(f);
    };
    input.click();
  },
}));
