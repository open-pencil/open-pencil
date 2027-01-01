// Where a layer and its children are drawn, composed on the way down the tree.
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix, isTransformed } from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { isTilted, layerTilt, type LayerTilt } from '@open-pencil/scene-graph/transform3d'

import { nodeOrientationMatrix, projectedNode } from '#core/geometry'

import { drawnLayers, layerMotionMatrix, turnsOrScales } from './layer-motion'
import type { RenderOverlays } from './renderer/skia'

/**
 * The frame a node's children are placed in, composed on the way down: null while every ancestor
 * is an unrotated, unflipped translation, which `absX`/`absY` carry more cheaply; from the first
 * transformed layer on, its world matrix, so no node below it walks to the root to find its own.
 */
function childFrame(
  frame: Mat3 | null,
  node: SceneNode,
  parentAbsX: number,
  parentAbsY: number,
  preview?: RenderOverlays['rotationPreview']
): Mat3 | null {
  const projected = projectedNode(node, preview)
  if (frame) return Matrix.multiply(frame, getNodeLocalMatrix(projected))
  if (!isTransformed(projected)) return null
  return Matrix.multiply(Matrix.translated(parentAbsX, parentAbsY), getNodeLocalMatrix(projected))
}

/**
 * The frame a layer's children are placed in as a presentation or a playing timeline draws them:
 * moved, turned and scaled with the layer, so they are culled where they land. A layer that is only
 * moved and has no transform of its own or above it keeps the cheaper `absX`/`absY` placement.
 */
export function animatedChildFrame(
  frame: Mat3 | null,
  node: SceneNode,
  parentAbsX: number,
  parentAbsY: number,
  overlays: RenderOverlays
): Mat3 | null {
  const motion = layerMotionMatrix(node, overlays)
  const projected = projectedNode(node, overlays.rotationPreview)
  if (!motion || (!frame && !isTransformed(projected) && !turnsOrScales(node, overlays)))
    return childFrame(frame, node, parentAbsX, parentAbsY, overlays.rotationPreview)
  return Matrix.multiply(
    frame ?? Matrix.translated(parentAbsX, parentAbsY),
    Matrix.translated(projected.x, projected.y),
    motion,
    getNodeLocalMatrix(projected, { x: 0, y: 0 })
  )
}

/** The node's world matrix from its frame, or from its absolute position when it has none. */
export function worldMatrixIn(
  frame: Mat3 | null,
  node: SceneNode,
  parentAbsX: number,
  parentAbsY: number,
  preview?: RenderOverlays['rotationPreview']
): Mat3 {
  return (
    childFrame(frame, node, parentAbsX, parentAbsY, preview) ??
    Matrix.translated(parentAbsX + node.x, parentAbsY + node.y)
  )
}

/**
 * How a layer's 3D transform changes where it is drawn, over where a timeline or a turn being
 * previewed has it; null for a layer without one.
 */
export function drawnTilt(
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays
): LayerTilt | null {
  if (!isTilted(node)) return null
  const projected = projectedNode(node, overlays.rotationPreview)
  return layerTilt(drawnLayers(graph, overlays), projected, drawnLocalMatrix(projected, overlays))
}

/** A layer's matrix in its parent's axes, as a presentation or a playing timeline draws it. */
export function drawnLocalMatrix(node: SceneNode, overlays: RenderOverlays): Mat3 {
  const motion = layerMotionMatrix(node, overlays)
  if (!motion) return getNodeLocalMatrix(node)
  const corner = Matrix.translated(node.x, node.y)
  return Matrix.multiply(corner, motion, nodeOrientationMatrix(node))
}

/** The frame a tilted layer is placed in: its parent's, tilted with it, which all it draws follows. */
export function tiltedFrame(
  tilt: LayerTilt | null,
  frame: Mat3 | null,
  parentAbsX: number,
  parentAbsY: number
): Mat3 | null {
  if (!tilt) return frame
  return Matrix.multiply(frame ?? Matrix.translated(parentAbsX, parentAbsY), tilt.matrix)
}

/** A frame moved as far as a presentation or a playing timeline moves the layer in it. */
export function movedFrame(frame: Mat3 | null, { x, y }: Vector): Mat3 | null {
  return frame && (x !== 0 || y !== 0) ? Matrix.multiply(frame, Matrix.translated(x, y)) : frame
}
