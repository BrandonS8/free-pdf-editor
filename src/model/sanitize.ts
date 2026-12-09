/**
 * Validation of editor state that comes from outside the running app: the state embedded in a
 * saved PDF, the annotations we wrote, and the autosave in IndexedDB. A hostile file can put
 * anything in there, so every restore path goes through these functions. They never throw; invalid
 * objects are dropped (`null`) and out-of-range values are repaired or clamped.
 */
import { nanoid } from 'nanoid';
import { safeUrl } from '../core/url';
import type {
  EditorObject,
  FormValue,
  InkObject,
  NoteReply,
  ObjectType,
  Point,
  Quad,
  ShapeKind,
  TextRun,
} from './types';

export const MAX_OBJECTS = 20000;
export const MAX_STROKES = 2000;
export const MAX_POINTS_PER_STROKE = 20000;
export const MAX_STRING = 100_000;
export const MAX_COORD = 1e5;

const IMAGE_DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

/** True for values that are safe to put in an `<image href>`: a raster data URL or a blob URL. */
export function isSafeImageSrc(v: unknown): v is string {
  return typeof v === 'string' && (IMAGE_DATA_URL.test(v) || v.startsWith('blob:'));
}

const TYPES: readonly ObjectType[] = [
  'ink',
  'shape',
  'text',
  'image',
  'signature',
  'stamp',
  'note',
  'markup',
  'whiteout',
  'redact',
  'link',
  'textEdit',
];
const SHAPES: readonly ShapeKind[] = [
  'rect',
  'roundRect',
  'ellipse',
  'line',
  'arrow',
  'doubleArrow',
  'polygon',
  'polyline',
  'cloud',
  'callout',
];
const MAX_STRINGS_IN_ARRAY = 2000;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, def: number, lo = -MAX_COORD, hi = MAX_COORD): number => (isNum(v) ? clamp(v, lo, hi) : def);
const str = (v: unknown, def = ''): string => (typeof v === 'string' ? v.slice(0, MAX_STRING) : def);
const optStr = (v: unknown): string | undefined => (typeof v === 'string' ? v.slice(0, MAX_STRING) : undefined);
const bool = (v: unknown, def = false): boolean => (typeof v === 'boolean' ? v : def);
const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : def;
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v.slice(0, MAX_STRING) : null);

function point(v: unknown): Point | null {
  if (!isRec(v) || !isNum(v['x']) || !isNum(v['y'])) return null;
  return { x: clamp(v['x'], -MAX_COORD, MAX_COORD), y: clamp(v['y'], -MAX_COORD, MAX_COORD) };
}

function points(v: unknown): Point[] {
  if (!Array.isArray(v)) return [];
  const out: Point[] = [];
  for (const p of v) {
    if (out.length >= MAX_POINTS_PER_STROKE) break;
    const q = point(p);
    if (q) out.push(q);
  }
  return out;
}

function strokes(v: unknown): InkObject['points'] {
  if (!Array.isArray(v)) return [];
  const out: InkObject['points'] = [];
  for (const s of v) {
    if (out.length >= MAX_STROKES) break;
    if (!Array.isArray(s)) continue;
    const stroke: InkObject['points'][number] = [];
    for (const p of s) {
      if (stroke.length >= MAX_POINTS_PER_STROKE) break;
      const q = point(p);
      if (q) stroke.push({ ...q, p: isRec(p) ? num(p['p'], 0.5, 0, 1) : 0.5 });
    }
    out.push(stroke);
  }
  return out;
}

function replies(v: unknown): NoteReply[] {
  if (!Array.isArray(v)) return [];
  const out: NoteReply[] = [];
  for (const r of v) {
    if (out.length >= MAX_STROKES) break;
    if (!isRec(r)) continue;
    out.push({
      id: str(r['id']) || nanoid(),
      author: str(r['author']),
      text: str(r['text']),
      createdAt: num(r['createdAt'], 0, 0, 1e15),
    });
  }
  return out;
}

