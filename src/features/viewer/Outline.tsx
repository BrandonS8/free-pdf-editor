import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getCachedPdf } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import { ChevronRight } from 'lucide-react';
import { strings } from '../../ui/strings';

type Pdf = PDFDocumentProxy;
type OutlineNode = Awaited<ReturnType<Pdf['getOutline']>>[number];

/** Resolve an outline destination to a 0-based page index within `pdf`. */
export async function resolveDestination(pdf: Pdf, dest: string | unknown[] | null): Promise<number | null> {
  try {
    const arr = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    const target = arr?.[0];
    if (target == null) return null;
    if (typeof target === 'number') return target;
    if (typeof target === 'object') return await pdf.getPageIndex(target as Parameters<Pdf['getPageIndex']>[0]);
  } catch {
    // Broken destination.
  }
  return null;
}

function Node({
  node,
  depth,
  onGo,
}: {
  node: OutlineNode;
  depth: number;
  onGo: (node: OutlineNode) => void;
}) {
  const [open, setOpen] = useState(depth === 0);
  const hasKids = node.items.length > 0;
  return (
    <li>
      <div className="flex items-center" style={{ paddingLeft: depth * 12 }}>
        {hasKids ? (
          <button
            type="button"
            aria-label={open ? strings.outline.collapse : strings.outline.expand}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="rounded p-1 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
          >
            <ChevronRight
              size={14}
              aria-hidden="true"
              className={open ? 'rotate-90 transition-transform' : 'transition-transform'}
            />
          </button>
        ) : (
          <span className="w-6" />
        )}
        <button
          type="button"
          onClick={() => onGo(node)}
          className={`min-w-0 flex-1 truncate rounded px-1 py-1 text-left text-sm hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700 ${
            node.bold ? 'font-semibold' : ''
          } ${node.italic ? 'italic' : ''}`}
          title={node.title}
        >
          {node.title || strings.outline.untitled}
        </button>
      </div>
      {hasKids && open && (
        <ul>
          {node.items.map((child, i) => (
            <Node key={i} node={child} depth={depth + 1} onGo={onGo} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function Outline({ onSelect }: { onSelect: (index: number) => void }) {
  const firstPage = useEditorStore((s) => s.doc.pages[0]);
  const pages = useEditorStore((s) => s.doc.pages);
  const sourceId = firstPage?.source ?? null;
  const [loaded, setLoaded] = useState<{ sourceId: string | null; nodes: OutlineNode[] } | null>(null);
  const nodes =
    loaded && loaded.sourceId === sourceId
      ? loaded.nodes
      : sourceId && getCachedPdf(sourceId)
        ? null
        : [];

  useEffect(() => {
    const pdf = sourceId ? getCachedPdf(sourceId) : undefined;
    if (!pdf) return;
    let cancelled = false;
    pdf
      .getOutline()
      .then((o) => !cancelled && setLoaded({ sourceId, nodes: o ?? [] }))
      .catch(() => !cancelled && setLoaded({ sourceId, nodes: [] }));
    return () => {
      cancelled = true;
    };
  }, [sourceId]);

  const go = async (node: OutlineNode) => {
    const pdf = sourceId ? getCachedPdf(sourceId) : undefined;
    if (!pdf) return;
    if (node.dest) {
      const srcIndex = await resolveDestination(pdf, node.dest);
      if (srcIndex == null) return;
      const idx = pages.findIndex((p) => p.source === sourceId && p.sourceIndex === srcIndex);
      if (idx >= 0) onSelect(idx);
    } else if (node.url && /^https?:\/\//i.test(node.url)) {
      window.open(node.url, '_blank', 'noopener,noreferrer');
    }
  };

  if (nodes === null) {
    return <p className="p-3 text-sm text-slate-500">{strings.outline.loading}</p>;
  }
  if (nodes.length === 0) {
    return <p className="p-3 text-sm text-slate-500">{strings.outline.empty}</p>;
  }
  return (
    <nav aria-label={strings.sidebar.outline} className="min-h-0 flex-1 overflow-y-auto p-2">
      <ul>
        {nodes.map((n, i) => (
          <Node key={i} node={n} depth={0} onGo={go} />
        ))}
      </ul>
    </nav>
  );
}
