import type { SceneGraph } from '#scene-graph/graph'
import { scaleFieldValue } from '#scene-graph/scaling/node'
import type { SceneNode } from '#scene-graph/types'
import { scaleVariableBindingUnits } from '#scene-graph/variables/units'

// The values instance overrides hold: what a layer shows, in its component's own space.
import { isRecord } from '@open-pencil/std/records'

import { INSTANCE_OVERRIDE_FIELDS } from '../fields'
import { instanceLayerId, parseOverridePathKey } from '../layer-ids'
import {
  claimsEveryBinding,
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
 * Fields whose recorded value a copy does not take: its size follows from layout and
 * constraints once it is placed, and its bindings are kept or followed binding by binding
 * (`syncBindingFields`).
 */
const UNAPPLIED_FIELDS: ReadonlySet<string> = new Set(['width', 'height', 'boundVariables'])

const APPLIED_FIELDS: ReadonlySet<string> = new Set(
  INSTANCE_OVERRIDE_FIELDS.filter((field) => !UNAPPLIED_FIELDS.has(field))
)

/**
 * Bound fields whose recorded value wins over their variable: an outer instance's edit of bound
 * text or visibility holds as a sync keeps it.
 */
const OVERRIDING_BOUND_FIELDS: ReadonlySet<string> = new Set(['text', 'visible'])

/**
 * What a copy shows of the values its owner records for it, at `componentScale`: every recorded
 * field it takes, except those `kept` by something else, such as a component property, and
 * those bound to a variable in `boundVariables`, which show what the variable resolves to,
 * other than text and visibility.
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
    if (value === undefined || !APPLIED_FIELDS.has(field)) continue
    if (kept(field)) continue
    if (Object.hasOwn(boundVariables, field) && !OVERRIDING_BOUND_FIELDS.has(field)) continue
    const key = field as keyof SceneNode
    Reflect.set(changes, key, appliedOverrideValue(key, value, componentScale))
  }
  return changes
}

/**
 * The bindings a copy shows of `layer`'s, its layer's at the copy's `componentScale`, with those
 * its owner records: a recorded variable replaces the layer's, and null removes the binding with
 * its unit scale, as a sync keeps the bindings a copy holds (`syncBindingFields`). Undefined when
 * the owner records no binding.
 */
export function recordedBindingChanges(
  overridden: ReadonlyMap<InstanceOverrideField, unknown>,
  layer: SceneNode,
  componentScale: number
): Pick<SceneNode, 'boundVariables' | 'variableBindingScales'> | undefined {
  let changes: Pick<SceneNode, 'boundVariables' | 'variableBindingScales'> | undefined
  // A record of every binding, as design JSX writes, replaces the layer's, unless the owner
  // records single bindings beside it, as a sync keeps them (`bindingProtection`).
  const whole = overridden.get('boundVariables')
  const entries: [string | null, unknown][] = []
  if (isRecord(whole) && claimsEveryBinding(overridden.keys())) {
    for (const field of Object.keys(layer.boundVariables))
      if (!Object.hasOwn(whole, field)) entries.push([field, null])
    for (const [field, value] of Object.entries(whole)) entries.push([field, value])
  }
  for (const [key, value] of overridden) entries.push([overriddenBindingField(key), value])
  for (const [field, value] of entries) {
    if (field === null || (value !== null && typeof value !== 'string')) continue
    changes ??= {
      boundVariables: { ...layer.boundVariables },
      variableBindingScales: { ...layer.variableBindingScales }
    }
    const { boundVariables, variableBindingScales } = changes
    if (value === null) {
      Reflect.deleteProperty(boundVariables, field)
      Reflect.deleteProperty(variableBindingScales, field)
      continue
    }
    boundVariables[field] = value
    // A field the layer binds keeps its unit scale; another takes the copy's, as a bound one would.
    if (Object.hasOwn(layer.boundVariables, field)) continue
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
