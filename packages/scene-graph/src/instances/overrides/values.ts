// The values instance overrides hold: what a layer shows, in its component's own space.
import type { SceneGraph } from '#scene-graph/graph'
import { scaleFieldValue } from '#scene-graph/scaling/node'
import type { SceneNode } from '#scene-graph/types'
import { scaleVariableBindingUnits } from '#scene-graph/variables/units'

import { appliesRecordedValue } from '../fields'
import { instanceLayerId, parseOverridePathKey } from '../layer-ids'
import {
  overriddenAssignmentId,
  overriddenBindingField,
  variableModeOverrideCollection,
  type InstanceOverrideField
} from './index'

function isNodeField(node: SceneNode, field: InstanceOverrideField): field is keyof SceneNode {
  return Object.hasOwn(node, field)
}

/**
 * The value an override of `field` records for `node`: what the layer shows now, without its
 * `componentScale`, so it holds however the instance is scaled later. A claim on one binding,
 * mode, or property value records that entry, null when the layer has none; a field that names
 * nothing on the layer records no value. Layer values are replaced rather than written into, so
 * an unscaled one is shared, not copied.
 */
export function layerOverrideValue(node: SceneNode, field: InstanceOverrideField): unknown {
  const binding = overriddenBindingField(field)
  if (binding !== null) return node.boundVariables[binding] ?? null
  const collection = variableModeOverrideCollection(field)
  if (collection !== undefined) return node.variableModes[collection] ?? null
  const property = overriddenAssignmentId(field)
  if (property !== undefined) return node.componentPropertyAssignments[property] ?? null
  if (!isNodeField(node, field)) return undefined
  return scaleFieldValue(field, node[field], 1 / node.componentScale)
}

/**
 * A recorded value as a layer drawn at `componentScale` shows it. Like layer values, recorded
 * ones are replaced rather than written into, so an unscaled one is shared, not copied.
 */
export function appliedOverrideValue<K extends keyof SceneNode>(
  field: K,
  value: unknown,
  componentScale: number
): SceneNode[K] {
  return scaleFieldValue(field, value as SceneNode[K], componentScale)
}

/**
 * What a copy shows of the values its owner records for it, at `componentScale`: every recorded
 * field it takes, except those `kept` by something else, such as a component property, and
 * those bound to a variable in `boundVariables`, which show what the variable resolves to.
 */
export function overrideValueChanges(
  overridden: ReadonlyMap<InstanceOverrideField, unknown>,
  componentScale: number,
  boundVariables: SceneNode['boundVariables'],
  kept: (field: string) => boolean = () => false
): Partial<SceneNode> {
  const changes: Partial<SceneNode> = {}
  if (overridden.size === 0) return changes
  for (const [field, value] of overridden) {
    if (value === undefined || !appliesRecordedValue(field)) continue
    if (Object.hasOwn(boundVariables, field) || kept(field)) continue
    const key = field as keyof SceneNode
    Reflect.set(changes, key, appliedOverrideValue(key, value, componentScale))
  }
  return changes
}

type Bindings = Pick<SceneNode, 'boundVariables' | 'variableBindingScales'>

/**
 * The bindings a copy shows with those its owner records over `base`, the bindings it would show
 * otherwise: `layer`'s, the layer it copies at the copy's `componentScale`, for a new copy, or
 * what a sync keeps of its own (`syncBindingFields`). A recorded variable replaces the binding,
 * and null removes it with its unit scale. Undefined when the owner records no binding.
 */
export function recordedBindingChanges(
  overridden: ReadonlyMap<InstanceOverrideField, unknown>,
  layer: SceneNode,
  componentScale: number,
  base: Bindings = layer
): Bindings | undefined {
  let changes: Bindings | undefined
  for (const [key, value] of overridden) {
    const field = overriddenBindingField(key)
    if (field === null || (value !== null && typeof value !== 'string')) continue
    changes ??= {
      boundVariables: { ...base.boundVariables },
      variableBindingScales: { ...base.variableBindingScales }
    }
    const { boundVariables, variableBindingScales } = changes
    if (value === null) {
      Reflect.deleteProperty(boundVariables, field)
      Reflect.deleteProperty(variableBindingScales, field)
      continue
    }
    boundVariables[field] = value
    // A field already bound keeps its unit scale; another takes the copy's, as a bound one would.
    if (base.variableBindingScales[field] !== undefined) continue
    if (Object.hasOwn(layer.boundVariables, field)) {
      const own = layer.variableBindingScales[field]
      if (own !== undefined) variableBindingScales[field] = own
      continue
    }
    const unbound = { ...layer, boundVariables: { [field]: value }, variableBindingScales: {} }
    const scale = scaleVariableBindingUnits(unbound, componentScale).variableBindingScales?.[field]
    if (scale === undefined) Reflect.deleteProperty(variableBindingScales, field)
    else variableBindingScales[field] = scale
  }
  return changes
}

/**
 * Takes the values `instance` records for the layers inside it from those layers. A reader
 * records which fields a file overrides while it builds the copies, before later passes, such
 * as resolving style references and bindings, settle what the layers show.
 */
export function takeOverrideValuesFromLayers(graph: SceneGraph, instance: SceneNode): void {
  for (const [key, fields] of instance.instanceOverrides.layers) {
    const layer = graph.getNode(instanceLayerId(instance.id, parseOverridePathKey(key)))
    if (!layer) continue
    for (const field of fields.keys()) {
      const value = layerOverrideValue(layer, field)
      if (value !== undefined) fields.set(field, value)
    }
  }
  for (const field of instance.instanceOverrides.self.keys()) {
    const value = layerOverrideValue(instance, field)
    if (value !== undefined) instance.instanceOverrides.self.set(field, value)
  }
}
