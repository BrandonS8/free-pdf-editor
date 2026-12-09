import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  Calendar,
  Crop,
  FileImage,
  FileText,
  Files,
  Diff,
  Download,
  Info,
  Keyboard,
  LayoutGrid,
  Lock,
  Maximize,
  Minimize2,
  MoveHorizontal,
  Printer,
  RotateCw,
  ScanLine,
  Scissors,
  Search,
  Stamp,
  Replace,
  Hash,
  ZoomIn,
  ZoomOut,
  UserPen,
  WandSparkles,
  PenTool,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CombineFilesButton } from '../../features/pages';
import { usePagesUi } from '../../features/pages/pagesUi';
import { ImagesToPdfDialog } from '../../features/convert/ImagesToPdfDialog';
import { ScanDialog } from '../../features/convert/ScanDialog';
import { OcrButton } from '../../features/ocr';
import { CompressDialog } from '../../features/compress';
import { CompareView } from '../../features/compare';
import { openReplace } from '../../features/content';
import { FormsControls } from '../../features/forms/ui';
import { MetadataDialog } from '../../features/security/MetadataDialog';
import { SecurityDialog } from '../../features/security/SecurityDialog';
import { useSaveUi } from '../../features/save';
import { useSignatureUi } from '../../features/signatures';
import { useEditorStore } from '../../model/store';
import { listTools, subscribeTools } from '../../tools/registry';
import { MAX_ZOOM, MIN_ZOOM } from '../../features/viewer/zoom';
import { useViewerStore } from '../../features/viewer/viewerStore';
import type { ViewerController } from '../../features/viewer/useViewerController';
import { promptInstall, usePwaStore } from '../../pwa/pwaStore';
import { exportDocumentText, printDocument } from './flatExport';
import { toolsForMode, useIsMobile, useModeStore } from './modes';
import type { ToolGroup } from '../../tools/types';
import { ShortcutsDialog } from './ShortcutsDialog';
import { PageNumberInput } from './PageNumberInput';

interface StripBtnProps {
  label: string;
  icon: LucideIcon;
  title?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}

/** Icon-over-label button used throughout the tool strip (at least 40px tall and wide). */
export function StripBtn({ label, icon: Icon, title, pressed, disabled, onClick, testId }: StripBtnProps) {
  return (
    <button
      type="button"
      aria-label={title ?? label}
      title={title ?? label}
      aria-pressed={pressed}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
      className={`flex min-h-12 min-w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] leading-tight focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-40 ${
        pressed
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
          : 'text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700'
      }`}
    >
      <Icon size={20} aria-hidden="true" />
      <span className="max-w-20 truncate">{label}</span>
    </button>
  );
}

const sep = <span className="mx-1 h-8 w-px shrink-0 self-center bg-slate-200 dark:bg-slate-600" aria-hidden="true" />;

const outlined =
  'flex min-h-12 min-w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] leading-tight text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-200 dark:hover:bg-slate-700';

function ViewExtras({ controller }: { controller: ViewerController }) {
  const mobile = useIsMobile();
  const zoom = useEditorStore((s) => s.ui.zoom);
  const { fitMode, searchOpen, setFitMode, setSearchOpen, rotateView } = useViewerStore();
  return (
    <>
      {sep}
      <StripBtn label="Fit width" icon={MoveHorizontal} pressed={fitMode === 'width'} onClick={() => setFitMode('width')} />
      <StripBtn label="Fit page" icon={Maximize} pressed={fitMode === 'page'} onClick={() => setFitMode('page')} />
      <StripBtn label="Rotate view" icon={RotateCw} onClick={rotateView} />
      {mobile && (
        <>
          {sep}
          <StripBtn label="Zoom out" icon={ZoomOut} disabled={zoom <= MIN_ZOOM + 1e-6} onClick={() => controller.zoomStep(-1)} />
          <StripBtn label="Zoom in" icon={ZoomIn} disabled={zoom >= MAX_ZOOM - 1e-6} onClick={() => controller.zoomStep(1)} />
          <StripBtn label="Find" title="Search" icon={Search} pressed={searchOpen} onClick={() => setSearchOpen(!searchOpen)} />
        </>
      )}
      {sep}
      <PageNumberInput controller={controller} />
    </>
  );
}

function SignExtras() {
  const hasDoc = useEditorStore((s) => s.doc.pages.length > 0);
  const { open } = useSignatureUi.getState();
  return (
    <>
      {sep}
      <StripBtn label="New signature" icon={PenTool} onClick={() => open({ kind: 'create', sigKind: 'signature', arm: true })} />
      <StripBtn label="New initials" icon={UserPen} onClick={() => open({ kind: 'create', sigKind: 'initials', arm: true })} />
      <StripBtn label="Auto-sign" icon={WandSparkles} disabled={!hasDoc} onClick={() => open({ kind: 'auto' })} />
      <StripBtn label="Initial pages" title="Initial every page" icon={Calendar} disabled={!hasDoc} onClick={() => open({ kind: 'every' })} />
    </>
  );
}

