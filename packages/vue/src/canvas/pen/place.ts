import { minBy } from 'es-toolkit'

import { resolveEditorProfile, type Editor } from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { resolveVertexSnap, type PointSnapResult } from '#vue/shared/input/snap/resolve'

/** The steps Shift holds the direction from the last point to, in Figma. */
const SHIFT_ANGLE_STEP = Math.PI / 12

/**
 * The grid a pen point lands on while Snap to pixel grid is on, or null while it is off: half of
 * the profile's grid, so half pixels in a design, as Figma places pen points.
 */
function penGrid(editor: Editor): number | null {
  if (!editor.state.snappingPreferences.pixelGrid) return null
  return resolveEditorProfile(editor.state).snapGrid / 2
}

/** Rounds to the grid; a value halfway between two steps goes up, as in Figma. */
function toGrid(value: number, grid: number): number {
  return Math.round(value / grid) * grid
}

/**
 * The point on the ray from `from` along `direction` nearest `distance` from it where x or y is on
 * the grid: Figma moves a Shift-placed point along its direction until one of them lands there,
 * whichever is the shorter move, and leaves the other where the direction puts it.
 */
function slideToGrid(from: Vector, direction: Vector, distance: number, grid: number): Vector {
  const candidates = (['x', 'y'] as const).flatMap((axis) =>
    Math.abs(direction[axis]) < 1e-9
      ? []
      : [(toGrid(from[axis] + direction[axis] * distance, grid) - from[axis]) / direction[axis]]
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
  const grid = penGrid(editor)
  const last = editor.state.penState?.vertices.at(-1)
  if (shift && last) return { point: constrainedPoint(last, cursor, grid), guides: [] }

  const snap = resolveVertexSnap(cursor, vertices, editor)
  if (grid === null) return snap
  // On one of the path's points: both coordinates are that point's, though only one guide shows.
  if (vertices.some((vertex) => vertex.x === snap.point.x && vertex.y === snap.point.y)) return snap
  // An axis lined up with one of the path's points keeps that point's coordinate.
  const lined = (axis: 'x' | 'y') =>
    snap.point[axis] !== cursor[axis] || snap.guides.some((guide) => guide.axis === axis)
  return {
    point: {
      x: lined('x') ? snap.point.x : toGrid(snap.point.x, grid),
      y: lined('y') ? snap.point.y : toGrid(snap.point.y, grid)
    },
    guides: snap.guides
  }
}
