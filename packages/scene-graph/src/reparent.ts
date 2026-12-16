import { axisLengths, localTransformFromWorld } from './coordinate'
import type { Mat3 } from './matrix'
import { resizedGeometryChanges } from './resize'
import type { SceneNode } from './types'

/** Layers whose size alone is their shape, so a stretch along their axes is a new size. */
const STRETCHED_BY_SIZE = new Set<SceneNode['type']>([
  'FRAME',
  'RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'VECTOR'
])

/**
 * What keeps a layer where it is drawn, at `world`, once it sits under a parent at `parentWorld`.
 * Entering or leaving a skewed frame stretches a turned layer along its axes. Figma keeps that in
 * the layer's matrix; here the matrix keeps its axes' length, so a shape takes the stretch as its
 * size, its corner radii and stroke weight as they were, as after a resize. Text and layers with children have no size that would stretch what they hold, so they
 * keep their size.
 */
export function reparentedChanges(
  node: SceneNode,
  world: Mat3,
  parentWorld: Mat3
): Partial<SceneNode> | null {
  const lengths = axisLengths(world, parentWorld)
  const stretched = lengths !== null && (lengths.x !== 1 || lengths.y !== 1)
  if (!stretched || !STRETCHED_BY_SIZE.has(node.type) || node.childIds.length > 0) {
    return localTransformFromWorld(node, world, parentWorld)
  }
  const width = settled(node.width * lengths.x)
  const height = settled(node.height * lengths.y)
  const transform = localTransformFromWorld({ ...node, width, height }, world, parentWorld)
  if (!transform) return null
  return { ...transform, width, height, ...resizedGeometryChanges(node, node, width, height) }
}

/** A size without the rounding that moving into a skewed frame and back out leaves. */
function settled(size: number): number {
  return Math.round(size * 1e6) / 1e6
}
