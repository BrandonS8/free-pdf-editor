/**
 * Coordinate helpers. See docs/ARCHITECTURE.md ("Coordinate system").
 *
 * Model space: PDF points, page-local, y-down, origin at the top-left of the page's
 * UNROTATED view box. Screen space: CSS pixels (before devicePixelRatio) relative to the
 * top-left of the rendered, rotated page, where `scale` = zoom (screen px per point).
 * Rotation is clockwise degrees.
 */

export type Rotation = 0 | 90 | 180 | 270;

export interface Point {
  x: number;
  y: number;
}

/** Unrotated page size in points plus the rotation applied at render time. */
export interface PageGeometry {
  width: number;
  height: number;
  rotation: Rotation;
}

/** Normalize any angle to 0/90/180/270 (rounded to the nearest quarter turn). */
export function normalizeRotation(deg: number): Rotation {
  const q = ((Math.round(deg / 90) % 4) + 4) % 4;
  return (q * 90) as Rotation;
}

/** Size of the page as displayed (width/height swap for 90/270), in points. */
export function rotatedSize(page: PageGeometry): { width: number; height: number } {
  const r = normalizeRotation(page.rotation);
  return r === 90 || r === 270
    ? { width: page.height, height: page.width }
    : { width: page.width, height: page.height };
}

/** Model point (PDF points, y-down, unrotated) -> screen px in the rotated, scaled page. */
export function pdfToScreen(pt: Point, page: PageGeometry, scale: number): Point {
  const { x, y } = pt;
  let sx: number;
  let sy: number;
  switch (normalizeRotation(page.rotation)) {
    case 0:
      sx = x;
      sy = y;
      break;
    case 90:
      sx = page.height - y;
      sy = x;
      break;
    case 180:
      sx = page.width - x;
      sy = page.height - y;
      break;
    case 270:
      sx = y;
      sy = page.width - x;
      break;
  }
  return { x: sx * scale, y: sy * scale };
}

/** Inverse of {@link pdfToScreen}. */
export function screenToPdf(pt: Point, page: PageGeometry, scale: number): Point {
  const sx = pt.x / scale;
  const sy = pt.y / scale;
  switch (normalizeRotation(page.rotation)) {
    case 0:
      return { x: sx, y: sy };
    case 90:
      return { x: sy, y: page.height - sx };
    case 180:
      return { x: page.width - sx, y: page.height - sy };
    case 270:
      return { x: page.width - sy, y: sx };
  }
}

/**
 * Convert the top edge `y` (y-down) of a box of height `h` to the bottom edge in pdf-lib's
 * y-up space: pdf-lib draws rectangles/images from their bottom-left corner.
 * For a single point (h = 0) this is simply the y-flip.
 */
export function toPdfLibY(y: number, h: number, pageHeight: number): number {
  return pageHeight - y - h;
}
