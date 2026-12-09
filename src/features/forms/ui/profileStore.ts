import { create } from 'zustand';
import { kvGet, kvKey, kvSet } from '../../../storage/kv';
import { emptyProfile } from '../autofill';
import type { AutofillProfile } from '../autofill';

/** IndexedDB: `fpe:profile:v1`. */
export const PROFILE_KV = kvKey<AutofillProfile>('profile', emptyProfile());

interface ProfileState {
  profile: AutofillProfile;
  loaded: boolean;
  dialogOpen: boolean;
  load: () => Promise<void>;
  save: (p: AutofillProfile) => Promise<boolean>;
  openDialog: (open?: boolean) => void;
}

export const useProfileStore = create<ProfileState>()((set, get) => ({
  profile: emptyProfile(),
  loaded: false,
  dialogOpen: false,
  load: async () => {
    if (get().loaded) return;
    const stored = await kvGet(PROFILE_KV);
    set({ profile: { ...emptyProfile(), ...stored }, loaded: true });
  },
  save: async (profile) => {
    const clean = { ...emptyProfile(), ...profile };
    set({ profile: clean });
    return kvSet(PROFILE_KV, clean);
  },
  openDialog: (open = true) => set({ dialogOpen: open }),
}));

/** True when the profile has anything worth suggesting. */
export const profileHasData = (p: AutofillProfile): boolean =>
  Object.entries(p).some(([k, v]) => k !== 'dob' && typeof v === 'string' && v.trim() !== '') || !!p.dob;
