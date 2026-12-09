import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { TextContent } from 'pdfjs-dist/types/src/display/api';

const cache = new WeakMap<PDFDocumentProxy, Map<number, Promise<TextContent>>>();

/** getTextContent per (document, 0-based page), shared by the text layer and search. */
export function getPageText(pdf: PDFDocumentProxy, pageIndex: number): Promise<TextContent> {
  let perDoc = cache.get(pdf);
  if (!perDoc) {
    perDoc = new Map();
    cache.set(pdf, perDoc);
  }
  let p = perDoc.get(pageIndex);
  if (!p) {
    p = pdf.getPage(pageIndex + 1).then((page) => page.getTextContent());
    perDoc.set(pageIndex, p);
    p.catch(() => perDoc.delete(pageIndex));
  }
  return p;
}

/** Text strings and EOL flags of the text items (those the text layer turns into spans). */
export function textItems(content: TextContent): { strs: string[]; eol: boolean[] } {
  const strs: string[] = [];
  const eol: boolean[] = [];
  for (const it of content.items) {
    if ('str' in it) {
      strs.push(it.str);
      eol.push(it.hasEOL);
    }
  }
  return { strs, eol };
}
