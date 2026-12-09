import { memo, useMemo } from 'react';
import { rotatedSize, screenToPdf } from '../../core/geometry';
import { docBaseName, expandTokens, stampAnchor, stampPageIndexes, todayIso, tokenCtx } from '../../core/export/pageStamps';
import { isSafeImageSrc } from '../../model/sanitize';
import { useEditorStore } from '../../model/store';
import type { PageStamp } from '../../model/types';
import { visibleRect } from './crop';

const FAMILY: Record<PageStamp['font'], string> = {
  Helvetica: 'Helvetica, Arial, sans-serif',
  Times: "'Times New Roman', Times, serif",
  Courier: "'Courier New', Courier, monospace",
};

/**
 * Lightweight on-screen preview of the document's page stamps for one page. Render it as a child
 * of the page's `<g data-overlay-root>` (model coordinates). Purely visual: no pointer events.
 */
export const PageStampsView = memo(function PageStampsView({ pageId }: { pageId: string }) {
  const stamps = useEditorStore((s) => s.doc.pageStamps);
  const pages = useEditorStore((s) => s.doc.pages);
  const sources = useEditorStore((s) => s.doc.sources);
  const pageIndex = useMemo(() => pages.findIndex((p) => p.id === pageId), [pages, pageId]);
  const page = pages[pageIndex];
  if (!stamps || stamps.length === 0 || !page) return null;

  const fileName = docBaseName({ pages, sources } as Parameters<typeof docBaseName>[0]);
  const date = todayIso();
  const v = visibleRect(page);
  const geom = { width: v.w, height: v.h, rotation: page.rotation };
  const disp = rotatedSize(geom);
  /** Displayed point (relative to the visible page) -> model point. */
  const toModel = (x: number, y: number) => {
    const m = screenToPdf({ x, y }, geom, 1);
    return { x: v.x + m.x, y: v.y + m.y };
  };

  return (
    <g data-page-stamps pointerEvents="none">
      {stamps.map((st) => {
        const idx = stampPageIndexes(st, pages.length);
        const k = idx.indexOf(pageIndex);
        if (k < 0) return null;
        const opacity = Math.min(1, Math.max(0, st.opacity));
        if (st.kind === 'watermark-image') {
          if (!isSafeImageSrc(st.dataUrl)) return null;
          const w = disp.width * (st.imageScale ?? 0.5);
          const c = toModel(disp.width / 2, disp.height / 2);
          // The image's aspect ratio is kept by the SVG viewport (xMidYMid meet inside a square-ish box).
          return (
            <image
              key={st.id}
              href={st.dataUrl}
              x={c.x - w / 2}
              y={c.y - w / 2}
              width={w}
              height={w}
              preserveAspectRatio="xMidYMid meet"
              opacity={opacity}
              transform={`rotate(${-(st.angle + page.rotation)} ${c.x} ${c.y})`}
            />
          );
        }
        const text = expandTokens(st.text, tokenCtx(st, pageIndex, k, pages.length, fileName, date));
        if (!text) return null;
        const common = {
          fill: st.color,
          opacity,
          fontFamily: FAMILY[st.font],
          fontSize: st.size,
          fontWeight: st.bold ? 700 : 400,
          fontStyle: st.italic ? ('italic' as const) : ('normal' as const),
          style: { whiteSpace: 'pre' as const },
        };
        if (st.kind === 'watermark-text') {
          const c = toModel(disp.width / 2, disp.height / 2);
          return (
            <text
              key={st.id}
              x={c.x}
              y={c.y}
              textAnchor="middle"
              dominantBaseline="central"
              transform={`rotate(${-(st.angle + page.rotation)} ${c.x} ${c.y})`}
              {...common}
            >
              {text}
            </text>
          );
        }
        const a = stampAnchor(st.position, st.margin, st.size, disp.width, disp.height);
        const p = toModel(a.x, a.y);
        return (
          <text
            key={st.id}
            x={p.x}
            y={p.y}
            textAnchor={a.align}
            transform={page.rotation ? `rotate(${-page.rotation} ${p.x} ${p.y})` : undefined}
            {...common}
          >
            {text}
          </text>
        );
      })}
    </g>
  );
});
