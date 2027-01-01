import type { SceneGraph } from '../graph'
import { instanceLayerLineage, overrideTarget } from '../instances/addressing'
import { bindingOverrideField, hasInstanceOverride } from '../instances/overrides'
import {
  type InstanceScaleLevel,
  instanceScaleFactors,
  instanceScaleLevels
} from '../scaling/levels'
import { isTextStyleLength } from '../scaling/node'
import { scaledAtFloat32, scaledThroughFloat32 } from '../scaling/precision'
import type { SceneNode } from '../types'
import { effectBindingTarget } from './fields'

/**
 * Whether an instance around `node` declares `field` for it. An instance records what it overrides
 * at the layer's path; a copy of a nested instance declares what the instance it copies records,
 * so the copy's lineage is searched as well.
 */
function declaresOverride(
  graph: SceneGraph,
  node: SceneNode,
  field: string
): (instance: SceneNode) => boolean {
  const owners = new Set<string>()
  for (const layer of [node, ...instanceLayerLineage(graph, node)]) {
    const target = overrideTarget(graph, layer)
    if (target && hasInstanceOverride(target.owner.instanceOverrides, target.path, field))
      owners.add(target.owner.id)
  }
  return (instance) =>
    owners.size > 0 &&
    [instance, ...instanceLayerLineage(graph, instance)].some((layer) => owners.has(layer.id))
}

/**
 * The levels of the instances a binding of `field` takes, innermost first: that of the instance
 * that declares it, as an override of this layer, and of every instance outside it. A binding an
 * instance declares on a layer inside it is in that instance's component's units, which already
 * hold the scales of the instances nested inside, so those are not applied again. The outermost
 * declaration wins, as an outer override replaces an inner one; a binding no instance declares,
 * such as one the component gives, takes every instance's scale.
 */
function bindingScaleLevels(
  graph: SceneGraph,
  node: SceneNode,
  field: string
): InstanceScaleLevel[] {
  const levels = instanceScaleLevels(graph, node)
  const declares = declaresOverride(graph, node, bindingOverrideField(field))
  const declaring = levels.findLastIndex(({ instance }) => instance !== null && declares(instance))
  return levels.slice(Math.max(0, declaring))
}

/** The scales of the instances a binding of `field` takes, innermost first. */
export function bindingScaleFactors(graph: SceneGraph, node: SceneNode, field: string): number[] {
  return bindingScaleLevels(graph, node, field).map((level) => level.factor)
}

/**
 * A number a variable gives a node's `field`, in the node's units: `scale` is the binding's
 * `variableBindingScales` entry. Figma scales a bound length as it scales the length unbound, in
 * float32 one instance at a time, innermost first. A field's entry holds its own unit, such as an
 * expression's multiplier, times the scales of the instances it takes. An effect's holds its unit
 * alone and takes every instance's scale, since a file saves the scale of the instances an
 * override skips into the effect's own multiplier, which reading it divides out. The unit is
 * applied first, then each instance's scale. Rotation takes its unit alone.
 */
export function boundNumberAtScale(
  graph: SceneGraph,
  node: SceneNode,
  field: string,
  value: number,
  scale: number | undefined
): number {
  const effect = effectBindingTarget(field) !== null
  if (field === 'rotation' || (scale === undefined && !effect)) {
    return scaledAtFloat32(value, scale ?? 1)
  }
  if (effect) {
    return scaledThroughFloat32(
      scaledAtFloat32(value, scale ?? 1),
      instanceScaleFactors(graph, node)
    )
  }
  const levels = bindingScaleLevels(graph, node, field)
  const unit = Math.fround((scale ?? 1) / (levels.at(0)?.outward ?? 1))
  return scaledThroughFloat32(
    scaledAtFloat32(value, unit),
    levels.map((level) => level.factor)
  )
}

/**
 * A number a node's binding of `field` gives it, in the node's units. One its text style binds
 * (`styleBound`) is in the layer's own space, so its lengths take every instance's scale; the
 * layer's own bindings keep the units they recorded, and opacity is a fraction of a percentage.
 */
export function layerBoundNumber(
  graph: SceneGraph,
  node: SceneNode,
  field: string,
  value: number,
  styleBound: boolean
): number {
  if (styleBound) {
    return isTextStyleLength(field)
      ? scaledThroughFloat32(value, instanceScaleFactors(graph, node))
      : value
  }
  const scale = node.variableBindingScales[field]
  if (field === 'opacity') {
    return value * (scale ?? 1)
  }
  return boundNumberAtScale(graph, node, field, value, scale)
}
