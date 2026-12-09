/**
 * PageEditor: a copy-on-write editing session over one page's content (page streams plus Form
 * XObjects). Edit `ops` of units, then `commit()`. Streams / XObjects that are referenced from more
 * than one place are cloned and re-pointed so other pages are never affected; unshared ones are
 * overwritten in place and replaced content is deleted from the file (so removed data is gone).
 */
import { PDFDict, PDFStream } from '@cantoo/pdf-lib';
import type { PDFContext, PDFDocument, PDFRef } from '@cantoo/pdf-lib';
import { analyzePage } from './interpreter';
import type { PageAnalysis, StreamUnit } from './interpreter';
import { N, asDict, countRefs, lookup, makeStream } from './pdfutil';
import { serialize } from './tokenizer';
import type { Op } from './tokenizer';

export class PageEditor {
  readonly ctx: PDFContext;
  readonly analysis: PageAnalysis;
  private dirty = new Set<string>();
  private counts: Map<string, number> | undefined;
  private uniqueDone = new Set<string>();

  constructor(
    readonly pdfDoc: PDFDocument,
    readonly pageIndex: number,
  ) {
    this.ctx = pdfDoc.context;
    this.analysis = analyzePage(pdfDoc, pageIndex);
  }

  unit(key: string): StreamUnit {
    const u = this.analysis.units.get(key);
    if (!u) throw new Error(`No content stream "${key}"`);
    return u;
  }

  setOps(key: string, ops: Op[]): void {
    this.unit(key).ops = ops;
    this.dirty.add(key);
  }

  markDirty(key: string): void {
    this.dirty.add(key);
  }

  get isDirty(): boolean {
    return this.dirty.size > 0;
  }

  private refCounts(): Map<string, number> {
    this.counts ??= countRefs(this.ctx);
    return this.counts;
  }

  private holderDict(key: string): PDFDict {
    if (key === '') return this.pdfDoc.getPage(this.pageIndex).node;
    const u = this.unit(key);
    const obj = u.ref ? this.ctx.lookup(u.ref) : undefined;
    if (!(obj instanceof PDFStream)) throw new Error('Form XObject vanished');
    return obj.dict;
  }

  /** Give `holder` a private, writable copy of its Resources (and of the sub-dict `sub`). */
  private privateResources(key: string, sub: string): PDFDict {
    const u = this.unit(key);
    const holder = this.holderDict(key);
    const cur = u.resources;
    const res = cur ? cur.clone(this.ctx) : PDFDict.withContext(this.ctx);
    const curSub = asDict(lookup(this.ctx, res.get(N(sub))));
    const subClone = curSub ? curSub.clone(this.ctx) : PDFDict.withContext(this.ctx);
    res.set(N(sub), subClone);
    holder.set(N('Resources'), res);
    u.resources = res;
    return subClone;
  }

  /** Register `ref` in unit `key`'s XObject resources under a fresh name. */
  addXObject(key: string, ref: PDFRef): string {
    this.ensureUnique(key);
    const sub = this.privateResources(key, 'XObject');
    let i = 1;
    while (sub.has(N(`FPEx${i}`))) i++;
    const nm = `FPEx${i}`;
    sub.set(N(nm), ref);
    return nm;
  }

  /** Make sure the unit (and its ancestors) are not shared with anything else. */
  ensureUnique(key: string): void {
    if (key === '' || this.uniqueDone.has(key)) return;
    const u = this.unit(key);
    this.ensureUnique(u.parentKey ?? '');
    this.uniqueDone.add(key);
    const ref = u.ref;
    if (!ref) return;
    const counts = this.refCounts();
    if ((counts.get(ref.tag) ?? 0) <= 1) return;
    const obj = this.ctx.lookup(ref);
    if (!(obj instanceof PDFStream)) return;
    const copy = makeStream(this.ctx, obj.dict, u.bytes);
    const newRef = this.ctx.register(copy);
    counts.set(ref.tag, (counts.get(ref.tag) ?? 1) - 1);
    counts.set(newRef.tag, 1);
    const parent = u.parentKey ?? '';
    const sub = this.privateResources(parent, 'XObject');
    sub.set(N(u.nameInParent ?? ''), newRef);
    u.ref = newRef;
  }

  /** Write all modified units back to the document. */
  commit(): void {
    if (this.dirty.size === 0) return;
    const keys = [...this.dirty].sort((a, b) => a.split('/').length - b.split('/').length);
    // Ensure uniqueness first so reference counts stay meaningful.
    for (const k of keys) this.ensureUnique(k);
    for (const k of keys) {
      const u = this.unit(k);
      const bytes = serialize(u.ops);
      u.bytes = bytes;
      if (k === '') this.writePage(u, bytes);
      else if (u.ref) {
        const old = this.ctx.lookup(u.ref);
        const dict = old instanceof PDFStream ? old.dict : PDFDict.withContext(this.ctx);
        this.ctx.assign(u.ref, makeStream(this.ctx, dict, bytes));
      }
    }
    this.dirty.clear();
  }

  private writePage(u: StreamUnit, bytes: Uint8Array): void {
    const node = this.pdfDoc.getPage(this.pageIndex).node;
    const counts = this.refCounts();
    const dict = PDFDict.withContext(this.ctx);
    const ref = this.ctx.register(makeStream(this.ctx, dict, bytes));
    node.set(N('Contents'), ref);
    for (const old of u.contentRefs ?? []) {
      const n = counts.get(old.tag) ?? 0;
      if (n <= 1) this.ctx.delete(old);
      else counts.set(old.tag, n - 1);
    }
    u.contentRefs = [ref];
  }
}
