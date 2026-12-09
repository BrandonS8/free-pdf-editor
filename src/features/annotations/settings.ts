import { create } from 'zustand';
import type { MarkupKind } from '../../model/types';

/** Persistent options for the annotation tools (localStorage, sanitised on load). */

export const ANNOT_SETTINGS_KEY = 'free-pdf-editor.annotate-settings.v1';

export const MARKUP_PALETTE = ['#ffeb3b', '#8bc34a', '#4fc3f7', '#f48fb1', '#ffb74d', '#d32f2f', '#1976d2', '#000000'] as const;
export const NOTE_PALETTE = ['#ffd933', '#8bc34a', '#4fc3f7', '#f48fb1', '#ffb74d'] as const;

export interface AnnotateSettings {
  author: string;
  markupColors: Record<MarkupKind, string>;
  noteColor: string;
  /** Selected stamp: preset id, `custom-text`, or the id of a saved image stamp. */
  stampId: string;
  stampDate: boolean;
  stampTime: boolean;
  stampUser: boolean;
  /** null = use the stamp's own colour. */
  stampColor: string | null;
  customStampText: string;
}

export const DEFAULT_ANNOTATE: AnnotateSettings = {
  author: 'User',
  markupColors: { highlight: '#ffeb3b', underline: '#d32f2f', strike: '#d32f2f', squiggly: '#d32f2f' },
  noteColor: '#ffd933',
  stampId: 'approved',
  stampDate: true,
  stampTime: false,
  stampUser: false,
  stampColor: null,
  customStampText: 'Reviewed',
};

const HEX = /^#[0-9a-f]{6}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hex = (v: unknown, d: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const str = (v: unknown, d: string, max: number): string => (typeof v === 'string' ? v.slice(0, max) : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

export function sanitizeAnnotate(raw: unknown): AnnotateSettings {
  const d = DEFAULT_ANNOTATE;
  const r = isObj(raw) ? raw : {};
  const mc = isObj(r['markupColors']) ? r['markupColors'] : {};
  return {
    author: str(r['author'], d.author, 80).trim() || d.author,
    markupColors: {
      highlight: hex(mc['highlight'], d.markupColors.highlight),
      underline: hex(mc['underline'], d.markupColors.underline),
      strike: hex(mc['strike'], d.markupColors.strike),
      squiggly: hex(mc['squiggly'], d.markupColors.squiggly),
    },
    noteColor: hex(r['noteColor'], d.noteColor),
    stampId: str(r['stampId'], d.stampId, 80) || d.stampId,
    stampDate: bool(r['stampDate'], d.stampDate),
    stampTime: bool(r['stampTime'], d.stampTime),
    stampUser: bool(r['stampUser'], d.stampUser),
    stampColor: r['stampColor'] === null ? null : typeof r['stampColor'] === 'string' && HEX.test(r['stampColor']) ? r['stampColor'].toLowerCase() : d.stampColor,
    customStampText: str(r['customStampText'], d.customStampText, 60),
  };
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadAnnotateSettings(): AnnotateSettings {
  try {
    const t = storage()?.getItem(ANNOT_SETTINGS_KEY);
    return sanitizeAnnotate(t ? (JSON.parse(t) as unknown) : null);
  } catch {
    return sanitizeAnnotate(null);
  }
}

interface State extends AnnotateSettings {
  set: (p: Partial<AnnotateSettings>) => void;
  setMarkupColor: (kind: MarkupKind, color: string) => void;
}

export const useAnnotateSettings = create<State>()((set) => ({
  ...loadAnnotateSettings(),
  set: (p) => set(p),
  setMarkupColor: (kind, color) => set((s) => ({ markupColors: { ...s.markupColors, [kind]: color } })),
}));

useAnnotateSettings.subscribe((s) => {
  try {
    const { author, markupColors, noteColor, stampId, stampDate, stampTime, stampUser, stampColor, customStampText } = s;
    storage()?.setItem(
      ANNOT_SETTINGS_KEY,
      JSON.stringify({ author, markupColors, noteColor, stampId, stampDate, stampTime, stampUser, stampColor, customStampText }),
    );
  } catch {
    /* storage blocked */
  }
});

export const annotateSettings = (): State => useAnnotateSettings.getState();
