import { listFamilies } from '../../core/fonts/registry';
import { missingChars, suggestFamilies } from '../../core/fonts/coverage';
import { screenMetrics } from '../../core/text/measure';
import type { TextRun } from '../../model/types';

export interface CoverageIssue {
  family: string;
  missing: string[];
  suggestions: string[];
}

/** First font in `runs` that cannot draw some of its text, with families that could. */
export async function coverageReport(runs: readonly TextRun[]): Promise<CoverageIssue | null> {
  const m = screenMetrics();
  const used = runs.filter((r) => r.text.trim() !== '');
  await m.ensure(used.map((r) => ({ family: r.fontFamily, bold: r.bold, italic: r.italic })));
  for (const r of used) {
    const cs = m.charset(r.fontFamily, r.bold, r.italic);
    if (!cs) continue;
    const missing = missingChars(cs, r.text);
    if (missing.length === 0) continue;
    const all = used.map((u) => u.text).join('');
    const fams = listFamilies().filter((f) => f.family !== r.fontFamily);
    await m.ensure(fams.map((f) => ({ family: f.family, bold: false, italic: false })));
    const candidates = fams.flatMap((f) => {
      const set = m.charset(f.family, false, false);
      return set ? [{ family: f.family, charset: set }] : [];
    });
    return { family: r.fontFamily, missing, suggestions: suggestFamilies(all, candidates, r.fontFamily).slice(0, 3) };
  }
  return null;
}
