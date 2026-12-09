import { create } from 'zustand';
import { addSignature, deleteSignature, listSignatures, setDefaultSignature } from './storage';
import type { NewSignature } from './storage';
import type { SavedSignature, SignatureKind } from './types';
import type { DateStyle } from '../forms/autofill';

export type Armed = { type: 'signature'; sig: SavedSignature } | { type: 'date' };

export type Overlay =
  | { kind: 'create'; sigKind: SignatureKind; /** place it right after creating */ arm: boolean }
  | { kind: 'auto' }
  | { kind: 'every' }
  | null;

interface SignatureUi {
  signatures: SavedSignature[];
  loaded: boolean;
  armed: Armed | null;
  overlay: Overlay;
  dateStyle: DateStyle;
  /** Screen px per point of the page last hovered (for the ghost). */
  ghostScale: number;

  load: () => Promise<void>;
  add: (input: NewSignature) => Promise<SavedSignature[]>;
  remove: (id: string) => Promise<void>;
  makeDefault: (id: string) => Promise<void>;
  arm: (a: Armed | null) => void;
  open: (o: Overlay) => void;
  setDateStyle: (s: DateStyle) => void;
  setGhostScale: (s: number) => void;
}

export const useSignatureUi = create<SignatureUi>()((set, get) => ({
  signatures: [],
  loaded: false,
  armed: null,
  overlay: null,
  dateStyle: 'numeric',
  ghostScale: 1,

  load: async () => {
    if (get().loaded) return;
    set({ signatures: await listSignatures(), loaded: true });
  },
  add: async (input) => {
    const list = await addSignature(input);
    set({ signatures: list, loaded: true });
    return list;
  },
  remove: async (id) => {
    const list = await deleteSignature(id);
    const armed = get().armed;
    set({ signatures: list, armed: armed?.type === 'signature' && armed.sig.id === id ? null : armed });
  },
  makeDefault: async (id) => set({ signatures: await setDefaultSignature(id) }),
  arm: (armed) => set({ armed }),
  open: (overlay) => set({ overlay }),
  setDateStyle: (dateStyle) => set({ dateStyle }),
  setGhostScale: (ghostScale) => set({ ghostScale }),
}));
