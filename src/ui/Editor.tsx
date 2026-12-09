import { useEffect } from 'react';
import { useEditorStore } from '../model/store';
import { useSaveShortcut } from '../features/save';
import { useAutosave } from '../storage';
import '../features/overlay/devHooks';
import { PropertiesPanel } from '../features/overlay';
import { SignatureHost } from '../features/signatures';
import { ToolOptions } from '../tools/draw';
import { TextFormatBar } from '../features/text';
import { FormsToolbar, ProfileDialog } from '../features/forms/ui';
import { registerBuiltinTools, useToolHost } from '../tools';
import { Viewer } from '../features/viewer/Viewer';
import { useSearch } from '../features/viewer/useSearch';
import { useViewerController } from '../features/viewer/useViewerController';
import { useViewerStore } from '../features/viewer/viewerStore';
import { registerContentTools } from '../tools/content'; // TEMP-CONTENT
import { ContentPanels } from '../features/content'; // TEMP-CONTENT
import { SearchBar } from './SearchBar';
import { Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';

registerBuiltinTools();
registerContentTools(); // TEMP-CONTENT

/** The editor shell shown once a document is loaded. Remounted per document. */
export function Editor({ onOpen }: { onOpen: () => void }) {
  const controller = useViewerController();
  const pages = useEditorStore((s) => s.doc.pages);
  const searchOpen = useViewerStore((s) => s.searchOpen);
  const setSearchOpen = useViewerStore((s) => s.setSearchOpen);
  const search = useSearch(pages, searchOpen);
  useToolHost(controller.scroller);
  useSaveShortcut();
  useAutosave();

  // Fresh document: fit to width, unrotated, zoom reset.
  useEffect(() => {
    useViewerStore.setState({ fitMode: 'width', viewRotation: 0, searchOpen: false });
    useEditorStore.getState().setZoom(1);
  }, []);

  // Ctrl/Cmd+F opens find.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSearchOpen]);

  // Jump to the page of the current hit when navigating matches.
  const { focusToken, currentPageIndex } = search;
  const { scrollToPage } = controller;
  useEffect(() => {
    if (focusToken > 0 && currentPageIndex >= 0) scrollToPage(currentPageIndex);
  }, [focusToken, currentPageIndex, scrollToPage]);

  return (
    <div className="flex h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <Toolbar controller={controller} onOpen={onOpen} />
      <ToolOptions />
      <TextFormatBar />
      <FormsToolbar />
      {searchOpen && <SearchBar search={search} onClose={() => setSearchOpen(false)} />}
      <div className="flex min-h-0 flex-1">
        <Sidebar onSelectPage={controller.scrollToPage} />
        <div className="relative flex min-w-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)]">
          <Viewer
            controller={controller}
            matchesByPage={search.matchesByPage}
            currentHit={search.currentHit}
            focusToken={search.focusToken}
          />
          <PropertiesPanel />
          <ContentPanels /> {/* TEMP-CONTENT */}
          <SignatureHost />
          <ProfileDialog />
        </div>
      </div>
    </div>
  );
}