function runs(v: unknown): TextRun[] {
  if (!Array.isArray(v)) return [];
  const out: TextRun[] = [];
  for (const r of v) {
    if (out.length >= MAX_STROKES) break;
    if (!isRec(r)) continue;
    out.push({
      text: str(r['text']),
      fontFamily: str(r['fontFamily'], 'Helvetica'),
      fontSize: num(r['fontSize'], 12, 0.1, 2000),
      color: str(r['color'], '#000000'),
      bold: bool(r['bold']),
      italic: bool(r['italic']),
      underline: bool(r['underline']),
      strike: bool(r['strike']),
      script: oneOf(r['script'], ['normal', 'super', 'sub'] as const, 'normal'),
      letterSpacing: num(r['letterSpacing'], 0, -1000, 1000),
    });
  }
  return out;
}

function quads(v: unknown): Quad[] {
  if (!Array.isArray(v)) return [];
  const out: Quad[] = [];
  for (const q of v) {
    if (out.length >= MAX_POINTS_PER_STROKE) break;
    if (!Array.isArray(q) || q.length !== 4) continue;
    const p = q.map(point);
    if (p.every((x): x is Point => x !== null)) out.push(p as Quad);
  }
  return out;
}

/** A fresh id, or the given one when it is a usable string not seen before. */
function pickId(v: unknown, used: Set<string> | undefined): string {
  let id = typeof v === 'string' && v.length > 0 && v.length <= 200 && !BAD_KEYS.has(v) ? v : '';
  if (!id || used?.has(id)) id = nanoid();
  used?.add(id);
  return id;
}

/**
 * Validate one untrusted object. Returns a clean, fully typed copy, or null when it must be dropped
 * (unknown type, non-finite geometry, unsafe image source or link URL). Pass `usedIds` to
 * make ids unique across a batch (a missing or duplicate id gets a fresh one).
 */
