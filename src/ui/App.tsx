import { useCallback, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { strings } from './strings';

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

export function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleFile = useCallback((file: File | undefined) => {
    if (!file) return;
    setMessage(isPdf(file) ? strings.landing.opened(file.name) : strings.landing.notPdf);
  }, []);

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files[0]);
  };

  return (
    <div
      className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="flex items-center border-b border-slate-200 bg-white px-4 pt-[env(safe-area-inset-top)] dark:border-slate-700 dark:bg-slate-800">
        <h1 className="py-3 text-lg font-semibold tracking-tight">{strings.appName}</h1>
      </header>

      <main className="flex flex-1 items-center justify-center p-4 sm:p-8">
        <section
          className={`flex w-full max-w-xl flex-col items-center gap-5 rounded-2xl border-2 border-dashed p-8 text-center sm:p-12 ${
            dragging
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-950'
              : 'border-slate-300 dark:border-slate-600'
          }`}
        >
          <h2 className="text-2xl font-semibold sm:text-3xl">{strings.landing.headline}</h2>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            data-testid="file-input"
            onChange={onChange}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="min-h-14 w-full rounded-xl bg-blue-600 px-8 text-xl font-semibold text-white shadow hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 sm:w-auto"
          >
            {strings.landing.openPdf}
          </button>
          <p className="text-sm text-slate-600 dark:text-slate-400">{strings.landing.dropHint}</p>
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            {strings.landing.privacy}
          </p>
          {message && (
            <p role="status" className="text-sm text-slate-700 dark:text-slate-300">
              {message}
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
