/**
 * Document model. Geometry is in PDF points, page-local, y-down, origin at the top-left
 * of the unrotated view box. See docs/ARCHITECTURE.md.
 */

export type SourceId = string; // one per opened/merged PDF file

export interface SourceDoc {
  id: SourceId;
  name: string;
  bytes: Uint8Array;
  password?: string;
}

export type PageRotation = 0 | 90 | 180 | 270;

export interface PageRef {
  id: string; // stable page id (nanoid)
  source: SourceId | null; // null = blank page we inserted
  sourceIndex: number; // 0-based page index in source
  width: number; // unrotated view-box size in points
  height: number;
  rotation: PageRotation; // total rotation (original /Rotate + user)
}

export interface Point {
  x: number;
  y: number;
}

export interface BaseObject {
  id: string;
  pageId: string;
  type: string;
  x: number; // bounding box, page points, y-down
  y: number;
  w: number;
  h: number;
  rotation: number; // degrees around box center
  opacity: number; // 0..1
  locked?: boolean;
  /** Stacking order within the page (higher = in front). Defaults to `createdAt`. */
  z?: number;
  createdAt: number;
}

export interface InkPoint {
  x: number;
  y: number;
  p: number; // pressure 0..1
}

export interface InkObject extends BaseObject {
  type: 'ink';
  points: InkPoint[][]; // strokes
  color: string;
  width: number;
  mode: 'pen' | 'highlighter';
}

export type ShapeKind =
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'doubleArrow'
  | 'polygon'
  | 'polyline'
  | 'cloud'
  | 'callout';

export interface ShapeObject extends BaseObject {
  type: 'shape';
  shape: ShapeKind;
  points?: Point[]; // for line/arrow/polygon/polyline/callout
  stroke: string;
  fill: string | null;
  strokeWidth: number;
  dash: number[] | null;
  cornerRadius?: number;
}

export interface TextRun {
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  script: 'normal' | 'super' | 'sub';
  letterSpacing: number;
}

export interface TextBorder {
  color: string;
  width: number;
}

export interface TextObject extends BaseObject {
  type: 'text';
  runs: TextRun[];
  align: 'left' | 'center' | 'right' | 'justify';
  lineHeight: number;
  background: string | null;
  border: TextBorder | null;
  padding: number;
  /** Shrink the text (all sizes scaled equally) until it fits the box height. */
  autoFit: boolean;
  /** Box width follows the text (wraps only at the page edge). */
  autoWidth?: boolean;
  /** Id of the detected form-field target this text was snapped to (see features/forms). */
  snapTargetId?: string;
  /** Comb field: one character per cell, centred in its cell. `cellWidth` in points. */
  comb?: { cells: number; cellWidth: number };
}

export interface ImageObject extends BaseObject {
  type: 'image';
  dataUrl: string;
  mime: string;
  naturalW: number;
  naturalH: number;
}

export interface SignatureObject extends BaseObject {
  type: 'signature';
  kind: 'signature' | 'initials';
  ink?: InkObject['points'];
  dataUrl?: string;
  /**
   * Vector outline (SVG path data, absolute coordinates, y-down) in a `viewBox.w x viewBox.h`
   * space with its origin at the top-left; stretched to the object's box. Used for typed
   * signatures (font glyph outlines). Precedence: `ink`, then `svgPath`, then `dataUrl`.
   */
  svgPath?: string;
  viewBox?: { w: number; h: number };
  color: string;
}

export interface StampObject extends BaseObject {
  type: 'stamp';
  label: string;
  color: string;
  preset?: string;
  dataUrl?: string;
}

export interface NoteReply {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

export interface NoteObject extends BaseObject {
  type: 'note';
  text: string;
  color: string;
  author: string;
  replies: NoteReply[];
}

export type MarkupKind = 'highlight' | 'underline' | 'strike' | 'squiggly';

/** Four corners of a text quad, in page points. */
export type Quad = [Point, Point, Point, Point];

export interface MarkupObject extends BaseObject {
  type: 'markup';
  markup: MarkupKind;
  quads: Quad[];
  color: string;
}

export interface WhiteoutObject extends BaseObject {
  type: 'whiteout';
  color: string;
}

export interface RedactObject extends BaseObject {
  type: 'redact';
  fill: string;
  overlayText?: string;
}

export interface LinkObject extends BaseObject {
  type: 'link';
  url?: string;
  page?: number; // 0-based target page index in the current page order
}

/** Where a run of text lives in a source page's content stream. */
export interface TextRunRef {
  source: SourceId;
  sourceIndex: number;
  contentIndex: number; // index of the content stream (always 0: the engine treats page content as one stream)
  /** Form XObject path inside the page ("" or undefined = page content), e.g. "Fm0/Fm1". */
  streamKey?: string;
  opStart: number; // first op index of the run
  opEnd: number; // one past the last op index of the run
}

export interface TextEditObject extends BaseObject {
  type: 'textEdit';
  runRef: TextRunRef;
  original: string;
  replacement: string;
  fontFamily: string; // font used to draw the replacement
  fontName?: string; // original PDF font resource name
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  /** Baseline start relative to the box's top-left, model points (content editing view). */
  baselineOffset?: { x: number; y: number };
  /** Baseline rotation in degrees, clockwise on screen. */
  angle?: number;
  /** Page background colour under the original text (hides the original glyphs in the editor). */
  background?: string;
  /** Look of the original text, to detect restyling (font/size/weight/colour). */
  baseStyle?: { fontFamily: string; fontSize: number; bold: boolean; italic: boolean; color: string };
}

export type EditorObject =
  | InkObject
  | ShapeObject
  | TextObject
  | ImageObject
  | SignatureObject
  | StampObject
  | NoteObject
  | MarkupObject
  | WhiteoutObject
  | RedactObject
  | LinkObject
  | TextEditObject;

export type ObjectType = EditorObject['type'];

export type FormValue = string | boolean | string[];

export interface DocMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
}

export interface DocState {
  sources: Record<SourceId, SourceDoc>;
  pages: PageRef[]; // display/export order
  objects: Record<string, EditorObject>;
  formValues: Record<string, FormValue>; // AcroForm field name -> value
  metadata: DocMetadata;
}

export const emptyDoc = (): DocState => ({
  sources: {},
  pages: [],
  objects: {},
  formValues: {},
  metadata: {},
});

/** Narrow an EditorObject to a specific member by its `type`. */
export type ObjectOfType<T extends ObjectType> = Extract<EditorObject, { type: T }>;

const guard =
  <T extends ObjectType>(type: T) =>
  (o: { type: string }): o is ObjectOfType<T> =>
    o.type === type;

export const isInk = guard('ink');
export const isShape = guard('shape');
export const isText = guard('text');
export const isImage = guard('image');
export const isSignature = guard('signature');
export const isStamp = guard('stamp');
export const isNote = guard('note');
export const isMarkup = guard('markup');
export const isWhiteout = guard('whiteout');
export const isRedact = guard('redact');
export const isLink = guard('link');
export const isTextEdit = guard('textEdit');
