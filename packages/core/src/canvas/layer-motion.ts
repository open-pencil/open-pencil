import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { MotionTransform } from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import type { RenderOverlays } from '#core/canvas/renderer/types'

/** Whether a presentation keeps the layer off its slide for now, as its build has not brought it on. */
export function heldBackByMotion(node: SceneNode, overlays: RenderOverlays): boolean {
  return overlays.layerMotion?.get(node.id)?.opacity === 0
}

/** A layer as a playing timeline draws it at the moment: with the fields its keyframes change. */
export function animatedNode(node: SceneNode, overlays: RenderOverlays): SceneNode {
  const animated = overlays.motion?.get(node.id)
  return animated ? { ...node, ...animated.fields } : node
}

/**
 * Moves the canvas to where a presentation or a playing timeline draws an animating layer,
 * turned and scaled about its centre, and gives its opacity.
 */
export function applyLayerMotion(
  canvas: Canvas,
  node: SceneNode,
  overlays: RenderOverlays
): number {
  const motion = overlays.layerMotion?.get(node.id)
  if (motion) canvas.translate(motion.x, motion.y)
  const transform = overlays.motion?.get(node.id)?.transform
  if (transform) canvas.concat(motionMatrix(node, transform))
  return motion ? node.opacity * motion.opacity : node.opacity
}

/** A motion transform as a matrix in the layer's parent space, placed at the layer's corner. */
function motionMatrix(node: SceneNode, transform: MotionTransform): Mat3 {
  const center = Matrix.mapPoint(getNodeLocalMatrix(node, { x: 0, y: 0 }), {
    x: node.width / 2,
    y: node.height / 2
  })
  return Matrix.multiply(
    Matrix.translated(transform.x, transform.y),
    Matrix.rotated((transform.rotation * Math.PI) / 180, center.x, center.y),
    Matrix.scaled(transform.scaleX, transform.scaleY, center.x, center.y)
  )
}

/** How far a presentation or a playing timeline moves an animating layer from where it is. */
export function layerMotionOffset(node: SceneNode, overlays: RenderOverlays): Vector {
  const motion = overlays.layerMotion?.get(node.id)
  const transform = overlays.motion?.get(node.id)?.transform
  return {
    x: (motion?.x ?? 0) + (transform?.x ?? 0),
    y: (motion?.y ?? 0) + (transform?.y ?? 0)
  }
}

/**
 * Where a presentation or a playing timeline moves, turns and scales a layer, as a matrix in its
 * parent's space placed at the layer's corner: null while nothing moves it.
 */
export function layerMotionMatrix(node: SceneNode, overlays: RenderOverlays): Mat3 | null {
  const motion = overlays.layerMotion?.get(node.id)
  const transform = overlays.motion?.get(node.id)?.transform
  if (!motion && !transform) return null
  const moved = Matrix.translated(motion?.x ?? 0, motion?.y ?? 0)
  return transform ? Matrix.multiply(moved, motionMatrix(node, transform)) : moved
}

/** The ancestors of the layers a motion map moves, by the map, built once for each frame drawn. */
const movingAncestors = new WeakMap<ReadonlyMap<string, unknown>, Set<string>>()

function ancestorsOf(graph: SceneGraph, moving: ReadonlyMap<string, unknown>): Set<string> {
  const known = movingAncestors.get(moving)
  if (known) return known
  const ancestors = new Set<string>()
  for (const id of moving.keys())
    for (let parentId = graph.getNode(id)?.parentId; parentId && !ancestors.has(parentId);) {
      ancestors.add(parentId)
      parentId = graph.getNode(parentId)?.parentId
    }
  movingAncestors.set(moving, ancestors)
  return ancestors
}

/**
 * Whether a presentation or a playing timeline animates a layer inside `node`, which may then
 * draw outside the subtree's stored bounds.
 */
export function holdsMovingLayer(
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays
): boolean {
  const { motion, layerMotion } = overlays
  return (
    (!!motion?.size && ancestorsOf(graph, motion).has(node.id)) ||
    (!!layerMotion?.size && ancestorsOf(graph, layerMotion).has(node.id))
  )
}

/**
 * Whether a playing timeline turns or scales a layer, or staggers its text's pieces, so it may
 * draw past its own box.
 */
export function turnsOrScales(node: SceneNode, overlays: RenderOverlays): boolean {
  const layer = overlays.motion?.get(node.id)
  const transform = layer?.transform
  return (
    !!layer?.stagger ||
    (!!transform && (transform.rotation !== 0 || transform.scaleX !== 1 || transform.scaleY !== 1))
  )
}

/**
 * Draws a layer's own content at the moment a playing timeline draws it: its strokes trimmed as
 * the timeline trims them, and a paint that plays, such as a Lottie animation, at that moment.
 * Leaves both as they were for what is drawn next, such as the layer's children.
 */
export function withLayerMoment(
  r: SkiaRenderer,
  node: SceneNode,
  overlays: RenderOverlays,
  draw: () => void
): void {
  const previous = { trim: r.strokeTrim, time: r.layerTime }
  const animated = overlays.motion?.get(node.id)
  r.strokeTrim = animated?.trim ?? null
  r.layerTime = animated?.time ?? null
  try {
    draw()
  } finally {
    r.strokeTrim = previous.trim
    r.layerTime = previous.time
  }
}
