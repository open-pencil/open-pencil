import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import {
  createSceneGeometry,
  viewportMatrix,
  type MotionView,
  type RotationPreview,
  type ViewportTransform
} from '#core/geometry'

/** Labels use a world-space anchor and orientation, but retain screen-sized typography. */
export function labelTransform(
  node: SceneNode,
  graph: SceneGraph,
  preview: RotationPreview | null | undefined,
  anchor: Vector = { x: 0, y: 0 }
) {
  const world = createSceneGeometry(graph, preview).unreflectedWorldMatrix(node)
  return {
    ...Matrix.mapPoint(world, anchor),
    rotation: (Math.atan2(world[3], world[0]) * 180) / Math.PI
  }
}

/**
 * Choose the most horizontal pair of edges, with left-to-right screen text.
 * The anchor uses normalized coordinates within that readable rectangle.
 */
export function frameLabelPlacement(
  source: SceneNode,
  graph: SceneGraph,
  preview: RotationPreview | null | undefined,
  anchor: Vector = { x: 0, y: 0 },
  motion?: MotionView
) {
  const geometry = createSceneGeometry(graph, preview, motion)
  // Placed on the layer as drawn: an open timeline's move, turn and size included.
  const node = geometry.node(source)
  const world = geometry.unreflectedWorldMatrix(source)
  const orientation = (Math.atan2(world[3], world[0]) * 180) / Math.PI
  const turns = Math.floor((orientation + 45) / 90)
  const corner = ((turns % 4) + 4) % 4
  const sideways = corner % 2 === 1
  const [width, height] = sideways ? [node.height, node.width] : [node.width, node.height]
  // The anchor in the layer's own unit square, so it stays on a skewed layer's edges.
  const own = [
    { x: anchor.x, y: anchor.y },
    { x: anchor.y, y: 1 - anchor.x },
    { x: 1 - anchor.x, y: 1 - anchor.y },
    { x: 1 - anchor.y, y: anchor.x }
  ][corner]
  // Text runs along the layer's x axis, or its y axis when that is the readable one.
  const along = sideways ? Math.atan2(world[4], world[1]) : Math.atan2(world[3], world[0])
  const degrees = (along * 180) / Math.PI + (corner === 1 || corner === 2 ? 180 : 0)
  const rotation = ((((degrees + 180) % 360) + 360) % 360) - 180
  const at = Matrix.mapPoint(world, { x: own.x * node.width, y: own.y * node.height })
  return { ...at, rotation, width, height }
}

type LabelTransform = ReturnType<typeof labelTransform>

function labelWorldMatrix(transform: LabelTransform, zoom: number) {
  return Matrix.multiply(
    Matrix.multiply(
      Matrix.translated(transform.x, transform.y),
      Matrix.rotated((transform.rotation * Math.PI) / 180)
    ),
    Matrix.scaled(1 / zoom, 1 / zoom)
  )
}

/**
 * Where a label draws on screen. An upright label starts on a whole pixel, so its text is crisp
 * and lines up with the field that renames it, which the page also places on whole pixels.
 */
export function labelScreenMatrix(transform: LabelTransform, viewport: ViewportTransform) {
  const matrix = Matrix.multiply(
    viewportMatrix(viewport),
    labelWorldMatrix(transform, viewport.zoom)
  )
  const upright = Math.abs(matrix[1]) < 1e-9 && Math.abs(matrix[3]) < 1e-9
  if (!upright) return matrix
  const snapped = [...matrix] as typeof matrix
  snapped[2] = Math.round(matrix[2])
  snapped[5] = Math.round(matrix[5])
  return snapped
}

export function labelLocalPoint(
  transform: LabelTransform,
  zoom: number,
  worldPoint: Vector
): Vector | null {
  const inverse = Matrix.invert(labelWorldMatrix(transform, zoom))
  return inverse ? Matrix.mapPoint(inverse, worldPoint) : null
}
