export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8] as const;

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/**
 * New scroll offset (one axis) after zooming from `oldZoom` to `newZoom` so the content
 * point under `anchor` (viewport-relative px) stays put. Valid because page gaps and padding
 * are laid out proportionally to zoom, so content scales uniformly.
 */
export function anchoredScroll(
  scroll: number,
  anchor: number,
  oldZoom: number,
  newZoom: number,
): number {
  return ((scroll + anchor) * newZoom) / oldZoom - anchor;
}

/** Next preset zoom above/below `zoom` (stays put at the range ends). */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const eps = 1e-6;
  if (direction > 0) {
    const next = ZOOM_STEPS.find((s) => s > zoom + eps);
    return next ?? MAX_ZOOM;
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    const s = ZOOM_STEPS[i]!;
    if (s < zoom - eps) return s;
  }
  return MIN_ZOOM;
}

/**
 * Zoom factor for a wheel event with ctrl/meta held (or a trackpad pinch, which browsers
 * report as ctrl+wheel). Mouse-wheel notches give a fixed step; fine deltas scale smoothly.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  if (Math.abs(px) >= 50) return px < 0 ? 1.1 : 1 / 1.1; // discrete wheel notch
  return Math.exp(-px * 0.01);
}

/** Zoom that fits the widest page to the viewport width (padding included, in points). */
export function fitWidthZoom(viewportWidth: number, maxPageWidth: number, padPts: number): number {
  if (viewportWidth <= 0 || maxPageWidth <= 0) return 1;
  return clampZoom(viewportWidth / (maxPageWidth + 2 * padPts));
}

/** Zoom that fits the largest page entirely in the viewport. */
export function fitPageZoom(
  viewportWidth: number,
  viewportHeight: number,
  maxPageWidth: number,
  maxPageHeight: number,
  padPts: number,
): number {
  if (viewportHeight <= 0 || maxPageHeight <= 0) return 1;
  return clampZoom(
    Math.min(
      fitWidthZoom(viewportWidth, maxPageWidth, padPts),
      viewportHeight / (maxPageHeight + 2 * padPts),
    ),
  );
}

/** Distance between two points (pinch). */
export function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
