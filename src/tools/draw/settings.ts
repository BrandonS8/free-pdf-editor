import { create } from 'zustand';

/**
 * Persistent tool settings for the drawing tools (pen, highlighter, eraser, shapes).
 * Stored in localStorage (every access is wrapped in try/catch: private mode, blocked storage,
 * SSR and jsdom may all throw or lack it) and sanitised on load so a bad blob can never break
 * the editor.
 */

export const SETTINGS_KEY = 'free-pdf-editor.draw-settings.v1';

export type DashStyle = 'solid' | 'dashed' | 'dotted';
export type EraserMode = 'object' | 'stroke';
export type Arrowhead = 'end' | 'both';

export interface InkSettings {
  color: string;
  width: number;
  opacity: number;
}

export interface ShapeSettings {
  stroke: string;
  /** null = no fill. */
  fill: string | null;
  strokeWidth: number;
  opacity: number;
  dash: DashStyle;
  /** 0 = square corners (rect tool then makes a plain `rect`), > 0 makes a `roundRect`. */
  cornerRadius: number;
  /** Heads for the arrow tool. */
  arrowhead: Arrowhead;
  /** Polygon tool: closed polygon (true) or open polyline (false). */
  polygonClosed: boolean;
}

export interface DrawSettings {
  pen: InkSettings;
  highlighter: InkSettings;
  shape: ShapeSettings;
  eraser: { mode: EraserMode; /** Screen px (diameter). */ size: number };
  /** Merge pen strokes started within `mergeMs` of the previous one into one object. */
  mergeStrokes: boolean;
  mergeMs: number;
  /** 0..1 input smoothing applied to captured points. */
  smoothing: number;
  /** Once a stylus has been seen, touch pans instead of drawing. */
  palmRejection: boolean;
  /** Keep shape tools active after creating an object. */
  sticky: boolean;
  recentColors: string[];
}

export const MAX_RECENT_COLORS = 8;

export const DEFAULT_SETTINGS: DrawSettings = {
  pen: { color: '#000000', width: 2, opacity: 1 },
  highlighter: { color: '#ffe600', width: 14, opacity: 0.4 },
  shape: {
    stroke: '#d32f2f',
    fill: null,
    strokeWidth: 2,
    opacity: 1,
    dash: 'solid',
    cornerRadius: 0,
    arrowhead: 'end',
    polygonClosed: true,
  },
  eraser: { mode: 'object', size: 18 },
  mergeStrokes: true,
  mergeMs: 1500,
  smoothing: 0.5,
  palmRejection: true,
  sticky: false,
  recentColors: [],
};

// ---- sanitising -------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, def: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
}

const HEX = /^#[0-9a-f]{6}$/i;
function color(v: unknown, def: string): string {
  return typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : def;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], def: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : def;
}

const bool = (v: unknown, def: boolean): boolean => (typeof v === 'boolean' ? v : def);

function ink(v: unknown, def: InkSettings, minW: number, maxW: number): InkSettings {
  const o = isObj(v) ? v : {};
  return {
    color: color(o['color'], def.color),
    width: num(o['width'], def.width, minW, maxW),
    opacity: num(o['opacity'], def.opacity, 0.05, 1),
  };
}

/** Merge an untrusted blob over the defaults, clamping/validating every field. */
export function sanitizeSettings(raw: unknown): DrawSettings {
  const d = DEFAULT_SETTINGS;
  const r = isObj(raw) ? raw : {};
  const s = isObj(r['shape']) ? r['shape'] : {};
  const e = isObj(r['eraser']) ? r['eraser'] : {};
  const recent = Array.isArray(r['recentColors'])
    ? r['recentColors'].filter((c): c is string => typeof c === 'string' && HEX.test(c)).map((c) => c.toLowerCase())
    : [];
  return {
    pen: ink(r['pen'], d.pen, 0.25, 60),
    highlighter: ink(r['highlighter'], d.highlighter, 1, 80),
    shape: {
      stroke: color(s['stroke'], d.shape.stroke),
      fill: s['fill'] === null ? null : s['fill'] === undefined ? d.shape.fill : color(s['fill'], d.shape.fill ?? '#ffffff'),
      strokeWidth: num(s['strokeWidth'], d.shape.strokeWidth, 0, 60),
      opacity: num(s['opacity'], d.shape.opacity, 0.05, 1),
      dash: oneOf(s['dash'], ['solid', 'dashed', 'dotted'] as const, d.shape.dash),
      cornerRadius: num(s['cornerRadius'], d.shape.cornerRadius, 0, 200),
      arrowhead: oneOf(s['arrowhead'], ['end', 'both'] as const, d.shape.arrowhead),
      polygonClosed: bool(s['polygonClosed'], d.shape.polygonClosed),
    },
    eraser: {
      mode: oneOf(e['mode'], ['object', 'stroke'] as const, d.eraser.mode),
      size: num(e['size'], d.eraser.size, 4, 80),
    },
    mergeStrokes: bool(r['mergeStrokes'], d.mergeStrokes),
    mergeMs: num(r['mergeMs'], d.mergeMs, 200, 5000),
    smoothing: num(r['smoothing'], d.smoothing, 0, 1),
    palmRejection: bool(r['palmRejection'], d.palmRejection),
    sticky: bool(r['sticky'], d.sticky),
    recentColors: [...new Set(recent)].slice(0, MAX_RECENT_COLORS),
  };
}

