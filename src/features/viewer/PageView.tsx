import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getPdfjs } from '../../core/pdfjs';
import type { PageRef } from '../../model/types';
import { applyHighlights } from './highlight';
import {
  canvasOutputScale,
  displayGeometry,
  displaySize,
  modelToDisplayMatrix,
  visibleOffset,
  visibleSize,
} from './layout';
import type { PageMatch } from './search';
import { getPageText, textItems } from './textCache';
import { useEditorStore } from '../../model/store';
import { PageSvgObjects, PageTextObjects } from '../overlay/PageOverlay';
import { PageFormsLayer } from '../forms/ui/PageFormsLayer';
import { ContentPageLayer } from '../content/ContentPageLayer';
import { PageLinksLayer } from '../annotations/PageLinksLayer';
import { SELECT_TOOL_ID } from '../../tools/select/selectTool';

export interface PageViewProps {
  page: PageRef;
  index: number;
  pdf: PDFDocumentProxy | undefined;
  /** Current zoom (CSS px per point); the box is sized from this immediately. */
  zoom: number;
  /** Zoom the canvas/text layer were last (re)rendered at; lags `zoom` while zooming. */
  settledZoom: number;
  viewRotation: number;
  /** Scroller element used as the IntersectionObserver root. */
  root: HTMLElement | null;
  matches: PageMatch[] | undefined;
  currentMatch: number | null;
  focusToken: number;
}

function isAbort(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'RenderingCancelledException' || name === 'AbortException';
}

