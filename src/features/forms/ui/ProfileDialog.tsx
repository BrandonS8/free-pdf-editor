import { useEffect, useState } from 'react';
import { emptyProfile } from '../autofill';
import type { AutofillProfile } from '../autofill';
import { useProfileStore } from './profileStore';

const FIELDS: Array<[keyof AutofillProfile, string, string?]> = [
  ['fullName', 'Full name'],
  ['firstName', 'First name'],
  ['lastName', 'Last name'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['address1', 'Address'],
  ['address2', 'Address line 2'],
  ['city', 'City'],
  ['state', 'State / province'],
  ['zip', 'ZIP / postal code'],
  ['country', 'Country'],
  ['company', 'Company'],
  ['title', 'Job title'],
  ['dob', 'Date of birth', 'date'],
];

/** Editor for the autofill profile (stored only in this browser, IndexedDB). */
export function ProfileDialog() {
  const open = useProfileStore((s) => s.dialogOpen);
  const stored = useProfileStore((s) => s.profile);
  useEffect(() => {
    if (open) void useProfileStore.getState().load();
  }, [open]);
  return open ? <ProfileForm initial={stored} /> : null;
}

function ProfileForm({ initial }: { initial: AutofillProfile }) {
  const [draft, setDraft] = useState<AutofillProfile>({ ...emptyProfile(), ...initial });
  const close = (): void => useProfileStore.getState().openDialog(false);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={close}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Autofill profile"
        data-text-ui
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-xl bg-white p-4 shadow-xl sm:rounded-xl dark:bg-slate-800"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void useProfileStore.getState().save(draft).then(close);
        }}
      >
        <h2 className="mb-1 text-base font-semibold">Autofill profile</h2>
        <p className="mb-3 text-xs text-slate-500">Saved only in this browser. Used to suggest values for detected form fields.</p>
        <div className="grid gap-2">
          {FIELDS.map(([key, label, type]) => (
            <label key={key} className="grid gap-0.5 text-sm">
              <span className="text-slate-600 dark:text-slate-300">{label}</span>
              <input
                type={type ?? 'text'}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900"
              />
            </label>
          ))}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={close} className="rounded px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700">
            Cancel
          </button>
          <button type="submit" className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
