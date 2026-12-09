/**
 * Export pipeline: DocState -> PDF bytes. Pure TS (no DOM); runs in the browser and in node.
 *
 * Page assembly
 * - Single source, all pages kept in original order, no blank pages: the loaded source
 *   document is modified in place, which keeps AcroForm, outlines, named destinations, etc.
 * - Anything else (reorder / delete / merge / blank pages): a new document is built with
 *   copyPages. Page content, annotations and widgets are copied. LIMITATIONS in this mode:
 *   outlines/bookmarks, named destinations, document-level JavaScript and XFA are dropped,
 *   and AcroForm is rebuilt from the widgets on the kept pages (see `rebuildAcroForm`);
 *   two fields with the same name coming from different sources are not merged.
 *   Duplicating a page duplicates its form fields (same names).
 *
 * Objects
 * - flatten:true  -> everything is painted into page content (as form XObjects).
 * - flatten:false -> ink, shapes, markup, notes and text-less stamps become real annotations
 *   with generated /AP streams (identical to the flattened rendering). Text boxes, images,
 *   signatures, whiteout and redaction boxes are always painted into the page. Links are
 *   always annotations.
 * - embedState (use with flatten:false) -> our annotations also carry /NM (object id) and
 *   /FPE_Obj (the object as JSON), and a `free-pdf-editor-state.json` attachment holds all
 *   objects. On reopen `extractEditorAnnotations` strips our annotations and returns the
 *   objects so they become editable again; painted-only types are not recoverable.
 *
 * Coordinates: model is y-down from the top-left of the unrotated CropBox (else MediaBox);
 * objects rotate about their box centre; /Rotate is applied by viewers so drawing happens
 * in unrotated space. See `Frame`.
 */
import { EncryptedPDFError, PDFDict, PDFDocument, PDFName, PDFRef, degrees, drawObject, popGraphicsState, pushGraphicsState } from '@cantoo/pdf-lib';
import type { PDFImage, PDFPage } from '@cantoo/pdf-lib';
import { toPdfColor } from '../color';
import { applyTextEdits } from '../content';
import type { FallbackDraw, ImageProcessor } from '../content';
import { FontManager } from '../fonts';
import type { FontKey, FontResolver } from '../fonts';
import type { DocState, EditorObject, PageRef, SourceId, TextEditObject } from '../../model/types';
import { compareZ } from '../../model/order';
import { Frame } from './appearance';
import type { Appearance } from './appearance';
import {
  fontKeysFor,
  imageAppearance,
  imageUrlFor,
  inkAppearance,
  markupAppearance,
  noteAppearance,
  redactAppearance,
  shapeAppearance,
  signatureInk,
  signatureVectorAppearance,
  stampAppearance,
  textAppearance,
  whiteoutAppearance,
} from './appearances';
import type { BuildCtx } from './appearances';
import { buildAnnotation, buildLink, buildReplies, hasAnnotationForm } from './annots';
import type { AnnotCtx } from './annots';
import { applyFormValues, rebuildAcroForm, stripWidgetPageRefs } from './forms';
import { applyOcrLayers } from '../../features/ocr/exportOcr';
import { applyPageBoxes } from './pageBoxes';
import { applyPageStamps, docBaseName } from './pageStamps';
import { applyRedactions, removeRedactionResidue } from './redact';
import type { RedactionRegion } from './redact';
import { STATE_FILENAME } from './state';
import type { EmbeddedState } from './state';

export type { FontResolver } from '../fonts';
export { extractEditorAnnotations, readEmbeddedState, stripEditorAnnotations, STATE_FILENAME } from './state';
export type { EmbeddedState, ExtractedObject } from './state';
export { applyRedactions, removeRedactionResidue } from './redact';
export type { RedactionRegion } from './redact';

export interface ExportOptions {
  flatten: boolean;
  embedState: boolean;
  fontResolver?: FontResolver;
  /** Re-encodes images the content engine cannot redact itself (browser: `createCanvasImageProcessor`). */
  imageProcessor?: ImageProcessor;
  /** Name used by the `{filename}` stamp token (default: the first source's name). */
  fileName?: string;
  /** Also crop the MediaBox (not just the CropBox) of cropped pages. */
  cropMediaBox?: boolean;
  /** Password-protect the output (AES-256). Applied last, just before saving. */
  encryption?: ExportEncryption;
  /** Drop hidden metadata: every /Info entry except Producer, and the XMP /Metadata stream. */
  stripMetadata?: boolean;
}

