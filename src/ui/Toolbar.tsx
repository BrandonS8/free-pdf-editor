import { useEffect, useRef } from 'react';
import { FolderOpen, PanelLeft, Redo2, Search, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { useState } from 'react';
import { AnnotateToolOptions } from '../features/annotations';
import { SaveButton } from '../features/save';
import { TextFormatBar } from '../features/text';
import { MAX_ZOOM, MIN_ZOOM } from '../features/viewer/zoom';
import { useViewerStore } from '../features/viewer/viewerStore';
import type { ViewerController } from '../features/viewer/useViewerController';
import { useEditorStore } from '../model/store';
import { sessionName } from '../storage/session';
import { ToolOptions } from '../tools/draw';
import { IconButton } from './IconButton';
import { strings } from './strings';
import { ModeStrip } from './toolbar/ModeStrip';
import { MODES, selectMode, syncModeToTool, useIsMobile, useModeStore } from './toolbar/modes';

interface Props {
  controller: ViewerController;
  onOpen: () => void;
}

/** Option bars of the active tool (draw / annotate / text format). Each renders nothing when idle. */
function OptionBars() {
  return (
    <div data-testid="option-bars" className="flex shrink-0 flex-col empty:hidden">
      <ToolOptions />
      <AnnotateToolOptions />
      <TextFormatBar />
    </div>
  );
}

function ModeTabs({ variant }: { variant: 'top' | 'bottom' }) {
  const mode = useModeStore((s) => s.mode);
  const bottom = variant === 'bottom';
  return (
    <div
      role="tablist"
      aria-label="Toolbar mode"
      data-testid="mode-tabs"
      className={
        bottom
          ? 'flex shrink-0 overflow-x-auto border-t border-slate-200 bg-white [scrollbar-width:none] dark:border-slate-700 dark:bg-slate-800'
          : 'flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]'
      }
    >
      {MODES.map((m) => {
        const on = mode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            id={`mode-tab-${m.id}`}
            aria-selected={on}
            aria-label={m.label}
            title={m.label}
            onClick={() => selectMode(m.id)}
            className={
              bottom
                ? `flex min-h-12 min-w-[4.5rem] shrink-0 flex-col items-center justify-center gap-0.5 px-2 text-[11px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 ${
                    on
                      ? 'border-t-2 border-blue-600 text-blue-700 dark:text-blue-300'
                      : 'border-t-2 border-transparent text-slate-600 dark:text-slate-300'
                  }`
                : `inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-500 ${
                    on
                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`
            }
          >
            {bottom && <m.icon size={20} aria-hidden="true" />}
            <span>{m.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function ZoomControls({ controller }: { controller: ViewerController }) {
  const zoom = useEditorStore((s) => s.ui.zoom);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(Math.round(zoom * 100));
  const commit = () => {
    const n = Number.parseFloat(text);
    setDraft(null);
    if (Number.isFinite(n) && n > 0) controller.zoomTo(n / 100);
  };
  return (
    <div className="flex shrink-0 items-center">
      <IconButton label={strings.toolbar.zoomOut} disabled={zoom <= MIN_ZOOM + 1e-6} onClick={() => controller.zoomStep(-1)}>
        <ZoomOut size={20} aria-hidden="true" />
      </IconButton>
      <label className="flex items-center gap-0.5">
        <input
          aria-label={strings.toolbar.zoomLevel}
          className="h-9 w-14 rounded-md border border-slate-300 bg-white px-1 text-center text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          inputMode="numeric"
          value={text}
          onFocus={() => setDraft(text)}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setDraft(null);
              e.currentTarget.blur();
            }
          }}
        />
        <span className="text-sm text-slate-600 dark:text-slate-300" aria-hidden="true">
          %
        </span>
      </label>
      <IconButton label={strings.toolbar.zoomIn} disabled={zoom >= MAX_ZOOM - 1e-6} onClick={() => controller.zoomStep(1)}>
        <ZoomIn size={20} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

const divider = <span className="mx-1 hidden h-6 w-px shrink-0 bg-slate-200 sm:block dark:bg-slate-600" aria-hidden="true" />;

/**
 * Editor toolbar. Desktop: top bar (sidebar, open, name, undo/redo, zoom, search, mode tabs, save),
 * the active mode's tool strip and the option bars. Phones: only the compact top bar here; the
 * tabs, strip and option sheets live in {@link MobileDock} at the bottom.
 */
export function Toolbar({ controller, onOpen }: Props) {
  const mobile = useIsMobile();
  const activeTool = useEditorStore((s) => s.ui.tool);
  const canUndo = useEditorStore((s) => s.past.length > 0 || s.previewBase !== null);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const doc = useEditorStore((s) => s.doc);
  const { searchOpen, sidebarOpen, setSearchOpen, setSidebarOpen } = useViewerStore();
  const name = sessionName(doc);

  // Tool shortcuts (and anything else that changes the tool) switch the mode automatically.
  useEffect(() => syncModeToTool(activeTool), [activeTool]);

  return (
    <div className="shrink-0" data-testid="toolbar">
      <div
        role="toolbar"
        aria-label={strings.toolbar.label}
        className="safe-top safe-x flex items-center gap-0.5 border-b border-slate-200 bg-white px-1 dark:border-slate-700 dark:bg-slate-800"
      >
        <IconButton label={strings.toolbar.sidebar} pressed={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}>
          <PanelLeft size={20} aria-hidden="true" />
        </IconButton>
        {!mobile && (
          <IconButton label={strings.toolbar.open} onClick={onOpen}>
            <FolderOpen size={20} aria-hidden="true" />
          </IconButton>
        )}
        <span
          className={`min-w-0 truncate px-1 text-sm font-medium text-slate-800 dark:text-slate-100 ${mobile ? 'flex-1' : 'max-w-44 shrink'}`}
          title={name}
          data-testid="doc-name"
        >
          {name}
        </span>
        {divider}
        <IconButton label={strings.toolbar.undo} disabled={!canUndo} onClick={() => useEditorStore.getState().undo()}>
          <Undo2 size={20} aria-hidden="true" />
        </IconButton>
        <IconButton label={strings.toolbar.redo} disabled={!canRedo} onClick={() => useEditorStore.getState().redo()}>
          <Redo2 size={20} aria-hidden="true" />
        </IconButton>
        {!mobile && (
          <>
            {divider}
            <ZoomControls controller={controller} />
            <IconButton label={strings.toolbar.search} pressed={searchOpen} onClick={() => setSearchOpen(!searchOpen)}>
              <Search size={20} aria-hidden="true" />
            </IconButton>
            {divider}
            <ModeTabs variant="top" />
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-1">
          <SaveButton />
        </div>
      </div>
      {!mobile && (
        <>
          <ModeStrip controller={controller} />
          <OptionBars />
        </>
      )}
    </div>
  );
}

/** Phone layout: option sheet, tool strip and a scrollable mode tab bar pinned to the bottom. */
export function MobileDock({ controller }: { controller: ViewerController }) {
  const mobile = useIsMobile();
  const ref = useRef<HTMLDivElement>(null);

  // Publish the dock's height so floating panels can sit above it.
  useEffect(() => {
    const el = ref.current;
    if (!mobile || !el) return;
    const publish = () => document.documentElement.style.setProperty('--dock-h', `${el.offsetHeight}px`);
    publish();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      document.documentElement.style.removeProperty('--dock-h');
    };
  }, [mobile]);

  if (!mobile) return null;
  return (
    <div
      ref={ref}
      data-testid="mobile-dock"
      className="safe-x relative z-30 flex shrink-0 flex-col pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(0,0,0,0.08)] bg-white dark:bg-slate-800"
    >
      <div className="rounded-t-xl border-t border-slate-200 empty:hidden dark:border-slate-700">
        <OptionBars />
      </div>
      <ModeStrip controller={controller} />
      <ModeTabs variant="bottom" />
    </div>
  );
}
