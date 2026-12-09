import type { PDFDocumentProxy } from 'pdfjs-dist';
import { create } from 'zustand';
import type { PageRef } from '../../../model/types';
import { readFormFields } from '../acroform';
import { detectTargets } from '../detect';
import type { FieldTarget, FormFieldInfo, Rect } from '../types';

/** Key shared by pages that show the same source page (duplicated pages reuse detection). */
export const pageKey = (p: Pick<PageRef, 'source' | 'sourceIndex'>): string => `${p.source ?? 'blank'}:${p.sourceIndex}`;

interface FormsState {
  /** Detected flat-form targets per page key (absent until detected). */
  targets: Record<string, FieldTarget[]>;
  /** AcroForm fields per source id. */
  fields: Record<string, FormFieldInfo[]>;
  /** Tint real form fields so they are easy to spot. */
  highlight: boolean;
  setHighlight: (v: boolean) => void;
}

export const useFormsStore = create<FormsState>()((set) => ({
  targets: {},
  fields: {},
  highlight: true,
  setHighlight: (highlight) => set({ highlight }),
}));

const fieldJobs = new Map<string, Promise<FormFieldInfo[]>>();
const targetJobs = new Map<string, Promise<FieldTarget[]>>();

/** Read a source's AcroForm fields once (cached). */
export function requestFields(sourceId: string, pdf: PDFDocumentProxy): Promise<FormFieldInfo[]> {
  let job = fieldJobs.get(sourceId);
  if (!job) {
    job = readFormFields(pdf)
      .catch(() => [] as FormFieldInfo[])
      .then((fields) => {
        useFormsStore.setState((s) => ({ fields: { ...s.fields, [sourceId]: fields } }));
        return fields;
      });
    fieldJobs.set(sourceId, job);
  }
  return job;
}

const overlap = (a: Rect, b: Rect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, a.w * a.h) : 0;
};

/** Drop detected targets that sit on top of real form fields. */
export function withoutFieldOverlap(targets: FieldTarget[], fields: FormFieldInfo[], pageIndex: number): FieldTarget[] {
  const rects = fields.filter((f) => f.pageIndex === pageIndex).flatMap((f) => f.widgets.map((w) => w.rect));
  if (rects.length === 0) return targets;
  return targets.filter((t) => !rects.some((r) => overlap(t.rect, r) > 0.5));
}

/** Detect the fillable spots of a page once (cached by source page). */
export function requestTargets(page: PageRef, pdf: PDFDocumentProxy): Promise<FieldTarget[]> {
  const key = pageKey(page);
  let job = targetJobs.get(key);
  if (!job) {
    job = (async () => {
      let found: FieldTarget[] = [];
      try {
        const fields = page.source ? await requestFields(page.source, pdf) : [];
        const pdfPage = await pdf.getPage(page.sourceIndex + 1);
        found = withoutFieldOverlap(await detectTargets(pdfPage), fields, page.sourceIndex);
      } catch {
        found = [];
      }
      useFormsStore.setState((s) => ({ targets: { ...s.targets, [key]: found } }));
      return found;
    })();
    targetJobs.set(key, job);
  }
  return job;
}

/** Targets already detected for a page ([] when not yet). */
export const targetsFor = (page: Pick<PageRef, 'source' | 'sourceIndex'>): FieldTarget[] =>
  useFormsStore.getState().targets[pageKey(page)] ?? [];

/** Forget cached detection (a new document was opened). */
export function resetFormsCache(): void {
  fieldJobs.clear();
  targetJobs.clear();
  useFormsStore.setState({ targets: {}, fields: {} });
}