export interface ExportPermissions {
  /** 'none' blocks printing entirely. */
  printing: 'none' | 'lowResolution' | 'highResolution';
  modifying: boolean;
  copying: boolean;
  annotating: boolean;
  fillingForms: boolean;
  contentAccessibility: boolean;
  documentAssembly: boolean;
}

export interface ExportEncryption {
  /** Needed to open the file. Omit to set only an owner password (permissions only). */
  userPassword?: string;
  ownerPassword: string;
  permissions: ExportPermissions;
}

export interface ExportResult {
  bytes: Uint8Array;
  /** Non-fatal problems (unsupported characters, missing fields, skipped items). */
  warnings: string[];
  /** Neutral notes about things done on purpose (for example data removed because of redactions). */
  infos: string[];
  /**
   * 1-based numbers of pages where redaction threw: the black box hides the content visually but
   * the underlying text/images may still be in the file. Callers must confirm before saving.
   */
  redactionFailedPages: number[];
}

function stripDocumentMetadata(pdf: PDFDocument): void {
  const ctx = pdf.context;
  const infoRef = ctx.trailerInfo.Info;
  const info = infoRef ? ctx.lookup(infoRef) : undefined;
  if (info instanceof PDFDict) {
    for (const key of info.keys()) {
      if (key.decodeText() !== 'Producer') info.delete(key);
    }
  }
  const meta = pdf.catalog.get(PDFName.of('Metadata'));
  if (meta instanceof PDFRef) ctx.delete(meta);
  pdf.catalog.delete(PDFName.of('Metadata'));
}

/** Axis-aligned bounds of an object's box after rotation about its centre (model coordinates). */
function objectBounds(o: EditorObject): { x: number; y: number; w: number; h: number } {
  const a = ((o.rotation || 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const w = o.w * c + o.h * s;
  const h = o.w * s + o.h * c;
  return { x: o.x + o.w / 2 - w / 2, y: o.y + o.h / 2 - h / 2, w, h };
}

const overlaps = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function decodeDataUrl(url: string): { bytes: Uint8Array; kind: 'png' | 'jpg' | null } | null {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url);
  if (!m) return null;
  let bytes: Uint8Array;
  try {
    if (m[2]) {
      const bin = atob(m[3] ?? '');
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else bytes = new TextEncoder().encode(decodeURIComponent(m[3] ?? ''));
  } catch {
    return null;
  }
  const kind =
    bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpg' : null;
  return { bytes, kind };
}

/**
 * Load a source. Decrypted documents keep debris from the old trailer / Encrypt dictionary in
 * their object table, which makes the re-saved file look encrypted again; scrub it.
 */
async function loadSource(bytes: Uint8Array, password: string | undefined): Promise<PDFDocument> {
  const opts = { ignoreEncryption: false, updateMetadata: false };
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(bytes, { ...opts, password });
  } catch (e) {
    // Documents encrypted with an empty user password open without asking for one.
    if (password !== undefined || !(e instanceof EncryptedPDFError)) throw e;
    pdf = await PDFDocument.load(bytes, { ...opts, password: '' });
  }
  const ctx = pdf.context;
  const name = (n: string): PDFName => PDFName.of(n);
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const strayTrailer = obj.has(name('Root')) && obj.has(name('Size'));
    const encryptDict = obj.get(name('Filter')) === name('Standard') && obj.has(name('O')) && obj.has(name('U'));
    if (strayTrailer || encryptDict) ctx.delete(ref);
  }
  return pdf;
}

async function loadSources(doc: DocState, warnings: string[]): Promise<Map<SourceId, PDFDocument>> {
  const loaded = new Map<SourceId, PDFDocument>();
  for (const page of doc.pages) {
    const id = page.source;
    if (!id || loaded.has(id)) continue;
    const src = doc.sources[id];
    if (!src) {
      warnings.push(`Source "${id}" is missing; its pages were exported blank.`);
      continue;
    }
    try {
      loaded.set(id, await loadSource(src.bytes, src.password));
    } catch (e) {
      const err = new Error(`Could not open "${src.name}": ${(e as Error).message}`);
      (err as { cause?: unknown }).cause = e;
      throw err;
    }
  }
  return loaded;
}

