import type { SceneGraph } from '../graph'
import { findInstanceAncestor } from '../instances/main-component'
import type { SceneNode } from '../types'

/**
 * An instance a layer is inside, or is, with the scale that instance alone applies. A layer that
 * left its instance, as a detached one's layers do, keeps the scale it recorded as one more level
 * outside them, with no instance.
 */
export interface InstanceScaleLevel {
  instance: SceneNode | null
  factor: number
}

/**
 * The scale `instance` applies to its component, as its record stores `uniformScaleFactor`: its
 * `componentScale` holds the product down to itself, so the enclosing instance's is divided out.
 * The product carries a double's rounding, which rounding to single precision removes.
 */
export function ownInstanceScale(graph: SceneGraph, instance: SceneNode): number {
  const enclosing = instance.parentId ? findInstanceAncestor(graph, instance.parentId) : undefined
  return Math.fround(instance.componentScale / (enclosing?.componentScale ?? 1))
}

/**
 * The instances `node` is inside, itself first if it is one, innermost first. `node` may be a copy
 * with changes not yet written, such as a scale a sync gives it; its ancestors are read from the
 * graph.
 */
export function instanceScaleLevels(graph: SceneGraph, node: SceneNode): InstanceScaleLevel[] {
  const levels: InstanceScaleLevel[] = []
  const enclosing = (layer: SceneNode) =>
    layer.parentId ? findInstanceAncestor(graph, layer.parentId) : undefined
  let instance = node.type === 'INSTANCE' ? node : enclosing(node)
  let product = 1
  while (instance) {
    const factor = ownInstanceScale(graph, instance)
    levels.push({ instance, factor })
    product *= factor
    instance = enclosing(instance)
  }
  const recorded = Math.fround(node.componentScale / product)
  if (recorded !== 1) levels.push({ instance: null, factor: recorded })
  return levels
}

/** The scales of the instances `node` is inside, innermost first, as Figma applies them. */
export function instanceScaleFactors(graph: SceneGraph, node: SceneNode): number[] {
  return instanceScaleLevels(graph, node).map((level) => level.factor)
}
