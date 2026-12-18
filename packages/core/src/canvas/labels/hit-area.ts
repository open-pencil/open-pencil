import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { maxOf, minOf } from '@open-pencil/std/arrays'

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

/** Where a rectangle drawn under `matrix` is on the canvas element, as the box around it. */
export function screenRect(matrix: Mat3, local: Rect): Rect {
  const corners = [
    Matrix.mapPoint(matrix, { x: local.x, y: local.y }),
    Matrix.mapPoint(matrix, { x: local.x + local.width, y: local.y }),
    Matrix.mapPoint(matrix, { x: local.x, y: local.y + local.height }),
    Matrix.mapPoint(matrix, { x: local.x + local.width, y: local.y + local.height })
  ]
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const x = minOf(xs)
  const y = minOf(ys)
  return { x, y, width: maxOf(xs) - x, height: maxOf(ys) - y }
}

/** Where `local`, drawn in a label's space under `matrix`, is for hit testing; null if flat. */
export function labelHitArea(matrix: Mat3, local: Rect): LabelHitArea | null {
  const inverse = Matrix.invert(matrix)
  return inverse && { rect: screenRect(matrix, local), local, inverse }
}

function contains({ x, y, width, height }: Rect, px: number, py: number): boolean {
  return px >= x && px <= x + width && py >= y && py <= y + height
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
      if (!contains(rect, x, y)) return false
      const point = Matrix.mapPoint(inverse, { x, y })
      return contains(local, point.x, point.y)
    }) ?? null
  )
}
