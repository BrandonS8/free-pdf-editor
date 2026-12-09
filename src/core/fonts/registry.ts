/**
 * Font family registry: which families exist, which styles each has and where the bytes come
 * from. Pure data + lookups (no DOM), so it works in node tests and in the exporter.
 */

export type StyleKey = 'regular' | 'bold' | 'italic' | 'boldItalic';
export type FontCategory = 'standard' | 'sans' | 'serif' | 'mono' | 'script' | 'user';

export type FontSource =
  | { kind: 'url'; url: string }
  | { kind: 'bytes'; bytes: Uint8Array };

export interface FontFamilyDef {
  family: string;
  category: FontCategory;
  /** Standard-14 families are never embedded and have all four styles. */
  standard: boolean;
  styles: Partial<Record<StyleKey, FontSource>>;
  /** Uploaded by the user (removable). */
  user?: boolean;
}

export const styleKeyOf = (bold: boolean, italic: boolean): StyleKey =>
  bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular';

const families = new Map<string, FontFamilyDef>();
const listeners = new Set<() => void>();
let snapshot: FontFamilyDef[] = [];

const norm = (family: string): string => family.trim().toLowerCase();

const STANDARD: FontFamilyDef[] = [
  { family: 'Helvetica', category: 'standard', standard: true, styles: {} },
  { family: 'Times', category: 'standard', standard: true, styles: {} },
  { family: 'Courier', category: 'standard', standard: true, styles: {} },
];
const ALL_STYLES: StyleKey[] = ['regular', 'bold', 'italic', 'boldItalic'];

function publish(): void {
  snapshot = [...families.values()];
  for (const l of listeners) l();
}

export function registerFamily(def: FontFamilyDef): void {
  families.set(norm(def.family), def);
  publish();
}

export function unregisterFamily(family: string): void {
  if (families.delete(norm(family))) publish();
}

export const listFamilies = (): FontFamilyDef[] => snapshot;
export const getFamily = (family: string): FontFamilyDef | undefined => families.get(norm(family));
export const subscribeFamilies = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Standard families are registered up front (always available, no embedding). */
export function registerStandardFamilies(): void {
  for (const d of STANDARD) if (!families.has(norm(d.family))) families.set(norm(d.family), d);
  publish();
}
registerStandardFamilies();

/** Which styles a family can actually draw (standard families: all four). */
export function availableStyles(family: string): StyleKey[] {
  const d = getFamily(family);
  if (!d) return ['regular'];
  if (d.standard) return ALL_STYLES;
  return ALL_STYLES.filter((k) => d.styles[k]);
}

/**
 * The style that will really be used for a request: the requested one when the family has it,
 * else the nearest (bold kept before italic). Screen and export both go through this, so a
 * family without italics renders and exports upright instead of the browser slanting it.
 */
export function resolveStyle(family: string, bold: boolean, italic: boolean): { bold: boolean; italic: boolean; key: StyleKey } {
  const d = getFamily(family);
  const have = new Set(availableStyles(family));
  if (!d || d.standard || have.has(styleKeyOf(bold, italic))) {
    return { bold, italic, key: styleKeyOf(bold, italic) };
  }
  const order: Array<[boolean, boolean]> = [
    [bold, false],
    [false, italic],
    [false, false],
  ];
  for (const [b, i] of order) {
    if (have.has(styleKeyOf(b, i))) return { bold: b, italic: i, key: styleKeyOf(b, i) };
  }
  const first = [...have][0] ?? 'regular';
  return { bold: first.startsWith('bold'), italic: first.endsWith('talic') || first === 'italic', key: first };
}

/** Whether bold / italic are available (for disabling buttons). */
export function styleSupport(family: string): { bold: boolean; italic: boolean } {
  const have = new Set(availableStyles(family));
  return { bold: have.has('bold') || have.has('boldItalic'), italic: have.has('italic') || have.has('boldItalic') };
}