/** Create the output document and its pages (index-aligned with doc.pages). */
async function assemblePages(
  doc: DocState,
  loaded: Map<SourceId, PDFDocument>,
): Promise<{ out: PDFDocument; pages: PDFPage[]; rebuilt: boolean }> {
  const ids = new Set(doc.pages.map((p) => p.source).filter((s): s is string => !!s));
  const onlyId = ids.size === 1 ? [...ids][0]! : null;
  const only = onlyId ? loaded.get(onlyId) : undefined;
  const inPlace =
    !!only &&
    doc.pages.length === only.getPageCount() &&
    doc.pages.every((p, i) => p.source === onlyId && p.sourceIndex === i);
  if (inPlace && only) return { out: only, pages: only.getPages(), rebuilt: false };

  const out = await PDFDocument.create();
  for (const src of loaded.values()) stripWidgetPageRefs(src);
  // Copy each source's pages in a single call so shared resources/fields are copied once.
  const copied = new Map<string, PDFPage>();
  const bySource = new Map<SourceId, number[]>();
  for (const p of doc.pages) {
    if (p.source && loaded.has(p.source)) {
      const list = bySource.get(p.source) ?? [];
      if (!list.includes(p.sourceIndex)) list.push(p.sourceIndex);
      bySource.set(p.source, list);
    }
  }
  for (const [id, idx] of bySource) {
    const pages = await out.copyPages(loaded.get(id)!, idx);
    idx.forEach((i, k) => copied.set(`${id}:${i}`, pages[k]!));
  }
  const used = new Set<string>();
  const pages: PDFPage[] = [];
  for (const p of doc.pages) {
    const key = `${p.source}:${p.sourceIndex}`;
    const src = p.source ? loaded.get(p.source) : undefined;
    if (src) {
      let page = copied.get(key);
      if (!page || used.has(key)) page = (await out.copyPages(src, [p.sourceIndex]))[0]!;
      used.add(key);
      pages.push(out.addPage(page));
    } else {
      pages.push(out.addPage([p.width, p.height]));
    }
  }
  await rebuildAcroForm(out);
  return { out, pages, rebuilt: true };
}

/** Wrap existing page content in q/Q so our drawing starts from a clean graphics state. */
function isolateContent(pdfDoc: PDFDocument, page: PDFPage): void {
  page.node.normalize();
  const ctx = pdfDoc.context;
  const start = ctx.register(ctx.contentStream([pushGraphicsState()]));
  const end = ctx.register(ctx.contentStream([popGraphicsState()]));
  page.node.wrapContentStreams(start, end);
}

function paintForm(page: PDFPage, ref: PDFRef): void {
  const name = page.node.newXObject('FPE', ref);
  page.pushOperators(pushGraphicsState(), drawObject(name), popGraphicsState());
}

const clip = (t: string): string => (t.length > 40 ? `${t.slice(0, 37)}...` : t);

/** True when the user changed the look (font, size, weight, colour) of the edited text. */
function restyledEdit(o: TextEditObject): boolean {
  const b = o.baseStyle;
  if (!b) return false;
  return (
    b.fontFamily !== o.fontFamily ||
    Math.abs(b.fontSize - o.fontSize) > 0.5 ||
    b.bold !== o.bold ||
    b.italic !== o.italic ||
    b.color.toLowerCase() !== o.color.toLowerCase()
  );
}

function fallbackWarning(o: TextEditObject, reason: string, missing: string[] | undefined, pageIndex: number): string {
  const why =
    reason === 'restyled'
      ? 'because its font, size or colour was changed'
      : missing?.length
        ? `because the original font cannot draw ${missing.slice(0, 6).map((c) => `"${c}"`).join(' ')}`
        : 'because the original font cannot draw the new text';
  return `Page ${pageIndex + 1}: "${clip(o.replacement)}" is drawn with a substitute font ${why}, so it may look slightly different from the surrounding text.`;
}

/**
 * Edits of existing text. Must run before anything is appended to the page content, because the
 * run references are op indices into the original content. Returns replacement text that has to be
 * drawn (glyphs missing from the original font, or restyled text), keyed by object id.
 */
