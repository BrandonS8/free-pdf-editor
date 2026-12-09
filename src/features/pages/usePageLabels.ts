import { useEffect, useState } from 'react';
import { getCachedPdf } from '../../core/pdfjs';

const cache = new Map<string, Promise<string[] | null>>();

function labelsFor(sourceId: string): Promise<string[] | null> {
  let p = cache.get(sourceId);
  if (!p) {
    const pdf = getCachedPdf(sourceId);
    p = pdf ? pdf.getPageLabels().catch(() => null) : Promise.resolve(null);
    cache.set(sourceId, p);
  }
  return p;
}

/**
 * Page label (e.g. "iv", "A-3") of a source page, or null when the PDF has no page labels or the
 * label equals the plain number.
 */
export function usePageLabel(source: string | null, sourceIndex: number): string | null {
  const key = `${source}:${sourceIndex}`;
  const [result, setResult] = useState<{ key: string; label: string | null } | null>(null);
  useEffect(() => {
    if (!source) return;
    let alive = true;
    void labelsFor(source).then((labels) => {
      if (!alive) return;
      const l = labels?.[sourceIndex];
      setResult({ key, label: l && l !== String(sourceIndex + 1) ? l : null });
    });
    return () => {
      alive = false;
    };
  }, [source, sourceIndex, key]);
  return source && result?.key === key ? result.label : null;
}