// ---- persistence ------------------------------------------------------------------------

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(storage: ReadStorage | null = defaultStorage()): DrawSettings {
  if (!storage) return sanitizeSettings(null);
  try {
    const text = storage.getItem(SETTINGS_KEY);
    return sanitizeSettings(text ? (JSON.parse(text) as unknown) : null);
  } catch {
    return sanitizeSettings(null);
  }
}

/** Returns false when the write failed (quota, blocked storage). */
export function saveSettings(settings: DrawSettings, storage: WriteStorage | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

// ---- store ------------------------------------------------------------------------------

export interface DrawSettingsState extends DrawSettings {
  setPen: (p: Partial<InkSettings>) => void;
  setHighlighter: (p: Partial<InkSettings>) => void;
  setShape: (p: Partial<ShapeSettings>) => void;
  setEraser: (p: Partial<DrawSettings['eraser']>) => void;
  setGlobal: (p: Partial<Pick<DrawSettings, 'mergeStrokes' | 'mergeMs' | 'smoothing' | 'palmRejection' | 'sticky'>>) => void;
  /** Move `c` to the front of the recent-colour list. */
  addRecentColor: (c: string) => void;
  reset: () => void;
}

/** The data part of the state (what gets persisted). */
function dataOf(s: DrawSettings): DrawSettings {
  return {
    pen: s.pen,
    highlighter: s.highlighter,
    shape: s.shape,
    eraser: s.eraser,
    mergeStrokes: s.mergeStrokes,
    mergeMs: s.mergeMs,
    smoothing: s.smoothing,
    palmRejection: s.palmRejection,
    sticky: s.sticky,
    recentColors: s.recentColors,
  };
}

export function pushRecentColor(list: readonly string[], c: string): string[] {
  const hex = c.toLowerCase();
  if (!HEX.test(hex)) return [...list];
  return [hex, ...list.filter((x) => x !== hex)].slice(0, MAX_RECENT_COLORS);
}

export const useDrawSettings = create<DrawSettingsState>()((set) => ({
  ...loadSettings(),
  setPen: (p) => set((s) => ({ pen: { ...s.pen, ...p } })),
  setHighlighter: (p) => set((s) => ({ highlighter: { ...s.highlighter, ...p } })),
  setShape: (p) => set((s) => ({ shape: { ...s.shape, ...p } })),
  setEraser: (p) => set((s) => ({ eraser: { ...s.eraser, ...p } })),
  setGlobal: (p) => set(p),
  addRecentColor: (c) => set((s) => ({ recentColors: pushRecentColor(s.recentColors, c) })),
  reset: () => set(sanitizeSettings(null)),
}));

useDrawSettings.subscribe((s) => {
  saveSettings(dataOf(s));
});

export const drawSettings = (): DrawSettingsState => useDrawSettings.getState();

// ---- dash helpers -----------------------------------------------------------------------

/** Dash array (points) for a style at a given stroke width; null = solid. */
export function dashPattern(style: DashStyle, strokeWidth: number): number[] | null {
  const w = Math.max(strokeWidth, 0.5);
  if (style === 'dashed') return [w * 4, w * 3];
  if (style === 'dotted') return [w, w * 2];
  return null;
}

/** Best-effort inverse of `dashPattern` for an existing object's dash array. */
export function dashStyleOf(dash: readonly number[] | null | undefined, strokeWidth: number): DashStyle {
  if (!dash || dash.length === 0 || !dash.some((v) => v > 0)) return 'solid';
  const w = Math.max(strokeWidth, 0.5);
  return (dash[0] ?? 0) / w >= 2.5 ? 'dashed' : 'dotted';
}
