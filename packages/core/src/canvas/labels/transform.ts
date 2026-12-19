import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { axisLengths } from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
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

/** `angle` in degrees between -180 and 180. */
function wrapped(angle: number): number {
  return ((((angle + 180) % 360) + 360) % 360) - 180
}

/** Edges this close to equally level count as equal, so rounding never swaps a label's edge. */
const LEVEL_TOLERANCE = 1e-6

/**
 * The corner a layer's label starts from, counted counterclockwise from its top left, and the
 * angle its text runs at: along the x axis, up the y axis, or back along either. An upright box
 * turns its label at 45°; a skewed one, whose edges are not square to each other, takes the more
 * level edge, so the text is never upside down.
 */
function readableCorner(world: Mat3): { corner: number; rotation: number } {
  const across = (Math.atan2(world[3], world[0]) * 180) / Math.PI
  const down = (Math.atan2(world[4], world[1]) * 180) / Math.PI
  const angles = [across, down + 180, across + 180, down].map(wrapped)
  let corner = ((Math.floor((across + 45) / 90) % 4) + 4) % 4
  for (const [index, angle] of angles.entries()) {
    if (Math.abs(angle) < Math.abs(angles[corner]) - LEVEL_TOLERANCE) corner = index
  }
  return { corner, rotation: angles[corner] }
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
  const { corner, rotation } = readableCorner(world)
  // The edges as drawn: a skewed frame around the layer stretches them.
  const lengths = axisLengths(world, Matrix.identity()) ?? { x: 1, y: 1 }
  const drawn = { width: node.width * lengths.x, height: node.height * lengths.y }
  const [width, height] =
    corner % 2 === 1 ? [drawn.height, drawn.width] : [drawn.width, drawn.height]
  // The anchor in the layer's own unit square, so it stays on a skewed layer's edges.
  const own = [
    { x: anchor.x, y: anchor.y },
    { x: anchor.y, y: 1 - anchor.x },
    { x: 1 - anchor.x, y: 1 - anchor.y },
    { x: 1 - anchor.y, y: anchor.x }
  ][corner]
  const at = Matrix.mapPoint(world, { x: own.x * node.width, y: own.y * node.height })
  return { ...at, rotation, width, height }
}

/** Where the title above a frame or component starts, the angle it runs at, and how wide it is. */
export function titleTransform(
  node: SceneNode,
  graph: SceneGraph,
  preview?: RotationPreview | null
): LabelTransform & { width: number } {
  return node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'
    ? { ...labelTransform(node, graph, preview), width: node.width }
    : frameLabelPlacement(node, graph, preview)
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
