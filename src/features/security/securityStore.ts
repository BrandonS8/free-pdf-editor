import { create } from 'zustand';
import type { ExportEncryption, ExportPermissions } from '../../core/export';

/** Output-protection choices. In memory only: passwords are never persisted. */
export interface SecuritySettings {
  /** Password-protect the next saved file (AES-256). Off = saved without a password. */
  protect: boolean;
  /** Needed to open the saved file. Empty = no open password. */
  userPassword: string;
  /** Controls permissions. Empty = the user password is used for it. */
  ownerPassword: string;
  permissions: ExportPermissions;
  /** Remove hidden metadata (/Info except Producer, XMP stream) on save. */
  stripMetadata: boolean;
}

export const DEFAULT_PERMISSIONS: ExportPermissions = {
  printing: 'highResolution',
  modifying: true,
  copying: true,
  annotating: true,
  fillingForms: true,
  contentAccessibility: true,
  documentAssembly: true,
};

const DEFAULTS: SecuritySettings = {
  protect: false,
  userPassword: '',
  ownerPassword: '',
  permissions: DEFAULT_PERMISSIONS,
  stripMetadata: false,
};

interface SecurityStore extends SecuritySettings {
  update: (patch: Partial<SecuritySettings>) => void;
  reset: () => void;
}

export const useSecurityStore = create<SecurityStore>()((set) => ({
  ...DEFAULTS,
  update: (patch) => set(patch),
  reset: () => set(DEFAULTS),
}));

/** Random owner password, used when protection is on but no owner password was typed. */
function randomPassword(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Encryption to pass to `exportPdf` on the next save, or undefined when output should be
 * saved without a password. Call this from SaveDialog when building the export.
 */
export function getPendingEncryption(): ExportEncryption | undefined {
  const s = useSecurityStore.getState();
  if (!s.protect) return undefined;
  const userPassword = s.userPassword || undefined;
  const ownerPassword = s.ownerPassword || s.userPassword || randomPassword();
  return { userPassword, ownerPassword, permissions: s.permissions };
}

/** Whether the next save should strip hidden metadata. */
export function getPendingStripMetadata(): boolean {
  return useSecurityStore.getState().stripMetadata;
}

/** Both export options in one object, ready to spread into `exportPdf`. */
export function getPendingExportOptions(): { encryption?: ExportEncryption; stripMetadata: boolean } {
  return { encryption: getPendingEncryption(), stripMetadata: getPendingStripMetadata() };
}
