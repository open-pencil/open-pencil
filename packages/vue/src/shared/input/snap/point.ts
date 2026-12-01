import { resolveEditorProfile, type Editor } from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { resolveVertexSnap, type PointSnapResult } from '#vue/shared/input/snap/resolve'

/**
 * The grid a path's points and handles land on while Snap to pixel grid is on, or null while it
 * is off: half of the profile's grid, so half pixels in a design, as Figma places them.
 */
export function pathPointGrid(editor: Editor): number | null {
  if (!editor.state.snappingPreferences.pixelGrid) return null
  return resolveEditorProfile(editor.state).snapGrid / 2
}

/** Rounds to the grid; a value halfway between two steps goes up, as in Figma. */
export function toPathGrid(value: number, grid: number): number {
  return Math.round(value / grid) * grid
}

/**
 * Where a path's point or handle lands for a cursor at `cursor`: lined up with `vertices` on each
 * axis that has one near, and on the half-pixel grid otherwise, as Figma's pen and Bend tool do.
 */
export function placePathPoint(
  cursor: Vector,
  vertices: readonly Vector[],
  editor: Editor
): PointSnapResult {
  const snap = resolveVertexSnap(cursor, vertices, editor)
  const grid = pathPointGrid(editor)
  if (grid === null) return snap
  // On one of the points: both coordinates are that point's, though only one guide shows.
  if (vertices.some((vertex) => vertex.x === snap.point.x && vertex.y === snap.point.y)) return snap
  // An axis lined up with one of the points keeps that point's coordinate.
  const lined = (axis: 'x' | 'y') =>
    snap.point[axis] !== cursor[axis] || snap.guides.some((guide) => guide.axis === axis)
  return {
    point: {
      x: lined('x') ? snap.point.x : toPathGrid(snap.point.x, grid),
      y: lined('y') ? snap.point.y : toPathGrid(snap.point.y, grid)
    },
    guides: snap.guides
  }
}
