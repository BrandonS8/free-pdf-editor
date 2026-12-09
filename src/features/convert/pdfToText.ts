import { loadPdf, releasePdf } from '../../core/pdfjs';
import { deliverFile, type DeliverResult } from '../save/deliver';

/** One text run with its position (PDF points, y up, as pdf.js reports it). */
export interface TextRun {
  str: string;
  x: number;
  y: number;
  width: number;
  /** Font height in points, used for line tolerance. */
  height: number;
}

/**
 * Turn positioned text runs into readable lines: runs whose baselines are close (within half a
 * line height) share a line; lines go top to bottom and runs left to right. Large vertical gaps
 * add a blank line. Pure, so it can be unit tested without pdf.js.
 */
export function groupLines(runs: TextRun[]): string {
  const items = runs.filter((r) => r.str.length > 0);
  if (items.length === 0) return '';
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);

  type Line = { y: number; height: number; runs: TextRun[] };
  const lines: Line[] = [];
  for (const run of sorted) {
    const h = Math.max(run.height, 1);
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - run.y) <= Math.max(last.height, h) * 0.5) {
      last.runs.push(run);
    } else {
      lines.push({ y: run.y, height: h, runs: [run] });
    }
  }

  let out = '';
  let prev: Line | null = null;
  for (const line of lines) {
    const runsInLine = [...line.runs].sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd: number | null = null;
    for (const r of runsInLine) {
      if (prevEnd !== null && r.x - prevEnd > r.height * 0.3 && !text.endsWith(' ') && !r.str.startsWith(' ')) {
        text += ' ';
      }
      text += r.str;
      prevEnd = r.x + r.width;
    }
    if (prev) {
      const gap = prev.y - line.y;
      out += gap > Math.max(prev.height, line.height) * 2.2 ? '\n\n' : '\n';
    }
    out += text.trimEnd();
    prev = line;
  }
  return out.trim();
}

/** Extract all text from a PDF (every page, pages separated by a blank line). */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const id = `text-export-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const pdf = await loadPdf(id, bytes);
  try {
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const runs: TextRun[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const t = item.transform as number[];
        runs.push({
          str: item.str,
          x: t[4] ?? 0,
          y: t[5] ?? 0,
          width: item.width,
          height: Math.abs(item.height || t[3] || 10),
        });
      }
      pages.push(groupLines(runs));
    }
    return pages.join('\n\n');
  } finally {
    releasePdf(id);
  }
}

/** Extract text and save it as a .txt file (Save dialog where supported, else download). */
export async function downloadPdfAsText(bytes: Uint8Array, baseName: string): Promise<DeliverResult> {
  const text = await extractPdfText(bytes);
  const name = `${baseName.replace(/\.pdf$/i, '') || 'document'}.txt`;
  return deliverFile(new TextEncoder().encode(text), name, { mime: 'text/plain;charset=utf-8', saveAs: true });
}
