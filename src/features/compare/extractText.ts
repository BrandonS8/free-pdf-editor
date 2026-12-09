import type { PDFDocumentProxy } from 'pdfjs-dist';

/** Plain text of every page (reading order as pdf.js reports it). */
export async function extractPageTexts(
  pdf: PDFDocumentProxy,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string[]> {
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if (!('str' in item)) continue;
      text += item.str;
      if (item.hasEOL) text += '\n';
    }
    out.push(text);
    page.cleanup();
    onProgress?.(p / pdf.numPages);
  }
  return out;
}
