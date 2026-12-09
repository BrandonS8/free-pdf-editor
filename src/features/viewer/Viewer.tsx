import { useMemo } from 'react';
import { getCachedPdf } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import { PAGE_GAP_PTS } from './layout';
import { PageView } from './PageView';
import type { PageMatch } from './search';
import type { ViewerController } from './useViewerController';
import { useViewerStore } from './viewerStore';

export interface ViewerProps {
  controller: ViewerController;
  matchesByPage: Map<string, PageMatch[]>;
  currentHit: { pageId: string; match: number } | null;
  focusToken: number;
}

const NO_MATCHES: PageMatch[] = [];

/** Scrollable, virtualized stack of pages. */
export function Viewer({ controller, matchesByPage, currentHit, focusToken }: ViewerProps) {
  const pages = useEditorStore((s) => s.doc.pages);
  const zoom = useEditorStore((s) => s.ui.zoom);
  const viewRotation = useViewerStore((s) => s.viewRotation);
  const { scroller, setScroller, settledZoom } = controller;

  const pad = PAGE_GAP_PTS * zoom;
  const content = useMemo(
    () =>
      pages.map((page, index) => (
        <PageView
          key={page.id}
          page={page}
          index={index}
          pdf={page.source ? getCachedPdf(page.source) : undefined}
          zoom={zoom}
          settledZoom={settledZoom}
          viewRotation={viewRotation}
          root={scroller}
          matches={matchesByPage.get(page.id) ?? NO_MATCHES}
          currentMatch={currentHit?.pageId === page.id ? currentHit.match : null}
          focusToken={focusToken}
        />
      )),
    [pages, zoom, settledZoom, viewRotation, scroller, matchesByPage, currentHit, focusToken],
  );

  return (
    <div
      ref={setScroller}
      data-testid="viewer-scroller"
      tabIndex={0}
      role="region"
      aria-label="Document pages"
      className="relative min-h-0 flex-1 overflow-auto bg-slate-200 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-blue-500 dark:bg-slate-950"
      style={{ touchAction: 'pan-x pan-y', overscrollBehavior: 'contain' }}
    >
      <div
        className="flex flex-col items-center"
        style={{
          width: 'max-content',
          minWidth: '100%',
          padding: pad,
          gap: pad,
          boxSizing: 'border-box',
        }}
      >
        {content}
      </div>
    </div>
  );
}
