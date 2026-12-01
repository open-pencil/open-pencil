import {
  meshCellPoint,
  meshHandleEnd,
  meshPointSides,
  type MeshGradient,
  type MeshSide
} from '@open-pencil/scene-graph/mesh'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { HANDLE_HIT_RADIUS } from '#core/constants'

/** Steps each grid edge is drawn in. */
const EDGE_STEPS = 16

/** A mesh gradient's points, grid, and the selected point's handles, on screen. */
export interface MeshHandleLayout {
  /** Every edge of the grid as a polyline. */
  edges: Vector[][]
  points: { index: number; center: Vector }[]
  /** The handles of the selected point. */
  handles: { index: number; side: MeshSide; anchor: Vector; end: Vector }[]
}

/**
 * Where a mesh's handles sit on screen: `toScreen` maps a point in the layer's pixels to screen
 * pixels, and only the point at `selected` shows its handles, as a selected point does in vector
 * editing.
 */
export function meshHandleLayout(
  mesh: MeshGradient,
  width: number,
  height: number,
  selected: number | null,
  toScreen: (local: Vector) => Vector
): MeshHandleLayout {
  const screen = (unit: Vector) => toScreen({ x: unit.x * width, y: unit.y * height })
  const along = (at: (t: number) => Vector) =>
    Array.from({ length: EDGE_STEPS + 1 }, (_, step) => screen(at(step / EDGE_STEPS)))
  const edges: Vector[][] = []
  for (let row = 0; row < mesh.rows; row++) {
    const cellRow = Math.min(row, mesh.rows - 2)
    const v = row === cellRow ? 0 : 1
    for (let column = 0; column < mesh.columns - 1; column++) {
      edges.push(along((u) => meshCellPoint(mesh, column, cellRow, u, v)))
    }
  }
  for (let column = 0; column < mesh.columns; column++) {
    const cellColumn = Math.min(column, mesh.columns - 2)
    const u = column === cellColumn ? 0 : 1
    for (let row = 0; row < mesh.rows - 1; row++) {
      edges.push(along((v) => meshCellPoint(mesh, cellColumn, row, u, v)))
    }
  }
  const points = mesh.points.map((point, index) => ({ index, center: screen(point.position) }))
  const handles =
    selected === null || !mesh.points[selected]
      ? []
      : meshPointSides(mesh, selected).map((side) => ({
          index: selected,
          side,
          anchor: screen(mesh.points[selected].position),
          end: screen(meshHandleEnd(mesh, selected, side))
        }))
  return { edges, points, handles }
}

export type MeshHit =
  | { kind: 'point'; index: number }
  | { kind: 'handle'; index: number; side: MeshSide }

/** The handle or point under `at`, handles first, then the nearest point. */
export function hitTestMeshHandles(layout: MeshHandleLayout, at: Vector): MeshHit | null {
  const distance = (point: Vector) => Math.hypot(at.x - point.x, at.y - point.y)
  for (const handle of layout.handles) {
    if (distance(handle.end) <= HANDLE_HIT_RADIUS) {
      return { kind: 'handle', index: handle.index, side: handle.side }
    }
  }
  let nearest: { index: number; distance: number } | null = null
  for (const point of layout.points) {
    const d = distance(point.center)
    if (d <= HANDLE_HIT_RADIUS && (!nearest || d < nearest.distance)) {
      nearest = { index: point.index, distance: d }
    }
  }
  return nearest ? { kind: 'point', index: nearest.index } : null
}
