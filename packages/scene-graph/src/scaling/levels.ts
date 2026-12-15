import type { SceneGraph } from '../graph'
import { findInstanceAncestor } from '../instances/main-component'
import type { SceneNode } from '../types'

/**
 * An instance a layer is inside, or is, with the scale that instance alone applies. A layer that
 * left its instance, as a detached one's layers do, keeps the scale it recorded as one more level
 * inside them, with no instance: that scale reached the layer before any instance placed it. `outward` is the scale this level and every level outside it
 * apply together, at the double precision the layer's `componentScale` keeps it.
 */
export interface InstanceScaleLevel {
  instance: SceneNode | null
  factor: number
  outward: number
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
 * The levels `node` is scaled through, innermost first: the scale it recorded beyond its instances,
 * if any, then the instances it is inside, itself first if it is one. `node` may be a copy
 * with changes not yet written, such as a scale a sync gives it; its ancestors are read from the
 * graph. The scale a layer records beyond its instances is its `componentScale` over the innermost
 * instance's, both doubles, so their rounding is not taken for a level; the instances' factors
 * are rounded to single precision one by one and their product is not compared with it. The walk
 * takes at most as many instances as the graph holds, so a parent cycle in bad data ends it.
 */
export function instanceScaleLevels(graph: SceneGraph, node: SceneNode): InstanceScaleLevel[] {
  const instances: SceneNode[] = []
  const enclosing = (layer: SceneNode) =>
    layer.parentId ? findInstanceAncestor(graph, layer.parentId) : undefined
  let instance = node.type === 'INSTANCE' ? node : enclosing(node)
  while (instance && instances.length < graph.nodes.size) {
    instances.push(instance)
    instance = enclosing(instance)
  }
  const innermost = instances.at(0)?.componentScale ?? 1
  const beyond = node.componentScale / innermost
  const levels: InstanceScaleLevel[] = instances.map((level) => ({
    instance: level,
    factor: ownInstanceScale(graph, level),
    outward: level.componentScale
  }))
  const recorded = Math.fround(beyond)
  if (recorded !== 1) {
    levels.unshift({ instance: null, factor: recorded, outward: node.componentScale })
  }
  return levels
}

/** The scales of the instances `node` is inside, innermost first, as Figma applies them. */
export function instanceScaleFactors(graph: SceneGraph, node: SceneNode): number[] {
  return instanceScaleLevels(graph, node).map((level) => level.factor)
}