export function sanitizeEditorObject(raw: unknown, usedIds?: Set<string>): EditorObject | null {
  if (!isRec(raw)) return null;
  const type = raw['type'];
  if (typeof type !== 'string' || !(TYPES as readonly string[]).includes(type)) return null;
  const { x, y, w, h } = raw;
  if (!isNum(x) || !isNum(y) || !isNum(w) || !isNum(h)) return null;
  const base = {
    // Assigned last so a rejected object does not consume its id.
    id: '',
    pageId: str(raw['pageId']),
    x: clamp(x, -MAX_COORD, MAX_COORD),
    y: clamp(y, -MAX_COORD, MAX_COORD),
    w: clamp(w, -MAX_COORD, MAX_COORD),
    h: clamp(h, -MAX_COORD, MAX_COORD),
    rotation: num(raw['rotation'], 0, -3600, 3600),
    opacity: num(raw['opacity'], 1, 0, 1),
    createdAt: num(raw['createdAt'], 0, 0, 1e15),
    ...(typeof raw['locked'] === 'boolean' ? { locked: raw['locked'] } : {}),
    ...(isNum(raw['z']) ? { z: clamp(raw['z'], -1e15, 1e15) } : {}),
  };
  let o: EditorObject | null = null;
  switch (type as ObjectType) {
    case 'ink':
      o = {
        ...base,
        type: 'ink',
        points: strokes(raw['points']),
        color: str(raw['color'], '#000000'),
        width: num(raw['width'], 2, 0, 1000),
        mode: oneOf(raw['mode'], ['pen', 'highlighter'] as const, 'pen'),
      };
      break;
    case 'shape':
      o = {
        ...base,
        type: 'shape',
        shape: oneOf(raw['shape'], SHAPES, 'rect'),
        ...(Array.isArray(raw['points']) ? { points: points(raw['points']) } : {}),
        stroke: str(raw['stroke'], '#000000'),
        fill: strOrNull(raw['fill']),
        strokeWidth: num(raw['strokeWidth'], 1, 0, 1000),
        dash: Array.isArray(raw['dash'])
          ? raw['dash'].slice(0, 64).filter(isNum).map((d) => clamp(d, 0, 10000))
          : null,
        ...(isNum(raw['cornerRadius']) ? { cornerRadius: clamp(raw['cornerRadius'], 0, MAX_COORD) } : {}),
      };
      break;
    case 'text': {
      const b = isRec(raw['border']) ? raw['border'] : null;
      const c = isRec(raw['comb']) ? raw['comb'] : null;
      const snap = optStr(raw['snapTargetId']);
      o = {
        ...base,
        type: 'text',
        runs: runs(raw['runs']),
        align: oneOf(raw['align'], ['left', 'center', 'right', 'justify'] as const, 'left'),
        lineHeight: num(raw['lineHeight'], 1.2, 0.1, 10),
        background: strOrNull(raw['background']),
        border: b ? { color: str(b['color'], '#000000'), width: num(b['width'], 1, 0, 1000) } : null,
        padding: num(raw['padding'], 0, 0, 1000),
        autoFit: bool(raw['autoFit']),
        ...(typeof raw['autoWidth'] === 'boolean' ? { autoWidth: raw['autoWidth'] } : {}),
        ...(snap !== undefined ? { snapTargetId: snap } : {}),
        ...(c ? { comb: { cells: Math.round(num(c['cells'], 1, 1, 1000)), cellWidth: num(c['cellWidth'], 10, 0, 10000) } } : {}),
      };
      break;
    }
    case 'image': {
      const src = raw['dataUrl'];
      if (!isSafeImageSrc(src)) return null;
      o = {
        ...base,
        type: 'image',
        dataUrl: src,
        mime: str(raw['mime']),
        naturalW: num(raw['naturalW'], base.w, 0, MAX_COORD),
        naturalH: num(raw['naturalH'], base.h, 0, MAX_COORD),
        ...(typeof raw['lockAspect'] === 'boolean' ? { lockAspect: raw['lockAspect'] } : {}),
      };
      break;
    }
    case 'signature': {
      const hasUrl = raw['dataUrl'] !== undefined && raw['dataUrl'] !== null;
      if (hasUrl && !isSafeImageSrc(raw['dataUrl'])) return null;
      const vb = isRec(raw['viewBox']) ? raw['viewBox'] : null;
      const svg = optStr(raw['svgPath']);
      o = {
        ...base,
        type: 'signature',
        kind: oneOf(raw['kind'], ['signature', 'initials'] as const, 'signature'),
        ...(Array.isArray(raw['ink']) ? { ink: strokes(raw['ink']) } : {}),
        ...(hasUrl ? { dataUrl: raw['dataUrl'] as string } : {}),
        ...(svg !== undefined ? { svgPath: svg } : {}),
        ...(vb ? { viewBox: { w: num(vb['w'], 1, 0, MAX_COORD), h: num(vb['h'], 1, 0, MAX_COORD) } } : {}),
        color: str(raw['color'], '#000000'),
      };
      break;
    }
    case 'stamp': {
      const hasUrl = raw['dataUrl'] !== undefined && raw['dataUrl'] !== null;
      if (hasUrl && !isSafeImageSrc(raw['dataUrl'])) return null;
      const preset = optStr(raw['preset']);
      const sub = optStr(raw['subtitle']);
      o = {
        ...base,
        type: 'stamp',
        label: str(raw['label']),
        color: str(raw['color'], '#000000'),
        ...(preset !== undefined ? { preset } : {}),
        ...(hasUrl ? { dataUrl: raw['dataUrl'] as string } : {}),
        ...(sub !== undefined ? { subtitle: sub } : {}),
      };
      break;
    }
    case 'note':
      o = {
        ...base,
        type: 'note',
        text: str(raw['text']),
        color: str(raw['color'], '#ffd633'),
        author: str(raw['author']),
        replies: replies(raw['replies']),
        ...(typeof raw['resolved'] === 'boolean' ? { resolved: raw['resolved'] } : {}),
      };
      break;
    case 'markup': {
      const text = optStr(raw['text']);
      const comment = optStr(raw['comment']);
      const author = optStr(raw['author']);
      o = {
        ...base,
        type: 'markup',
        markup: oneOf(raw['markup'], ['highlight', 'underline', 'strike', 'squiggly'] as const, 'highlight'),
        quads: quads(raw['quads']),
        color: str(raw['color'], '#ffff00'),
        ...(text !== undefined ? { text } : {}),
        ...(comment !== undefined ? { comment } : {}),
        ...(author !== undefined ? { author } : {}),
        ...(Array.isArray(raw['replies']) ? { replies: replies(raw['replies']) } : {}),
        ...(typeof raw['resolved'] === 'boolean' ? { resolved: raw['resolved'] } : {}),
      };
      break;
    }
    case 'whiteout':
      o = { ...base, type: 'whiteout', color: str(raw['color'], '#ffffff') };
      break;
    case 'redact': {
      const overlay = optStr(raw['overlayText']);
      o = { ...base, type: 'redact', fill: str(raw['fill'], '#000000'), ...(overlay !== undefined ? { overlayText: overlay } : {}) };
      break;
    }
    case 'link': {
      let url: string | undefined;
      if (raw['url'] !== undefined && raw['url'] !== null) {
        const safe = typeof raw['url'] === 'string' ? safeUrl(raw['url']) : null;
        if (!safe) return null;
        url = safe;
      }
      o = {
        ...base,
        type: 'link',
        ...(url !== undefined ? { url } : {}),
        ...(isNum(raw['page']) ? { page: Math.round(clamp(raw['page'], 0, MAX_COORD)) } : {}),
      };
      break;
    }
    case 'textEdit': {
      const rr = raw['runRef'];
      if (!isRec(rr)) return null;
      const sk = optStr(rr['streamKey']);
      const bs = isRec(raw['baseStyle']) ? raw['baseStyle'] : null;
      const bo = isRec(raw['baselineOffset']) ? raw['baselineOffset'] : null;
      const fontName = optStr(raw['fontName']);
      const background = optStr(raw['background']);
      o = {
        ...base,
        type: 'textEdit',
        runRef: {
          source: str(rr['source']),
          sourceIndex: Math.round(num(rr['sourceIndex'], 0, 0, MAX_COORD)),
          contentIndex: Math.round(num(rr['contentIndex'], 0, 0, MAX_COORD)),
          ...(sk !== undefined ? { streamKey: sk } : {}),
          opStart: Math.round(num(rr['opStart'], 0, 0, 1e9)),
          opEnd: Math.round(num(rr['opEnd'], 0, 0, 1e9)),
        },
        original: str(raw['original']),
        replacement: str(raw['replacement']),
        fontFamily: str(raw['fontFamily'], 'Helvetica'),
        ...(fontName !== undefined ? { fontName } : {}),
        fontSize: num(raw['fontSize'], 12, 0.1, 2000),
        color: str(raw['color'], '#000000'),
        bold: bool(raw['bold']),
        italic: bool(raw['italic']),
        ...(bo ? { baselineOffset: { x: num(bo['x'], 0), y: num(bo['y'], 0) } } : {}),
        ...(isNum(raw['angle']) ? { angle: clamp(raw['angle'], -3600, 3600) } : {}),
        ...(background !== undefined ? { background } : {}),
        ...(bs
          ? {
              baseStyle: {
                fontFamily: str(bs['fontFamily'], 'Helvetica'),
                fontSize: num(bs['fontSize'], 12, 0.1, 2000),
                bold: bool(bs['bold']),
                italic: bool(bs['italic']),
                color: str(bs['color'], '#000000'),
              },
            }
          : {}),
      };
      break;
    }
  }
  if (!o) return null;
  o.id = pickId(raw['id'], usedIds);
  return o;
}

