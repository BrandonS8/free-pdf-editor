import { getPdfForSource, getPdfjs } from '../../core/pdfjs';
import type { DocState } from '../../model/types';
import { getPageText, textItems } from '../viewer/textCache';
import { hasImageOps, IMAGE_OP_NAMES, MIN_TEXT_CHARS } from './pages';
import type { PageTextInfo } from './pages';

/** Inspect every page: how much real text it has and whether it paints images. */
export async function detectPages(doc: DocState, signal?: AbortSignal): Promise<PageTextInfo[]> {
  const pdfjs = await getPdfjs();
  const ops = pdfjs.OPS as unknown as Record<string, number>;
  const imageOps = new Set<number>(IMAGE_OP_NAMES.flatMap((n) => (typeof ops[n] === 'number' ? [ops[n]!] : [])));
  const out: PageTextInfo[] = [];
  for (const ref of doc.pages) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const src = ref.source ? doc.sources[ref.source] : undefined;
    const recognized = (doc.ocrLayers?.[ref.id]?.length ?? 0) > 0;
    if (!src) {
      out.push({ chars: 0, hasImages: false, renderable: false, recognized });
      continue;
    }
    try {
      const pdf = await getPdfForSource(src);
      const { strs } = textItems(await getPageText(pdf, ref.sourceIndex));
      const chars = strs.reduce((n, s) => n + s.replace(/\s+/g, '').length, 0);
      let hasImages = false; // only checked when the page has (almost) no text
      if (chars < MIN_TEXT_CHARS) {
        const page = await pdf.getPage(ref.sourceIndex + 1);
        hasImages = hasImageOps((await page.getOperatorList()).fnArray, imageOps);
        page.cleanup();
      }
      out.push({ chars, hasImages, renderable: true, recognized });
    } catch {
      out.push({ chars: 0, hasImages: false, renderable: false, recognized });
    }
  }
  return out;
}
