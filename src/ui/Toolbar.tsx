import { SaveButton } from '../features/save';
import { useState, useSyncExternalStore } from 'react';
import {
  FolderOpen,
  Maximize,
  MoveHorizontal,
  PanelLeft,
  Redo2,
  RotateCw,
  Search,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditorStore } from '../model/store';
import { MAX_ZOOM, MIN_ZOOM } from '../features/viewer/zoom';
import { useViewerStore } from '../features/viewer/viewerStore';
import type { ViewerController } from '../features/viewer/useViewerController';
import { listTools, subscribeTools } from '../tools/registry';
import { IconButton } from './IconButton';
import { strings } from './strings';

interface Props {
  controller: ViewerController;
  onOpen: () => void;
}

export function Toolbar({ controller, onOpen }: Props) {
  const zoom = useEditorStore((s) => s.ui.zoom);
  const pages = useEditorStore((s) => s.doc.pages);
  const currentId = useEditorStore((s) => s.ui.currentPageId);
  const activeTool = useEditorStore((s) => s.ui.tool);
  const setTool = useEditorStore((s) => s.setTool);
  const canUndo = useEditorStore((s) => s.past.length > 0 || s.previewBase !== null);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const tools = useSyncExternalStore(subscribeTools, listTools, listTools);
  const { fitMode, searchOpen, sidebarOpen, setFitMode, setSearchOpen, setSidebarOpen, rotateView } =
    useViewerStore();

  const currentIndex = Math.max(0, pages.findIndex((p) => p.id === currentId));
  // null = not editing: show the live value.
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [zoomDraft, setZoomDraft] = useState<string | null>(null);
  const pageText = pageDraft ?? String(currentIndex + 1);
  const zoomText = zoomDraft ?? String(Math.round(zoom * 100));

  const commitPage = () => {
    const n = Number.parseInt(pageText, 10);
    setPageDraft(null);
    if (Number.isFinite(n)) controller.scrollToPage(Math.min(pages.length, Math.max(1, n)) - 1);
  };
  const commitZoom = () => {
    const n = Number.parseFloat(zoomText);
    setZoomDraft(null);
    if (Number.isFinite(n) && n > 0) controller.zoomTo(n / 100);
  };

  const inputCls =
    'h-9 rounded-md border border-slate-300 bg-white px-1 text-center text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

  return (
    <div
      role="toolbar"
      aria-label={strings.toolbar.label}
      className="safe-top safe-x flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-slate-200 bg-white px-1 dark:border-slate-700 dark:bg-slate-800"
    >
      <IconButton label={strings.toolbar.sidebar} pressed={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}>
        <PanelLeft size={20} aria-hidden="true" />
      </IconButton>
      <IconButton label={strings.toolbar.open} onClick={onOpen}>
        <FolderOpen size={20} aria-hidden="true" />
      </IconButton>

      <span className="mx-1 h-6 w-px shrink-0 bg-slate-200 dark:bg-slate-600" aria-hidden="true" />

      <IconButton label={strings.toolbar.undo} disabled={!canUndo} onClick={() => useEditorStore.getState().undo()}>
        <Undo2 size={20} aria-hidden="true" />
      </IconButton>
      <IconButton label={strings.toolbar.redo} disabled={!canRedo} onClick={() => useEditorStore.getState().redo()}>
        <Redo2 size={20} aria-hidden="true" />
      </IconButton>

      <div role="group" aria-label={strings.toolbar.tools} data-testid="tool-palette" className="flex shrink-0 items-center gap-0.5">
        {tools.map((tool) => (
          <IconButton
            key={tool.id}
            label={tool.shortcut ? `${tool.label} (${tool.shortcut.toUpperCase()})` : tool.label}
            pressed={activeTool === tool.id}
            onClick={() => setTool(tool.id)}
          >
            <tool.icon size={20} aria-hidden={true} />
          </IconButton>
        ))}
      </div>

      <span className="mx-1 h-6 w-px shrink-0 bg-slate-200 dark:bg-slate-600" aria-hidden="true" />

      <IconButton label={strings.toolbar.zoomOut} disabled={zoom <= MIN_ZOOM + 1e-6} onClick={() => controller.zoomStep(-1)}>
        <ZoomOut size={20} aria-hidden="true" />
      </IconButton>
      <label className="hidden items-center gap-0.5 sm:flex">
        <input
          aria-label={strings.toolbar.zoomLevel}
          className={`${inputCls} w-14`}
          inputMode="numeric"
          value={zoomText}
          onFocus={() => setZoomDraft(zoomText)}
          onChange={(e) => setZoomDraft(e.target.value.replace(/[^0-9.]/g, ''))}
          onBlur={commitZoom}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setZoomDraft(null);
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
      <IconButton label={strings.toolbar.fitWidth} pressed={fitMode === 'width'} onClick={() => setFitMode('width')}>
        <MoveHorizontal size={20} aria-hidden="true" />
      </IconButton>
      <IconButton label={strings.toolbar.fitPage} pressed={fitMode === 'page'} onClick={() => setFitMode('page')}>
        <Maximize size={20} aria-hidden="true" />
      </IconButton>
      <IconButton label={strings.toolbar.rotate} onClick={rotateView}>
        <RotateCw size={20} aria-hidden="true" />
      </IconButton>

      <span className="mx-1 h-6 w-px shrink-0 bg-slate-200 dark:bg-slate-600" aria-hidden="true" />

      <div className="flex shrink-0 items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
        <input
          aria-label={strings.toolbar.page}
          className={`${inputCls} w-12`}
          inputMode="numeric"
          value={pageText}
          onFocus={(e) => {
            setPageDraft(pageText);
            e.currentTarget.select();
          }}
          onChange={(e) => setPageDraft(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={commitPage}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span aria-hidden="true" className="whitespace-nowrap">
          {strings.toolbar.pageOf(pages.length)}
        </span>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <IconButton label={strings.toolbar.search} pressed={searchOpen} onClick={() => setSearchOpen(!searchOpen)}>
          <Search size={20} aria-hidden="true" />
        </IconButton>
        <SaveButton />
      </div>
    </div>
  );
}
