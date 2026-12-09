import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFString,
  PDFTextField,
  StandardFonts,
} from '@cantoo/pdf-lib';
import type { PDFDocument, PDFPage } from '@cantoo/pdf-lib';
import type { FormValue } from '../../model/types';

const N = (s: string): PDFName => PDFName.of(s);

/** Remove /P from every widget so copyPages does not drag stray copies of source pages along. */
export function stripWidgetPageRefs(src: PDFDocument): void {
  for (const page of src.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookupMaybe(i, PDFDict);
      if (a && a.get(N('Subtype')) === N('Widget')) a.delete(N('P'));
    }
  }
}

function widgetRefsOf(page: PDFPage): PDFRef[] {
  const out: PDFRef[] = [];
  const annots = page.node.Annots();
  if (!annots) return out;
  for (let i = 0; i < annots.size(); i++) {
    const ref = annots.get(i);
    if (!(ref instanceof PDFRef)) continue;
    const d = page.doc.context.lookupMaybe(ref, PDFDict);
    if (d && d.get(N('Subtype')) === N('Widget')) out.push(ref);
  }
  return out;
}

/**
 * After copying pages into a fresh document the widgets are present but the catalog has no
 * /AcroForm. Rebuild a minimal AcroForm from the widgets on the kept pages: collect their
 * top-level fields, prune /Kids that live on dropped pages, restore /P, and give the form a
 * default Helvetica resource. Field values and appearances are preserved; document-level
 * scripts, calculation order and XFA data are not.
 */
export async function rebuildAcroForm(out: PDFDocument): Promise<number> {
  const ctx = out.context;
  const pages = out.getPages();
  const keptWidgets = new Set<string>();
  const roots = new Map<string, PDFRef>();

  const topOf = (ref: PDFRef): PDFRef => {
    let cur = ref;
    for (let guard = 0; guard < 32; guard++) {
      const d = ctx.lookupMaybe(cur, PDFDict);
      const parent = d?.get(N('Parent'));
      if (parent instanceof PDFRef) cur = parent;
      else break;
    }
    return cur;
  };

  for (const page of pages) {
    for (const w of widgetRefsOf(page)) {
      keptWidgets.add(w.toString());
      const d = ctx.lookup(w, PDFDict);
      d.set(N('P'), page.ref);
      const top = topOf(w);
      roots.set(top.toString(), top);
    }
  }
  if (roots.size === 0) return 0;

  // Prune kids that are widgets on dropped pages. Returns true when the node is still useful.
  const prune = (ref: PDFRef): boolean => {
    const d = ctx.lookupMaybe(ref, PDFDict);
    if (!d) return false;
    const kids = d.lookupMaybe(N('Kids'), PDFArray);
    if (!kids) return d.get(N('Subtype')) !== N('Widget') || keptWidgets.has(ref.toString());
    for (let i = kids.size() - 1; i >= 0; i--) {
      const k = kids.get(i);
      if (!(k instanceof PDFRef) || !prune(k)) kids.remove(i);
    }
    return kids.size() > 0;
  };
  const fields = ctx.obj([]);
  for (const r of roots.values()) if (prune(r)) fields.push(r);

  const helv = await out.embedFont(StandardFonts.Helvetica);
  const acro = ctx.obj({
    Fields: fields,
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    DR: { Font: { Helv: helv.ref } },
  });
  out.catalog.set(N('AcroForm'), ctx.register(acro));
  return fields.size();
}

/** Apply `values` to the form by field name. Unknown names / mismatched types add a warning. */
export async function applyFormValues(
  pdfDoc: PDFDocument,
  values: Record<string, FormValue>,
  flatten: boolean,
  warnings: string[],
): Promise<void> {
  const names = Object.keys(values);
  const hasForm = pdfDoc.catalog.has(N('AcroForm'));
  if (!hasForm && names.length === 0) return;
  const form = pdfDoc.getForm();
  for (const name of names) {
    const v = values[name]!;
    try {
      const field = form.getFieldMaybe(name);
      if (!field) {
        warnings.push(`Form field "${name}" was not found in the document.`);
        continue;
      }
      if (field instanceof PDFTextField) {
        field.setText(Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : '') : v);
      } else if (field instanceof PDFCheckBox) {
        const on = typeof v === 'boolean' ? v : Array.isArray(v) ? v.length > 0 : !/^(|off|false|0|no)$/i.test(v);
        if (on) field.check();
        else field.uncheck();
      } else if (field instanceof PDFRadioGroup) {
        const opt = Array.isArray(v) ? v[0] : v;
        if (typeof opt === 'string' && opt !== '' && opt !== 'Off') field.select(opt);
        else field.clear();
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        const sel = Array.isArray(v) ? v : typeof v === 'string' && v !== '' ? [v] : [];
        if (sel.length === 0) field.clear();
        else if (field instanceof PDFDropdown) {
          // allow values outside the option list for editable combos
          const have = new Set(field.getOptions());
          for (const s of sel) if (!have.has(s)) field.addOptions(s);
          field.select(sel.length === 1 ? sel[0]! : sel);
        } else field.select(sel);
      } else {
        warnings.push(`Form field "${name}" has an unsupported type; its value was not applied.`);
      }
    } catch (e) {
      warnings.push(`Could not set form field "${name}": ${(e as Error).message}`);
    }
  }
  try {
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    form.updateFieldAppearances(font);
  } catch (e) {
    warnings.push(`Could not refresh form appearances: ${(e as Error).message}`);
  }
  if (flatten) {
    try {
      form.flatten({ updateFieldAppearances: false });
    } catch (e) {
      warnings.push(`Could not flatten form fields: ${(e as Error).message}`);
    }
  }
}
