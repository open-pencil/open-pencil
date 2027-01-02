// Recording what an edit changes on a layer inside an instance as that instance's overrides.
import { uniq } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import { changesMoreThanStrokeLines } from '../strokes'
import type { SceneNode } from '../types'
import { overrideTarget } from './addressing'
import { isOverridableField } from './fields'
import { interactionOverrideChanges } from './interactions'
import {
  bindingOverrideField,
  cloneInstanceOverrideState,
  copyInstanceOverrideState,
  deleteInstanceOverride,
  getInstanceOverride as getOverrideAt,
  hasInstanceOverride as hasOverrideAt,
  overriddenBindingField,
  overriddenPluginDataEntry,
  setInstanceOverride
} from './overrides'
import { layerOverrideValue } from './overrides/values'

/**
 * The fields `changes` overrides on an instance layer. New strokes that change only what the
 * layer's line fields say override those fields, not the paints (`changesMoreThanStrokeLines`).
 */
export function instanceOverrideFields(node: SceneNode, changes: Partial<SceneNode>): string[] {
  const keys = Object.keys(changes)
  const fields =
    !changes.strokes || changesMoreThanStrokeLines(node, changes)
      ? keys
      : keys.filter((field) => field !== 'strokes')
  return [...fields, ...bindingOverrideFields(node, changes)]
}

/**
 * The override field of each binding `changes` sets or removes on the layer, which an edit claims
 * beside `boundVariables`, as `unbindVariable` does, so the layer's other bindings keep following
 * the component.
 */
export function bindingOverrideFields(node: SceneNode, changes: Partial<SceneNode>): string[] {
  const bindings = changes.boundVariables
  if (!bindings) return []
  return uniq([...Object.keys(node.boundVariables), ...Object.keys(bindings)])
    .filter((field) => node.boundVariables[field] !== bindings[field])
    .map(bindingOverrideField)
}

/**
 * Drops `field` from every instance that claims it for the layer, as a binding authored on the
 * layer takes over from a literal value its instance kept.
 */
export function forgetInstanceOverride(graph: SceneGraph, nodeId: string, field: string): void {
  const node = graph.getNode(nodeId)
  const target = node && overrideTarget(graph, node)
  if (!target || !hasOverrideAt(target.owner.instanceOverrides, target.path, field)) return
  const overrides = cloneInstanceOverrideState(target.owner.instanceOverrides)
  deleteInstanceOverride(overrides, target.path, field)
  graph.updateNode(target.owner.id, { instanceOverrides: overrides })
}

/**
 * Records `fields` of a layer inside an instance as overridden, on its outermost instance, with
 * the values the layer shows now; call it after the edit. A field recorded already takes its
 * new value.
 */
export function recordInstanceOverride(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>
): void {
  writeOverrideValues(graph, nodeId, fields, true)
}

/**
 * Gives the fields among `fields` that a layer inside an instance already overrides the values
 * it shows now: a change that follows the layer's source, such as a style it uses, keeps what the
 * instance claims in step with what it draws, and claims nothing new.
 */
export function refreshInstanceOverrideValues(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>
): void {
  writeOverrideValues(graph, nodeId, fields, false)
}

function writeOverrideValues(
  graph: SceneGraph,
  nodeId: string,
  fields: Iterable<string>,
  claim: boolean
): void {
  const node = graph.nodes.get(nodeId)
  const target = node && overrideTarget(graph, node)
  if (!target) return
  const { owner, path } = target
  const written = uniq([...fields])
  const { changed, dropped }: { changed: [string, unknown][]; dropped: string[] } =
    claim && written.includes('interactions')
      ? interactionOverrideChanges(graph, node, owner.instanceOverrides, path)
      : { changed: [], dropped: [] }
  for (const field of written) {
    if (field === 'interactions') continue
    const isEntry = overriddenBindingField(field) !== null || overriddenPluginDataEntry(field)
    if (!isOverridableField(field) && !isEntry) continue
    const recorded = hasOverrideAt(owner.instanceOverrides, path, field)
    if (!recorded && !claim) continue
    const value = layerOverrideValue(node, field)
    if (!recorded || !isEqual(getOverrideAt(owner.instanceOverrides, path, field), value))
      changed.push([field, value])
  }
  if (changed.length === 0 && dropped.length === 0) return

  // A new state rather than an edit of the old one, so a preview that captured the old state
  // puts it back on cancel. Its values are shared, as a slider records one on every frame.
  const overrides = copyInstanceOverrideState(owner.instanceOverrides)
  for (const field of dropped) deleteInstanceOverride(overrides, path, field)
  for (const [field, value] of changed) setInstanceOverride(overrides, path, field, value)
  graph.updateNode(owner.id, { instanceOverrides: overrides })
}
