// What the instances around a layer claim when its bindings change.
import { compact, uniq } from 'es-toolkit/array'

import type { SceneGraph } from '../graph'
import { findInstanceAncestor, forgetInstanceOverride, recordInstanceOverride } from '../instances'
import { hasInstanceOverride } from '../instances/enclosing-overrides'
import { INSTANCE_OVERRIDE_FIELDS } from '../instances/fields'
import { bindingOverrideField, setInstanceOverride } from '../instances/overrides'
import type { SceneNode } from '../types'
import { variableBindingOwner } from './bindings'
import type { SideField, SidedField } from './sides'

/**
 * What a binding change does to the value an instance kept for the field: `keep` claims the value
 * the layer shows, `forget` drops a kept value so the new binding sets it.
 */
type KeptValue = 'keep' | 'forget'

function isInstanceOverrideField(field: string): boolean {
  return (INSTANCE_OVERRIDE_FIELDS as readonly string[]).includes(field)
}

/**
 * Marks the bindings of a layer inside an instance as the instance's own. Each field named is
 * claimed alone, so the layer's other bindings keep following their components, as Figma claims
 * only the paint or effect a script edits; with no field named the whole binding map is claimed.
 */
export function claimInstanceBindings(
  graph: SceneGraph,
  nodeId: string,
  fields: readonly string[] = [],
  kept?: KeptValue
): void {
  const node = graph.nodes.get(nodeId)
  if (!node) return

  const owner = variableBindingOwner(graph, node)
  if (owner.type !== 'INSTANCE') return
  const nearest = findInstanceAncestor(graph, nodeId)
  const claiming = uniq(compact([nearest, owner]))
  const instances = claiming.filter((x) => x.id !== nodeId)
  for (const instance of instances) graph.willChangeNode(instance)
  // Rebinding replaces the visible text override, not the label saved under the binding.
  if (fields.includes('text') && kept === 'forget' && hasInstanceOverride(graph, nodeId, 'text'))
    setInstanceOverride(owner.instanceOverrides, owner.id, nodeId, 'textFallback', node.text)
  if (fields.includes('text') && kept === 'keep')
    forgetInstanceOverride(graph, nodeId, 'textFallback')
  for (const instance of claiming) {
    const state = instance.instanceOverrides
    setInstanceOverride(state, instance.id, nodeId, 'boundVariables')
    for (const field of fields) {
      setInstanceOverride(
        state,
        instance.id,
        nodeId,
        bindingOverrideField(field),
        node.boundVariables[field] ?? null
      )
      // An unbound layer keeps the value it showed, which a component change then leaves alone,
      // as Figma claims the field with the binding (live: unbinding an instance layer's opacity).
      if (kept === 'keep' && isInstanceOverrideField(field))
        setInstanceOverride(state, instance.id, nodeId, field)
    }
  }
  for (const instance of instances)
    graph.updateNode(instance.id, { instanceOverrides: instance.instanceOverrides })
  // A new binding replaces a value the layer kept, on every instance around it that kept one, as
  // a swap moves a kept value to the instance it swapped.
  if (kept === 'forget')
    for (const field of fields.filter(isInstanceOverrideField))
      forgetInstanceOverride(graph, nodeId, field)
}

/** How far apart a side and its component's can be from scaling alone, relative to their size. */
const ROUNDOFF = 1e-9

function sameValue(a: number, b: number): boolean {
  return Math.abs(a - b) <= ROUNDOFF * Math.max(1, Math.abs(a), Math.abs(b))
}

/**
 * The sides an instance claims for a change that set a layer's sides apart: the side named, and
 * each other side whose new value differs from the one the layer's component draws there, so the
 * sides that still match keep following the component, as Figma claims only what an edit changes
 * (live: a copy given its own weight claims every side once one is set apart).
 */
function claimedSides(
  graph: SceneGraph,
  node: SceneNode,
  changes: Partial<SceneNode>,
  field: SidedField,
  named?: string
): SideField[] {
  const { whole, sides, independent } = field
  const component = node.componentId ? graph.getNode(node.componentId) : undefined
  const reference = component ?? node
  // The component's values in the copy's coordinates, as a sync gives them.
  const factor = component ? node.componentScale / component.componentScale : 1
  return sides.filter((side) => {
    if (side === named) return true
    const value = changes[side]
    const drawn = reference[independent] ? reference[side] : reference[whole]
    return value !== undefined && !sameValue(value, drawn * factor)
  })
}

/**
 * Sets a layer's sides apart with changes from `sidesApartChanges`, and claims in the instances
 * around it the flag, the sides `claimedSides` names, and the bindings the changes moved, each
 * alone, so the layer's other bindings keep following its component.
 */
export function applySidesApart(
  graph: SceneGraph,
  node: SceneNode,
  changes: Partial<SceneNode>,
  field: SidedField,
  named?: string
): void {
  const sides = claimedSides(graph, node, changes, field, named)
  const sideKeys: readonly string[] = field.sides
  const bindingKeys = new Set<string>(['boundVariables', 'variableBindingScales'])
  const plain = Object.keys(changes).filter(
    (key) => !sideKeys.includes(key) && !bindingKeys.has(key)
  )
  const bindings = changes.boundVariables
  // A whole binding the instance set itself stays its own on every side it moves to; one from the
  // component moves unclaimed to the sides that still match, so they keep following it. A side
  // bound on its own keeps that binding, claimed only when the side itself was edited.
  const owned = hasInstanceOverride(graph, node.id, bindingOverrideField(field.whole))
  const receives = (side: SideField) => side in (bindings ?? {}) && !node.boundVariables[side]
  const moved = bindings
    ? [
        field.whole,
        ...field.sides.filter((side) => sides.includes(side) || (owned && receives(side)))
      ]
    : []
  graph.updateNode(node.id, changes)
  recordInstanceOverride(graph, node.id, [...plain, ...sides])
  if (moved.length > 0) claimInstanceBindings(graph, node.id, moved)
}
