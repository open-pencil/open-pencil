import type { Fill, Stroke } from '../types'

export function isVisibleNonZeroPaint(paint: Pick<Fill, 'visible' | 'opacity'>): boolean {
  return paint.visible && paint.opacity > 0
}

export function isVisibleNonZeroStroke(
  stroke: Pick<Stroke, 'visible' | 'opacity' | 'weight'>
): boolean {
  return isVisibleNonZeroPaint(stroke) && stroke.weight > 0
}

/**
 * Whether a paint shows anything: visible, above 0% opacity, and not wholly transparent in its own
 * color or every gradient stop. Figma casts no shadow from a paint that does not, counts it in no
 * render bounds, and does not click through it to its layer (Figma desktop, live).
 */
export function paintShows(paint: Fill): boolean {
  if (!isVisibleNonZeroPaint(paint)) return false
  if (paint.gradientStops) return paint.gradientStops.some((stop) => stop.color.a > 0)
  if (paint.type === 'SOLID') return paint.color.a > 0
  return true
}

/** A Figma shader paint, which OpenPencil cannot draw: Figma keeps the program outside the file. */
export function isFigmaShaderPaint(paint: Fill): boolean {
  return paint.type === 'CUSTOM'
}

export function isDrawnPaint(paint: Fill): boolean {
  return paint.visible && !isFigmaShaderPaint(paint)
}
