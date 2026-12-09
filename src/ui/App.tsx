import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { openFiles, useOpenStatus } from '../model/openDocument';
import { useEditorStore } from '../model/store';
import { Image as ImageIcon, ScanLine } from 'lucide-react';
import { Editor } from './Editor';
import { PasswordDialog } from './PasswordDialog';
import { StatusBanner } from './StatusBanner';
import { RestoreBanner } from '../storage';
import { CombineFilesButton } from '../features/pages';
import { ImagesToPdfDialog } from '../features/convert/ImagesToPdfDialog';
import { ScanDialog } from '../features/convert/ScanDialog';
import { PwaPrompts } from '../pwa/PwaPrompts';
import { strings } from './strings';
import { useGlobalFileInput } from './useGlobalFileInput';

export function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const { dragging } = useGlobalFileInput();
  const firstPageId = useEditorStore((s) => s.doc.pages[0]?.id ?? null);
  const hasDoc = useEditorStore((s) => s.doc.pages.length > 0);
  const busy = useOpenStatus((s) => s.busy);

  const openPicker = () => inputRef.current?.click();
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    // With a document open, extra PDFs from the picker replace it unless it is "Add files".
    if (files.length) void openFiles(files);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="application/pdf,.pdf"
        className="hidden"
        data-testid="file-input"
        onChange={onChange}
      />
      {hasDoc ? (
        <div className="flex h-dvh flex-col">
          <StatusBanner />
          <RestoreBanner />
          <div className="min-h-0 flex-1">
            <Editor key={firstPageId} onOpen={openPicker} />
          </div>
        </div>
      ) : (
        <Landing onOpen={openPicker} busy={busy} dragging={dragging} />
      )}
      <PasswordDialog />
      <PwaPrompts />
      {dragging && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-blue-600/20 text-2xl font-semibold text-blue-900 backdrop-blur-sm dark:text-blue-100"
          role="status"
        >
          {strings.landing.dropOverlay}
        </div>
      )}
    </>
  );
}

function Landing({ onOpen, busy, dragging }: { onOpen: () => void; busy: boolean; dragging: boolean }) {
  const [dialog, setDialog] = useState<'images' | 'scan' | null>(null);
  const secondary =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:hover:bg-slate-700';
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <header className="safe-top flex items-center border-b border-slate-200 bg-white px-4 dark:border-slate-700 dark:bg-slate-800">
        <h1 className="py-3 text-lg font-semibold tracking-tight">{strings.appName}</h1>
      </header>
      <StatusBanner />
      <RestoreBanner />
      <main className="safe-bottom flex flex-1 items-center justify-center p-4 sm:p-8">
        <section
          className={`flex w-full max-w-xl flex-col items-center gap-5 rounded-2xl border-2 border-dashed p-8 text-center sm:p-12 ${
            dragging
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-950'
              : 'border-slate-300 dark:border-slate-600'
          }`}
        >
          <h2 className="text-2xl font-semibold sm:text-3xl">{strings.landing.headline}</h2>
          <button
            type="button"
            onClick={onOpen}
            disabled={busy}
            className="min-h-14 w-full rounded-xl bg-blue-600 px-8 text-xl font-semibold text-white shadow hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-60 sm:w-auto"
          >
            {strings.landing.openPdf}
          </button>
          <div className="flex w-full flex-col items-stretch justify-center gap-2 sm:w-auto sm:flex-row" data-testid="landing-more">
            <CombineFilesButton className={secondary} label="Combine files" />
            <button type="button" className={secondary} onClick={() => setDialog('images')}>
              <ImageIcon size={20} aria-hidden="true" />
              Images {'→'} PDF
            </button>
            <button type="button" className={secondary} onClick={() => setDialog('scan')}>
              <ScanLine size={20} aria-hidden="true" />
              Scan document
            </button>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">{strings.landing.dropHint}</p>
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            {strings.landing.privacy}
          </p>
        </section>
      </main>
      <ImagesToPdfDialog open={dialog === 'images'} onClose={() => setDialog(null)} />
      <ScanDialog open={dialog === 'scan'} onClose={() => setDialog(null)} />
    </div>
  );
}
