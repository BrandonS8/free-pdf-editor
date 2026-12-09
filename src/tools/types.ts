import type { LucideIcon } from 'lucide-react';
import type { PageRef, Point } from '../model/types';

export type ToolId = string;

/** Toolbar mode a tool belongs to (the strip under the mode tabs renders the active group). */
export type ToolGroup = 'view' | 'annotate' | 'draw' | 'text' | 'forms' | 'sign' | 'pages' | 'more';

export type PointerKind = 'mouse' | 'pen' | 'touch';

/** One (possibly coalesced) sample from a pointer move. */
export interface ToolSample {
  point: Point;
  pressure: number;
  time: number;
}

export interface ToolPointerEvent {
  pageId: string;
  page: PageRef;
  /** Position in PDF coordinates (points, page-local, y-down, unrotated). */
  point: Point;
  /** Screen px per point on this page (zoom). */
  scale: number;
  pointerId: number;
  pointerType: PointerKind;
  /** 0..1; 0.5 for mice when pressed. */
  pressure: number;
  button: number;
  buttons: number;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  clientX: number;
  clientY: number;
  /** `data-handle` of the element the pointer went down on, if any. */
  handle: string | null;
  /** True when the pointer is over selectable PDF text (so text selection may take over). */
  onText: boolean;
  /** All coalesced samples since the previous move (moves only; always >= 1). */
  samples: ToolSample[];
  target: EventTarget | null;
  native: PointerEvent;
}

/** Services the host gives tools. */
export interface ToolHostApi {
  /** Scroll the viewer (for the hand tool). */
  scrollBy: (dx: number, dy: number) => void;
}

export interface Tool {
  id: ToolId;
  /** CSS cursor while the tool is active. */
  cursor?: string;
  onActivate?: () => void;
  /** Also called when the user switches tool: cancel any gesture, drop transient state. */
  onDeactivate?: () => void;
  /**
   * Pointer went down on a page. Return true to claim the gesture: the host then captures the
   * pointer and routes move/up/cancel to the tool. Return false to let the browser act
   * (text selection, touch panning).
   */
  onPointerDown?: (e: ToolPointerEvent, host: ToolHostApi) => boolean | void;
  onPointerMove?: (e: ToolPointerEvent, host: ToolHostApi) => void;
  onPointerUp?: (e: ToolPointerEvent, host: ToolHostApi) => void;
  onPointerCancel?: () => void;
  /** Unclaimed pointerdown followed by a quick release without movement (a tap/click). */
  onTap?: (e: ToolPointerEvent) => void;
  /** Mouse/pen moving over a page with no gesture in progress. */
  onHover?: (e: ToolPointerEvent) => void;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/** Palette entry: what the toolbar shows. Future milestones register more of these. */
export interface ToolDef {
  id: ToolId;
  label: string;
  icon: LucideIcon;
  /** Single-key shortcut (case-insensitive), e.g. 'v'. */
  shortcut?: string;
  /** Toolbar mode this tool lives in. */
  group: ToolGroup;
  /** Extra modes whose strip also shows this tool. */
  alsoIn?: ToolGroup[];
  create: () => Tool;
}
