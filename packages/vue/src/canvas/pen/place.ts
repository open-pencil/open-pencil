import { minBy } from 'es-toolkit'

import type { Editor } from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { pathPointGrid, placePathPoint, toPathGrid } from '#vue/shared/input/snap/point'
import type { PointSnapResult } from '#vue/shared/input/snap/resolve'

/** The steps Shift holds the direction from the last point to, in Figma. */
const SHIFT_ANGLE_STEP = Math.PI / 12

/**
 * The point on the ray from `from` along `direction` nearest `distance` from it where x or y is on
 * the grid: Figma moves a Shift-placed point along its direction until one of them lands there,
 * whichever is the shorter move, and leaves the other where the direction puts it.
 */
function slideToGrid(from: Vector, direction: Vector, distance: number, grid: number): Vector {
  const candidates = (['x', 'y'] as const).flatMap((axis) =>
    Math.abs(direction[axis]) < 1e-9
      ? []
      : [(toPathGrid(from[axis] + direction[axis] * distance, grid) - from[axis]) / direction[axis]]
  )
  const nearest = minBy(candidates, (t) => Math.abs(t - distance)) ?? distance
  return { x: from.x + direction.x * nearest, y: from.y + direction.y * nearest }
}

/** The cursor held to the nearest 15° direction from `from`, as Shift does in Figma. */
function constrainedPoint(from: Vector, cursor: Vector, grid: number | null): Vector {
  const angle = Math.atan2(cursor.y - from.y, cursor.x - from.x)
  const held = Math.round(angle / SHIFT_ANGLE_STEP) * SHIFT_ANGLE_STEP
  const direction = { x: Math.cos(held), y: Math.sin(held) }
  const distance = (cursor.x - from.x) * direction.x + (cursor.y - from.y) * direction.y
  if (grid === null) {
    return { x: from.x + direction.x * distance, y: from.y + direction.y * distance }
  }
  return slideToGrid(from, direction, distance, grid)
}

/**
 * Where the pen's next point lands for a cursor at `cursor`. Lined up with the path's own points
 * on each axis that has one near, and on the half-pixel grid otherwise; with Shift, on the nearest
 * 15° direction from the last point instead (Figma, #2479).
 */
export function placePenPoint(
  cursor: Vector,
  vertices: readonly Vector[],
  editor: Editor,
  shift: boolean
): PointSnapResult {
  const last = editor.state.penState?.vertices.at(-1)
  if (shift && last) {
    return { point: constrainedPoint(last, cursor, pathPointGrid(editor)), guides: [] }
  }
  return placePathPoint(cursor, vertices, editor)
}
