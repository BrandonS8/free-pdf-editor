import { useState } from 'react';
import type { ExportPermissions } from '../../core/export';
import { useEditorStore } from '../../model/store';
import { passwordStrength } from './password';
import { DEFAULT_PERMISSIONS, useSecurityStore } from './securityStore';

type Printing = ExportPermissions['printing'];

const PRINT_OPTIONS: { value: Printing; label: string }[] = [
  { value: 'none', label: 'Not allowed' },
  { value: 'lowResolution', label: 'Low resolution' },
  { value: 'highResolution', label: 'High resolution' },
];

const PERMISSION_ITEMS: { key: Exclude<keyof ExportPermissions, 'printing'>; label: string }[] = [
  { key: 'modifying', label: 'Modify the document' },
  { key: 'copying', label: 'Copy text and images' },
  { key: 'annotating', label: 'Add comments and annotations' },
  { key: 'fillingForms', label: 'Fill in form fields' },
  { key: 'contentAccessibility', label: 'Accessibility (screen readers)' },
  { key: 'documentAssembly', label: 'Insert, rotate or delete pages' },
];

const input =
  'w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900';
const button = 'rounded px-3 py-1.5 text-sm';

/**
 * "Protect PDF": open password, permissions password and restrictions. The choice is kept in
 * `securityStore` and applied by the next save/export (see `getPendingExportOptions`).
 */
export function SecurityDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <SecurityDialogBody onClose={onClose} />;
}

function SecurityDialogBody({ onClose }: { onClose: () => void }) {
  const initial = useSecurityStore.getState();
  const update = useSecurityStore((s) => s.update);
  const sourceEncrypted = useEditorStore((s) => Object.values(s.doc.sources).some((src) => src.password !== undefined));

  const [protect, setProtect] = useState(initial.protect);
  const [userPw, setUserPw] = useState(initial.userPassword);
  const [confirmPw, setConfirmPw] = useState(initial.userPassword);
  const [ownerPw, setOwnerPw] = useState(initial.ownerPassword);
  const [showPw, setShowPw] = useState(false);
  const [permissions, setPermissions] = useState<ExportPermissions>(initial.permissions);
  const [error, setError] = useState<string | null>(null);

  const strength = passwordStrength(userPw);
  const strengthColor = ['', 'text-red-600', 'text-amber-600', 'text-lime-700', 'text-green-700'][strength.score];

  const setPerm = <K extends keyof ExportPermissions>(key: K, value: ExportPermissions[K]) =>
    setPermissions((p) => ({ ...p, [key]: value }));

  const apply = () => {
    if (protect) {
      if (userPw !== confirmPw) return setError('The open passwords do not match.');
      if (!userPw && !ownerPw) return setError('Set an open password, a permissions password, or both.');
    }
    update({
      protect,
      userPassword: protect ? userPw : '',
      ownerPassword: protect ? ownerPw : '',
      permissions,
    });
    onClose();
  };

  const reset = () => {
    setPermissions(DEFAULT_PERMISSIONS);
    setUserPw('');
    setConfirmPw('');
    setOwnerPw('');
    setError(null);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="security-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-neutral-800">
        <h2 id="security-title" className="mb-3 text-lg font-semibold">Protect PDF</h2>

        <label className="mb-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={protect} onChange={(e) => setProtect(e.target.checked)} />
          <span>
            Password-protect the saved file (AES-256)
            {!protect && sourceEncrypted && (
              <span className="mt-1 block text-neutral-600 dark:text-neutral-400">
                This document was opened with a password. Saving with protection off writes an unencrypted copy, so the
                password is removed.
              </span>
            )}
          </span>
        </label>

        {protect && (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="sec-user">Open password</label>
              <input
                id="sec-user"
                className={input}
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={userPw}
                onChange={(e) => setUserPw(e.target.value)}
              />
              <div className="mt-1 flex items-center justify-between text-xs">
                <span className={strengthColor}>{strength.label}</span>
                <button type="button" className="underline" onClick={() => setShowPw((v) => !v)}>
                  {showPw ? 'Hide' : 'Show'} passwords
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="sec-confirm">Confirm open password</label>
              <input
                id="sec-confirm"
                className={input}
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="sec-owner">Permissions password (optional)</label>
              <input
                id="sec-owner"
                className={input}
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={ownerPw}
                onChange={(e) => setOwnerPw(e.target.value)}
              />
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                Needed to change the restrictions below. Empty uses the open password.
              </p>
            </div>

            <fieldset className="space-y-2 rounded border border-neutral-200 p-3 dark:border-neutral-700">
              <legend className="px-1 text-sm font-medium">Restrictions</legend>
              <div>
                <label className="mb-1 block text-sm" htmlFor="sec-print">Printing</label>
                <select
                  id="sec-print"
                  className={input}
                  value={permissions.printing}
                  onChange={(e) => setPerm('printing', e.target.value as Printing)}
                >
                  {PRINT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              {PERMISSION_ITEMS.map((item) => (
                <label key={item.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={permissions[item.key]}
                    onChange={(e) => setPerm(item.key, e.target.checked)}
                  />
                  {item.label}
                </label>
              ))}
            </fieldset>

            <p className="rounded bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              If you forget the password, the file can't be opened. Store it somewhere safe.
            </p>
          </div>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" className={`${button} underline`} onClick={reset}>Reset</button>
          <div className="flex gap-2">
            <button type="button" className={`${button} border border-neutral-300 dark:border-neutral-600`} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className={`${button} bg-blue-600 text-white`} onClick={apply}>
              Apply to next save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