function applyTextEditObjects(
  out: PDFDocument,
  doc: DocState,
  objectsByPage: Map<string, EditorObject[]>,
  warnings: string[],
): Map<string, FallbackDraw> {
  const draws = new Map<string, FallbackDraw>();
  doc.pages.forEach((pageRef, pageIndex) => {
    const edits = (objectsByPage.get(pageRef.id) ?? []).filter(
      (o): o is TextEditObject => o.type === 'textEdit' && (o.replacement !== o.original || restyledEdit(o)),
    );
    if (edits.length === 0) return;
    try {
      const outcomes = applyTextEdits(
        out,
        pageIndex,
        edits.map((o) => ({
          selector: { streamKey: o.runRef.streamKey, opStart: o.runRef.opStart, opEnd: o.runRef.opEnd },
          newText: o.replacement,
          style: { fontSize: o.fontSize, bold: o.bold, italic: o.italic, forceDraw: restyledEdit(o) },
        })),
      );
      outcomes.forEach((res, i) => {
        const o = edits[i]!;
        if (res.status === 'fallback') {
          draws.set(o.id, res.draw);
          warnings.push(fallbackWarning(o, res.reason, res.missing, pageIndex));
        } else if (res.status === 'failed') {
          warnings.push(`Page ${pageIndex + 1}: could not edit the text "${clip(o.original)}" (${res.reason}); it was left unchanged.`);
        }
      });
    } catch (e) {
      warnings.push(`Text edits on page ${pageIndex + 1} were not applied: ${(e as Error).message}`);
    }
  });
  return draws;
}

const ANNOT_TYPES_FLATTEN_ALWAYS = new Set(['text', 'image', 'signature', 'whiteout', 'redact']);

/** Draw replacement text where the original run was (it has been removed from the content). */
function drawReplacementText(
  page: PDFPage,
  o: TextEditObject,
  d: FallbackDraw,
  fonts: FontManager,
  origin: { x: number; top: number },
): void {
  const font = fonts.get(o.fontFamily, o.bold, o.italic);
  // The user may have moved the object: offset from where the run originally was (model coords).
  const modelX = d.bbox.x - origin.x;
  const modelY = origin.top - (d.bbox.y + d.bbox.h);
  const { color, alpha } = toPdfColor(o.color);
  const size = o.fontSize > 0 ? o.fontSize : d.fontSize;
  const lines = d.text.split(/\r?\n/);
  lines.forEach((line, i) => {
    page.drawText(fonts.sanitize(font, line), {
      x: d.x + (o.x - modelX),
      y: d.y - (o.y - modelY) - i * size * 1.2,
      size,
      font,
      color,
      opacity: alpha * o.opacity,
      rotate: degrees((d.angle * 180) / Math.PI),
    });
  });
}

