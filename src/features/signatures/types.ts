import type { InkPoint } from '../../model/types';

export type SignatureKind = 'signature' | 'initials';

/** Pixel-independent payload of a stored signature. Exactly one of ink / svgPath / dataUrl. */
export interface SignatureData {
  /** Pen strokes, normalised so the bounds start at (0,0). */
  ink?: InkPoint[][];
  /** Typed signature: glyph outlines as SVG path data in a `viewBox` space. */
  svgPath?: string;
  /** Uploaded signature: transparent PNG data URL. */
  dataUrl?: string;
  /** Natural size: ink bounds, svg viewBox or image pixel size. */
  width: number;
  height: number;
}

export interface SavedSignature extends SignatureData {
  id: string;
  kind: SignatureKind;
  createdAt: number;
  /** Ink / vector colour (ignored for images). */
  color: string;
  isDefault?: boolean;
  /** Typed signatures: the text and font, so the list can show a label. */
  label?: string;
}

export type SignatureColor = '#111111' | '#1d4ed8' | '#dc2626';
export const SIGNATURE_COLORS: readonly { value: SignatureColor; name: string }[] = [
  { value: '#111111', name: 'Black' },
  { value: '#1d4ed8', name: 'Blue' },
  { value: '#dc2626', name: 'Red' },
];
