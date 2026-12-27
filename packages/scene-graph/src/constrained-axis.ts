import type { ConstraintType } from './types'

export type AxisPlacement = { position: number; size: number; flipped?: boolean }

/**
 * Where a constraint places a child on one axis when its parent goes from `parentBefore` to
 * `parentAfter`, as Figma does (live-measured, #1060, #1816): Right and Left & right move or grow
 * it by the change in the parent's size rounded to whole pixels, Center by the change in its
 * rounded half, and Scale by the exact ratio. The child's own box is never rounded, so a resize
 * to the same size changes nothing. Left & right that would leave no size keeps the axis as it
 * was; past zero, the child turns over and its box runs back from the edge it was pinned to, as
 * the layer is mirrored in Figma.
 */
export function constrainedAxis(
  position: number,
  size: number,
  parentBefore: number,
  parentAfter: number,
  constraint: ConstraintType
): AxisPlacement {
  const delta = Math.round(parentAfter) - Math.round(parentBefore)
  if (constraint === 'MAX') return { position: position + delta, size }
  if (constraint === 'CENTER') {
    return { position: position + Math.round(parentAfter / 2) - Math.round(parentBefore / 2), size }
  }
  if (constraint === 'STRETCH') {
    const stretched = size + delta
    if (stretched === 0) return { position, size }
    if (stretched > 0) return { position, size: stretched }
    return { position: position + stretched, size: -stretched, flipped: true }
  }
  if (constraint === 'SCALE' && parentBefore > 0) {
    const scale = parentAfter / parentBefore
    return { position: position * scale, size: size * scale }
  }
  return { position, size }
}

const FLEXIBLE_CONSTRAINTS: ReadonlySet<ConstraintType> = new Set(['STRETCH', 'SCALE'])

/** The axis at `size`, keeping the edge or centre its constraint pins where it was placed. */
export function resizedInPlace(
  placed: AxisPlacement,
  size: number,
  constraint: ConstraintType
): AxisPlacement {
  if (constraint === 'MAX') return { position: placed.position + placed.size - size, size }
  if (constraint === 'CENTER') return { position: placed.position + (placed.size - size) / 2, size }
  return { position: placed.position, size }
}

/**
 * A locked aspect ratio holds when exactly one axis follows the parent, as in Figma: that axis
 * sizes the other. With both axes following the parent, or neither, the ratio gives way.
 */
export function keepLockedRatio(
  x: AxisPlacement,
  y: AxisPlacement,
  horizontal: ConstraintType,
  vertical: ConstraintType,
  aspectRatio: number | null
): { x: AxisPlacement; y: AxisPlacement } {
  const flexibleX = FLEXIBLE_CONSTRAINTS.has(horizontal)
  if (aspectRatio === null || flexibleX === FLEXIBLE_CONSTRAINTS.has(vertical)) return { x, y }
  return flexibleX
    ? { x, y: resizedInPlace(y, x.size / aspectRatio, vertical) }
    : { x: resizedInPlace(x, y.size * aspectRatio, horizontal), y }
}