export async function exportPdf(doc: DocState, opts: ExportOptions): Promise<ExportResult> {
  const warnings: string[] = [];
  const infos: string[] = [];
  const hasRedact = Object.values(doc.objects).some((o) => o.type === 'redact');
  // Redaction: the editable state JSON and /FPE_Obj copies would contain the redacted data.
  const embedState = opts.embedState && !hasRedact;
  if (opts.embedState && hasRedact) {
    infos.push(
      'Editable state was not embedded because this document contains redactions (it would still contain the redacted content). Re-opening this file will not restore your editable annotations.',
    );
  }
  const stripMetadata = !!opts.stripMetadata || hasRedact;
  const loaded = await loadSources(doc, warnings);
  const { out, pages: outPages } = await assemblePages(doc, loaded);

  const objectsByPage = new Map<string, EditorObject[]>();
  for (const o of Object.values(doc.objects)) {
    const list = objectsByPage.get(o.pageId) ?? [];
    list.push(o);
    objectsByPage.set(o.pageId, list);
  }
  // Existing-text edits first: their op indices refer to the untouched source content.
  const textDraws = applyTextEditObjects(out, doc, objectsByPage, warnings);

  // Forms first (so flattening them happens before we add our own annotations).
  await applyFormValues(out, doc.formValues, opts.flatten, warnings);

  // True redaction (after form flattening so flattened values are removed too, before our own
  // objects are drawn so the redaction boxes stay).
  const regions: RedactionRegion[] = [];
  doc.pages.forEach((pageRef, pageIndex) => {
    const cb = outPages[pageIndex]!.getCropBox();
    for (const o of objectsByPage.get(pageRef.id) ?? []) {
      if (o.type === 'redact') regions.push({ pageIndex, x: cb.x + o.x, y: cb.y + cb.height - o.y - o.h, width: o.w, height: o.h });
    }
  });
  const redactionFailedPages: number[] = [];
  for (const w of await applyRedactions(out, regions, { imageProcessor: opts.imageProcessor, failedPages: redactionFailedPages })) {
    warnings.push(w);
  }
  if (hasRedact) {
    removeRedactionResidue(out);
    infos.push('Because of the redactions, bookmarks, document metadata and tags (accessibility structure) were removed from this file.');
  }

  // Pre-embed fonts and images (async work) so drawing is synchronous.
  const fonts = new FontManager(out, opts.fontResolver, warnings);
  const fontKeys: FontKey[] = [];
  const imageUrls = new Set<string>();
  for (const p of doc.pages) {
    for (const o of objectsByPage.get(p.id) ?? []) {
      fontKeys.push(...fontKeysFor(o));
      if (o.type === 'textEdit' && textDraws.has(o.id)) fontKeys.push({ family: o.fontFamily, bold: o.bold, italic: o.italic });
      const u = imageUrlFor(o);
      if (u) imageUrls.add(u);
    }
  }
  await fonts.prepare(fontKeys);
  const images = new Map<string, PDFImage>();
  for (const url of imageUrls) {
    const d = decodeDataUrl(url);
    try {
      if (!d || !d.kind) throw new Error('unsupported image format (PNG or JPEG required)');
      images.set(url, d.kind === 'png' ? await out.embedPng(d.bytes) : await out.embedJpg(d.bytes));
    } catch (e) {
      warnings.push(`An image could not be embedded: ${(e as Error).message}`);
    }
  }
  const bctx: BuildCtx = { fonts, images, warnings };

  const pageRefs = outPages.map((p) => p.ref);

  doc.pages.forEach((pageRef: PageRef, pageIndex) => {
    const page = outPages[pageIndex]!;
    page.setRotation(degrees(pageRef.rotation));
    const all = (objectsByPage.get(pageRef.id) ?? []).slice().sort(compareZ);
    // Anything overlapping a redaction is dropped (clipping would still leave extractable text),
    // and the redaction boxes are painted last so they end up on top.
    const redactBoxes = all.filter((o) => o.type === 'redact');
    const objs: EditorObject[] = [];
    for (const o of all) {
      if (o.type !== 'redact' && redactBoxes.some((r) => overlaps(objectBounds(o), objectBounds(r)))) {
        warnings.push(
          `Page ${pageIndex + 1}: a ${o.type} object overlaps a redaction and was not exported, so nothing can be read from beneath the redaction box.`,
        );
        continue;
      }
      if (o.type !== 'redact') objs.push(o);
    }
    objs.push(...redactBoxes);
    if (objs.length === 0) return;
    const cb = page.getCropBox();
    const originX = cb.x;
    const top = cb.y + cb.height;
    let isolated = false;
    const isolate = (): void => {
      if (!isolated) {
        isolateContent(out, page);
        isolated = true;
      }
    };
    const actx: AnnotCtx = { pdfDoc: out, frame: undefined as never, embedState };

    for (const o of objs) {
      if (o.type === 'textEdit') {
        const draw = textDraws.get(o.id);
        if (draw) {
          isolate();
          drawReplacementText(page, o, draw, fonts, { x: originX, top });
        }
        continue;
      }
      const frame = new Frame(o, originX, top, o.type === 'link');
      const annotCtx: AnnotCtx = { ...actx, frame };

      if (o.type === 'link') {
        const d = buildLink(annotCtx, o, pageRefs, warnings);
        if (d) page.node.addAnnot(out.context.register(d));
        continue;
      }

      let ap: Appearance | null = null;
      switch (o.type) {
        case 'ink':
          ap = inkAppearance(o.points, o.color, o.width, o.mode, o.opacity, frame);
          break;
        case 'shape':
          ap = shapeAppearance(o, frame);
          break;
        case 'markup':
          ap = markupAppearance(o, frame);
          break;
        case 'note':
          ap = noteAppearance(o, frame);
          break;
        case 'whiteout':
          ap = whiteoutAppearance(o);
          break;
        case 'redact':
          ap = redactAppearance(o, bctx);
          break;
        case 'text':
          ap = textAppearance(o, bctx);
          break;
        case 'image': {
          const img = images.get(o.dataUrl);
          if (img) ap = imageAppearance(o.w, o.h, o.opacity, img);
          break;
        }
        case 'signature': {
          const ink = signatureInk(o);
          if (ink) ap = inkAppearance(ink, o.color, 2.5, 'pen', o.opacity, frame);
          else if (o.svgPath && o.viewBox) ap = signatureVectorAppearance(o);
          else {
            const img = o.dataUrl ? images.get(o.dataUrl) : undefined;
            if (img) ap = imageAppearance(o.w, o.h, o.opacity, img);
          }
          break;
        }
        case 'stamp': {
          const img = o.dataUrl ? images.get(o.dataUrl) : undefined;
          ap = img ? imageAppearance(o.w, o.h, o.opacity, img) : o.dataUrl ? null : stampAppearance(o, bctx);
          break;
        }
      }
      if (!ap || ap.isEmpty) continue;
      const built = ap.finish(out, frame);

      const asAnnot =
        !opts.flatten && hasAnnotationForm(o) && !ANNOT_TYPES_FLATTEN_ALWAYS.has(o.type) && !pageRef.resize;
      if (asAnnot) {
        const dict = buildAnnotation(annotCtx, o, built);
        if (dict) {
          const ref = out.context.register(dict);
          page.node.addAnnot(ref);
          if (o.type === 'note' || o.type === 'markup') {
            for (const r of buildReplies(annotCtx, o, ref, built.bbox)) page.node.addAnnot(out.context.register(r));
          }
          continue;
        }
      }
      isolate();
      paintForm(page, built.ref);
    }
  });

  // OCR text (invisible) after the objects, before crop/resize so it is scaled with the page.
  await applyOcrLayers(out, doc, outPages, warnings);

  // Page-level geometry (crop / resize) and stamps (headers, footers, Bates, watermarks).
  await applyPageBoxes(out, doc.pages, outPages, warnings, {
    cropMediaBox: opts.cropMediaBox,
    embedState,
    pageHasObjects: (id) => (objectsByPage.get(id)?.length ?? 0) > 0,
  });
  await applyPageStamps(out, doc, outPages, { fileName: opts.fileName ?? docBaseName(doc) }, warnings);

  // Metadata. Strip first so fields the user typed (doc.metadata) survive the strip.
  if (stripMetadata) stripDocumentMetadata(out);
  const md = doc.metadata;
  if (md.title !== undefined) out.setTitle(md.title);
  if (md.author !== undefined) out.setAuthor(md.author);
  if (md.subject !== undefined) out.setSubject(md.subject);
  if (md.keywords !== undefined) {
    out.setKeywords(
      md.keywords
        .split(/[,;]/)
        .map((k) => k.trim())
        .filter(Boolean),
    );
  }
  out.setProducer('Free PDF Editor');
  if (!stripMetadata) out.setModificationDate(new Date());

  if (out.getAttachments().some((a) => a.name === STATE_FILENAME)) out.detach(STATE_FILENAME);
  if (embedState) {
    const state: EmbeddedState = {
      version: 1,
      pages: doc.pages.map((p, index) => ({ index, objects: objectsByPage.get(p.id) ?? [] })),
      formValues: doc.formValues,
    };
    await out.attach(new TextEncoder().encode(JSON.stringify(state)), STATE_FILENAME, {
      mimeType: 'application/json',
      description: 'Free PDF Editor editable state',
      creationDate: new Date(),
      modificationDate: new Date(),
    });
  }

  if (opts.encryption) {
    const e = opts.encryption;
    const p = e.permissions;
    out.encrypt({
      userPassword: e.userPassword,
      ownerPassword: e.ownerPassword,
      algorithm: 'AES-256',
      permissions: {
        printing: p.printing === 'none' ? false : p.printing,
        modifying: p.modifying,
        copying: p.copying,
        annotating: p.annotating,
        fillingForms: p.fillingForms,
        contentAccessibility: p.contentAccessibility,
        documentAssembly: p.documentAssembly,
      },
    });
  }

  const bytes = await out.save();
  return { bytes, warnings, infos, redactionFailedPages };
}