function PageViewImpl(props: PageViewProps) {
  const { page, index, pdf, zoom, settledZoom, viewRotation, root } = props;
  const geometry = displayGeometry(page, viewRotation);
  const size = displaySize(page, viewRotation);
  const cssW = size.width * zoom;
  const cssH = size.height * zoom;
  // Cropped pages show a clipped window onto the full page frame (pointer maths keeps using the frame).
  const vis = visibleSize(page, viewRotation);
  const off = visibleOffset(page, viewRotation);
  const cropped = !!page.crop;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [textReady, setTextReady] = useState(0);
  const layerRef = useRef<{ divs: HTMLElement[]; strs: string[] } | null>(null);
  const touchedRef = useRef(new Set<HTMLElement>());

  // Virtualization: only pages near the viewport render a canvas and text layer.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !root || typeof IntersectionObserver === 'undefined') {
      setActive(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setActive(e.isIntersecting);
      },
      { root, rootMargin: '100% 0px 100% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  const rotation = geometry.rotation;
  const renderW = size.width * settledZoom;
  const renderH = size.height * settledZoom;

  // Canvas. Renders offscreen and swaps in when done so zooming never flashes blank.
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!active || !pdf || !host) {
      if (host) {
        for (const c of Array.from(host.querySelectorAll('canvas'))) c.width = 0;
        host.replaceChildren();
      }
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    (async () => {
      try {
        const pdfPage = await pdf.getPage(page.sourceIndex + 1);
        if (cancelled) return;
        const outScale = canvasOutputScale(renderW, renderH, window.devicePixelRatio || 1);
        const viewport = pdfPage.getViewport({ scale: settledZoom * outScale, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.cssText = 'width:100%;height:100%;display:block';
        task = pdfPage.render({ canvas, viewport });
        await task.promise;
        if (cancelled) {
          canvas.width = 0;
          return;
        }
        for (const old of Array.from(host.querySelectorAll('canvas'))) old.width = 0;
        host.replaceChildren(canvas);
      } catch (err) {
        if (!isAbort(err) && !cancelled) console.error('Page render failed', err);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [active, pdf, page.sourceIndex, rotation, settledZoom, renderW, renderH]);

  // Free canvas memory on unmount.
  useEffect(() => {
    const host = canvasHostRef.current;
    return () => {
      if (host) for (const c of Array.from(host.querySelectorAll('canvas'))) c.width = 0;
    };
  }, []);

  // Text layer (selectable text; also the target of search highlights).
  useEffect(() => {
    const container = textRef.current;
    if (!container) return;
    if (!active || !pdf) {
      container.replaceChildren();
      layerRef.current = null;
      touchedRef.current.clear();
      return;
    }
    let cancelled = false;
    let layer: { cancel: () => void } | null = null;
    (async () => {
      try {
        const [pdfjs, content, pdfPage] = await Promise.all([
          getPdfjs(),
          getPageText(pdf, page.sourceIndex),
          pdf.getPage(page.sourceIndex + 1),
        ]);
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale: settledZoom, rotation });
        container.replaceChildren();
        touchedRef.current.clear();
        container.style.setProperty('--total-scale-factor', String(settledZoom));
        container.style.setProperty('--scale-round-x', '1px');
        container.style.setProperty('--scale-round-y', '1px');
        const tl = new pdfjs.TextLayer({ textContentSource: content, container, viewport });
        layer = tl;
        await tl.render();
        if (cancelled) return;
        layerRef.current = { divs: tl.textDivs, strs: textItems(content).strs };
        setTextReady((n) => n + 1);
      } catch (err) {
        if (!isAbort(err) && !cancelled) console.error('Text layer failed', err);
      }
    })();
    return () => {
      cancelled = true;
      layer?.cancel();
      layerRef.current = null;
    };
  }, [active, pdf, page.sourceIndex, rotation, settledZoom]);

  // Search highlights.
  const { matches, currentMatch, focusToken } = props;
  const lastFocus = useRef(focusToken);
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const marks = applyHighlights(layer.divs, layer.strs, matches ?? [], currentMatch, touchedRef.current);
    if (focusToken !== lastFocus.current) {
      lastFocus.current = focusToken;
      marks[0]?.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [matches, currentMatch, focusToken, textReady]);

  // Keep the text layer visually aligned with the (possibly newer) CSS zoom.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (el) el.style.transform = `scale(${zoom / settledZoom})`;
  }, [zoom, settledZoom]);

  const matrix = modelToDisplayMatrix(geometry);
  // With the select tool, painted objects/handles take touches (touch-action: none) while empty
  // page areas still scroll/pan natively.
  const selectTool = useEditorStore((s) => s.ui.tool === SELECT_TOOL_ID);

  return (
    <div
      role="group"
      aria-label={`Page ${index + 1}`}
      data-page-window={cropped ? '' : undefined}
      className={`relative shrink-0 bg-white shadow-md${cropped ? ' overflow-hidden' : ''}`}
      style={{ width: vis.width * zoom, height: vis.height * zoom }}
    >
    <div
      ref={wrapRef}
      data-page-index={index}
      data-page-id={page.id}
      className="absolute"
      style={{ left: -off.x * zoom, top: -off.y * zoom, width: cssW, height: cssH }}
    >
      <div ref={canvasHostRef} className="absolute inset-0" data-canvas-host />
      <div
        ref={textRef}
        className="textLayer"
        style={{ width: renderW, height: renderH, transformOrigin: '0 0' }}
      />
      <svg
        data-overlay
        data-page-id={page.id}
        className="pointer-events-none absolute inset-0"
        style={selectTool ? { touchAction: 'none' } : undefined}
        width={cssW}
        height={cssH}
        viewBox={`0 0 ${size.width} ${size.height}`}
      >
        <g data-overlay-root transform={`matrix(${matrix.join(' ')})`}>
          <PageSvgObjects pageId={page.id} zoom={zoom} />
        </g>
      </svg>
      <PageTextObjects pageId={page.id} zoom={zoom} matrix={matrix} />
      <ContentPageLayer page={page} zoom={zoom} matrix={matrix} />
      <PageFormsLayer page={page} pdf={pdf} active={active} zoom={zoom} matrix={matrix} />
      <PageLinksLayer page={page} pdf={pdf} active={active} zoom={zoom} matrix={matrix} />
    </div>
    </div>
  );
}

export const PageView = memo(PageViewImpl);
