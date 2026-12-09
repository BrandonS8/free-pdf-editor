/**
 * Run measurement for the shared layout. Both the exporter and the on-screen renderer measure
 * with pdf-lib font objects (standard-14 metrics or fontkit advance widths), so a line breaks
 * at the same place on screen as in the exported PDF.
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import { create } from 'zustand';
import { FontManager } from '../fonts';
import type { FontKey, FontResolver } from '../fonts';
import type { TextRun } from '../../model/types';
import type { RunMeasurer } from './layout';

/** Measurer backed by a FontManager whose fonts were `prepare`d. */
export function fontManagerMeasurer(fonts: FontManager): RunMeasurer {
  return (run, text, size) => {
    if (!fonts.has(run.fontFamily, run.bold, run.italic)) {
      // Not loaded yet (screen only): rough estimate until `ensure` completes.
      return { text, width: [...text].length * size * 0.52 };
    }
    const font = fonts.get(run.fontFamily, run.bold, run.italic);
    const clean = fonts.sanitize(font, text);
    return { text: clean, width: font.widthOfTextAtSize(clean, size) };
  };
}

export const fontKeysOfRuns = (runs: readonly TextRun[]): FontKey[] =>
  runs.map((r) => ({ family: r.fontFamily, bold: r.bold, italic: r.italic }));

/** Bumped when fonts finish loading into the screen metrics, so views re-layout. */
export const useMetricsVersion = create<{ version: number }>()(() => ({ version: 0 }));

/**
 * Screen-side metrics: a scratch PDFDocument holding the same fonts the export would embed.
 * Never saved; it exists only to read advance widths and character sets.
 */
export class ScreenMetrics {
  private mgr: FontManager | null = null;
  private init: Promise<FontManager> | null = null;
  private pending = new Map<string, Promise<void>>();
  readonly warnings: string[] = [];

  constructor(private resolver: FontResolver | undefined) {}

  private manager(): Promise<FontManager> {
    this.init ??= PDFDocument.create().then((doc) => {
      this.mgr = new FontManager(doc, this.resolver, this.warnings);
      return this.mgr;
    });
    return this.init;
  }

  /** True when every style is loaded (so `measurer()` is exact for them). */
  hasAll(keys: FontKey[]): boolean {
    const m = this.mgr;
    return !!m && keys.every((k) => m.has(k.family, k.bold, k.italic));
  }

  /** Load the fonts for `keys`. Bumps `useMetricsVersion` when something new loaded. */
  async ensure(keys: FontKey[]): Promise<void> {
    const todo = keys.filter((k) => !this.hasAll([k]));
    if (todo.length === 0) return;
    const m = await this.manager();
    await Promise.all(
      todo.map((k) => {
        const id = `${k.family.toLowerCase()}|${k.bold}|${k.italic}`;
        let p = this.pending.get(id);
        if (!p) {
          p = m.prepare([k]).finally(() => this.pending.delete(id));
          this.pending.set(id, p);
        }
        return p;
      }),
    );
    useMetricsVersion.setState((s) => ({ version: s.version + 1 }));
  }

  measurer(): RunMeasurer {
    return (run, text, size) => {
      const m = this.mgr;
      if (!m) return { text, width: [...text].length * size * 0.52 };
      return fontManagerMeasurer(m)(run, text, size);
    };
  }

  /** Code points the prepared style can encode; null when not loaded. */
  charset(family: string, bold: boolean, italic: boolean): Set<number> | null {
    const m = this.mgr;
    if (!m || !m.has(family, bold, italic)) return null;
    return m.charset(m.get(family, bold, italic));
  }
}

let screen: ScreenMetrics | undefined;
let screenResolver: FontResolver | undefined;

/** Provide the resolver the screen metrics use (the app sets this once at start-up). */
export function configureScreenMetrics(resolver: FontResolver): void {
  screenResolver = resolver;
  screen = undefined;
}

export function screenMetrics(): ScreenMetrics {
  screen ??= new ScreenMetrics(screenResolver);
  return screen;
}
