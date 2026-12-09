import { useState } from 'react';
import { cancelPassword, submitPassword, useOpenStatus } from '../model/openDocument';
import type { PasswordRequest } from '../model/openDocument';
import { strings } from './strings';

export function PasswordDialog() {
  const req = useOpenStatus((s) => s.passwordRequest);
  if (!req) return null;
  // Keyed by request so the field starts empty after every failed attempt.
  return <PasswordForm key={`${req.name}:${req.wrong}`} req={req} />;
}

function PasswordForm({ req }: { req: PasswordRequest }) {
  const [pw, setPw] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="pw-title"
        className="w-full max-w-sm space-y-3 rounded-xl bg-white p-5 shadow-xl dark:bg-slate-800"
        onSubmit={(e) => {
          e.preventDefault();
          void submitPassword(pw);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancelPassword();
        }}
      >
        <h2 id="pw-title" className="text-lg font-semibold">
          {strings.password.title}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">{strings.password.body(req.name)}</p>
        <input
          autoFocus
          type="password"
          aria-label={strings.password.label}
          autoComplete="off"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        />
        {req.wrong && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {strings.password.wrong}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={cancelPassword}
            className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
          >
            {strings.password.cancel}
          </button>
          <button
            type="submit"
            disabled={pw.length === 0}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50"
          >
            {strings.password.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
