import { transformedRectBounds, visualBoundsToRect } from '@open-pencil/scene-graph/geometry'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

/**
 * Where something drawn on a label is, such as a status dot or a title button: on the canvas
 * element, and in the label's own, maybe turned, pixel space.
 */
export interface LabelHitArea {
  /** The box around it on the canvas element, for a quick test. */
  rect: Rect
  /** It in its label's own pixel space, and the map from canvas-element pixels into it. */
  local: Rect
  inverse: Mat3
}

/** Where `local`, drawn in a label's space under `matrix`, is for hit testing; null if flat. */
export function labelHitArea(matrix: Mat3, local: Rect): LabelHitArea | null {
  const inverse = Matrix.invert(matrix)
  return (
    inverse && { rect: visualBoundsToRect(transformedRectBounds(matrix, local)), local, inverse }
  )
}

/** Whether `point` is in `rect`, its edges included. */
export function rectContains({ x, y, width, height }: Rect, point: Vector): boolean {
  return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height
}

/**
 * The topmost of `placed` under a point, in canvas-element pixels; the last drawn is on top. A
 * turned label's parts are turned too, so the point is read in their own space, not by the boxes
 * around them, which overlap their neighbours'.
 */
export function labelAreaAt<T extends LabelHitArea>(
  placed: readonly T[],
  x: number,
  y: number
): T | null {
  return (
    placed.findLast(({ rect, local, inverse }) => {
      if (!rectContains(rect, { x, y })) return false
      return rectContains(local, Matrix.mapPoint(inverse, { x, y }))
    }) ?? null
  )
}
