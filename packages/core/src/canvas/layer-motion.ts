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

/** The layers as a playing timeline draws them, for what a layer takes from the ones around it. */
export function drawnLayers(
  graph: SceneGraph,
  overlays: RenderOverlays
): Pick<SceneGraph, 'getNode'> {
  if (!overlays.motion?.size) return graph
  return {
    getNode(id) {
      const node = graph.getNode(id)
      return node && animatedNode(node, overlays)
    }
  }
}

/** The layers whose paths a playing timeline changed when each renderer last drew them. */
const morphedLayers = new WeakMap<SkiaRenderer, Set<string>>()

/**
 * Readies the paths `r` keeps for a layer to draw it as `drawn`, the layer at a moment of its
 * timeline: they are kept by layer, so a moment that changes its path builds them again, and so
 * does the next moment that leaves it as it is.
 */
export function followDrawnPath(r: SkiaRenderer, node: SceneNode, drawn: SceneNode): void {
  const morphs = drawn.vectorNetwork !== node.vectorNetwork
  const morphed = morphedLayers.get(r)
  if (!morphs && !morphed?.has(node.id)) return
  r.nodePaths.invalidate(node.id)
  if (!morphs) {
    morphed?.delete(node.id)
    return
  }
  if (morphed) morphed.add(node.id)
  else morphedLayers.set(r, new Set([node.id]))
}

/** `animatedNode`, for drawing, its paths readied by `followDrawnPath`. */
export function drawnNode(r: SkiaRenderer, node: SceneNode, overlays: RenderOverlays): SceneNode {
  const drawn = animatedNode(node, overlays)
  followDrawnPath(r, node, drawn)
  return drawn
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
 * Whether a playing timeline turns or scales a layer, changes the perspective its layers are seen
 * in, or staggers its text's pieces, so it may draw past its own box.
 */
export function turnsOrScales(node: SceneNode, overlays: RenderOverlays): boolean {
  const layer = overlays.motion?.get(node.id)
  const transform = layer?.transform
  return (
    !!layer?.stagger ||
    layer?.fields.transform3d !== undefined ||
    layer?.fields.scene3d !== undefined ||
    (!!transform && (transform.rotation !== 0 || transform.scaleX !== 1 || transform.scaleY !== 1))
  )
}

/**
 * Draws a layer's own content with its strokes trimmed as a playing timeline trims them, and
 * leaves the trim as it was for what is drawn next, such as the layer's children.
 */
export function withStrokeTrim(
  r: SkiaRenderer,
  node: SceneNode,
  overlays: RenderOverlays,
  draw: () => void
): void {
  const previous = r.strokeTrim
  r.strokeTrim = overlays.motion?.get(node.id)?.trim ?? null
  try {
    draw()
  } finally {
    r.strokeTrim = previous
  }
}