function PagesActions() {
  const dialog = usePagesUi((s) => s.dialog);
  const ui = usePagesUi.getState();
  return (
    <>
      <StripBtn label="Organize" title="Organize pages" icon={LayoutGrid} pressed={dialog === 'organizer'} onClick={() => ui.open('organizer')} />
      <CombineFilesButton
        label="Combine files"
        className={outlined}
        iconOnly={false}
      />
      <StripBtn label="Split" title="Split document" icon={Scissors} onClick={() => ui.open('split')} />
      <StripBtn label="Crop" title="Crop and resize pages" icon={Crop} onClick={() => ui.open('crop')} />
      <StripBtn label="Numbers" title="Page numbers and headers" icon={Hash} onClick={() => ui.open('stamps', { stampTab: 'text' })} />
      <StripBtn label="Watermark" icon={Stamp} onClick={() => ui.open('stamps', { stampTab: 'watermark' })} />
    </>
  );
}

type MoreDialog = 'security' | 'metadata' | 'images' | 'scan' | 'compress' | 'compare' | 'shortcuts' | null;

function MoreActions() {
  const [dialog, setDialog] = useState<MoreDialog>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const close = () => setDialog(null);
  const canInstall = usePwaStore((s) => s.installEvent !== null);
  const run = (name: string, job: () => Promise<void>) => {
    setBusy(name);
    job()
      .catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name !== 'AbortError') {
          usePagesUi.getState().setNotice({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
        }
      })
      .finally(() => setBusy(null));
  };
  return (
    <>
      <StripBtn label="Protect" title="Password protect and permissions" icon={Lock} onClick={() => setDialog('security')} />
      <StripBtn label="Properties" title="Document properties" icon={Info} onClick={() => setDialog('metadata')} />
      {sep}
      <StripBtn label="Images to PDF" title="Images to PDF" icon={FileImage} onClick={() => setDialog('images')} />
      <StripBtn label="Scan" title="Scan a document" icon={ScanLine} onClick={() => setDialog('scan')} />
      <OcrButton />
      {sep}
      <StripBtn
        label="Export images"
        title="Export pages as images"
        icon={Files}
        onClick={() => useSaveUi.getState().openDialog({ tab: 'images' })}
      />
      <StripBtn
        label="Export text"
        title="Export text as .txt"
        icon={FileText}
        disabled={busy === 'text'}
        onClick={() => run('text', exportDocumentText)}
      />
      <StripBtn label="Print" icon={Printer} disabled={busy === 'print'} onClick={() => run('print', printDocument)} />
      {sep}
      {canInstall && <StripBtn label="Install app" title="Install Free PDF Editor as an app" icon={Download} onClick={() => void promptInstall()} />}
      <StripBtn label="Compress" title="Make the PDF smaller" icon={Minimize2} onClick={() => setDialog('compress')} />
      <StripBtn label="Compare" title="Compare with another PDF" icon={Diff} onClick={() => setDialog('compare')} />
      <StripBtn label="Shortcuts" title="Keyboard shortcuts" icon={Keyboard} onClick={() => setDialog('shortcuts')} />
      <SecurityDialog open={dialog === 'security'} onClose={close} />
      <MetadataDialog open={dialog === 'metadata'} onClose={close} />
      <ImagesToPdfDialog open={dialog === 'images'} onClose={close} />
      <ScanDialog open={dialog === 'scan'} onClose={close} />
      <CompressDialog open={dialog === 'compress'} onClose={close} />
      <CompareView open={dialog === 'compare'} onClose={close} />
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={close} />}
    </>
  );
}

function Extras({ mode, controller }: { mode: ToolGroup; controller: ViewerController }): ReactNode {
  switch (mode) {
    case 'view':
      return <ViewExtras controller={controller} />;
    case 'text':
      return (
        <>
          {sep}
          <StripBtn label="Find & replace" title="Find and replace (Ctrl+H)" icon={Replace} onClick={openReplace} />
        </>
      );
    case 'forms':
      return (
        <>
          {sep}
          <FormsControls />
        </>
      );
    case 'sign':
      return <SignExtras />;
    case 'pages':
      return <PagesActions />;
    case 'more':
      return <MoreActions />;
    default:
      return null;
  }
}

/** Second toolbar row: the active mode's tools (rendered from the tool registry) and actions. */
export function ModeStrip({ controller }: { controller: ViewerController }) {
  const mode = useModeStore((s) => s.mode);
  const activeTool = useEditorStore((s) => s.ui.tool);
  const setTool = useEditorStore((s) => s.setTool);
  const all = useSyncExternalStore(subscribeTools, listTools, listTools);
  const tools = toolsForMode(all, mode);
  return (
    <div
      role="toolbar"
      aria-label="Tools"
      data-testid="tool-strip"
      data-mode={mode}
      className="safe-x flex shrink-0 items-stretch gap-0.5 overflow-x-auto border-b border-slate-200 bg-white px-1 py-1 dark:border-slate-700 dark:bg-slate-800 [scrollbar-width:none] md:[scrollbar-width:thin]"
    >
      {tools.length > 0 && (
        <div role="group" aria-label="Mode tools" data-testid="tool-palette" className="flex shrink-0 items-stretch gap-0.5">
          {tools.map((tool) => {
            const hint = tool.shortcut ? `${tool.label} (${tool.shortcut.toUpperCase()})` : tool.label;
            return (
              <StripBtn
                key={tool.id}
                label={tool.label}
                title={hint}
                icon={tool.icon}
                pressed={activeTool === tool.id}
                testId={`tool-${tool.id}`}
                onClick={() => setTool(tool.id)}
              />
            );
          })}
        </div>
      )}
      <Extras mode={mode} controller={controller} />
    </div>
  );
}