/**
 * Validate a list (or an id-keyed record) of untrusted objects. Drops invalid ones, makes ids
 * unique (also against `usedIds`, which is updated) and keeps at most {@link MAX_OBJECTS}.
 */
export function sanitizeObjects(raw: unknown, usedIds: Set<string> = new Set()): EditorObject[] {
  const list = Array.isArray(raw) ? raw : isRec(raw) ? Object.values(raw) : [];
  const out: EditorObject[] = [];
  for (const r of list) {
    if (out.length >= MAX_OBJECTS) break;
    const o = sanitizeEditorObject(r, usedIds);
    if (o) out.push(o);
  }
  return out;
}

/** Validate a stored id -> object map (autosave). Keys are rebuilt from the sanitized ids. */
export function sanitizeObjectMap(raw: unknown): Record<string, EditorObject> {
  const out: Record<string, EditorObject> = {};
  for (const o of sanitizeObjects(raw)) out[o.id] = o;
  return out;
}

/** Validate form values: string, boolean or string[] values under safe string keys. */
export function sanitizeFormValues(raw: unknown): Record<string, FormValue> {
  const out: Record<string, FormValue> = {};
  if (!isRec(raw)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (n >= MAX_OBJECTS) break;
    if (BAD_KEYS.has(k) || k.length > 1000) continue;
    if (typeof v === 'string') out[k] = v.slice(0, MAX_STRING);
    else if (typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v) && v.every((s) => typeof s === 'string')) {
      out[k] = (v as string[]).slice(0, MAX_STRINGS_IN_ARRAY).map((s) => s.slice(0, MAX_STRING));
    } else continue;
    n++;
  }
  return out;
}
