// Overrides a variant switch keeps for the layers it removes, to give back to the next copies.
import { uniq } from 'es-toolkit/array'
import { omitBy, pickBy } from 'es-toolkit/object'
import { isEmptyObject, isEqual, isPlainObject } from 'es-toolkit/predicate'

import { reapplyComponentPropertyAssignments } from '../components/properties'
import { SIZE_FIELDS } from '../fields/geometry'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { scaleVariableBindingUnits } from '../variables/units'
import { instanceLayerSource } from './addressing'
import { propertyDrivenFields } from './assignments'
import { copyPath } from './build'
import { shownInteractions } from './interactions'
import { overridePathKey } from './layer-ids'
import { instanceMainComponent } from './main-component'
import { showNoComponent } from './missing-component'
import {
  bindingOverrideField,
  claimsEveryBinding,
  instanceOverridesAt,
  overriddenAssignmentId,
  swappedInMissingComponent
} from './overrides'
import {
  appliedOverrideValue,
  layerOverrideValue,
  overrideValueChanges,
  recordedBindingChanges,
  recordedModeChanges,
  type Bindings
} from './overrides/values'
import { claimedPluginData } from './plugin-data-claims'
import { applySyncedStrokeLines } from './synced-fields'

/** Where a switch runs: the switched instance and the outermost instance that records overrides. */
export interface OverrideScope {
  graph: SceneGraph
  instance: SceneNode
  owner: SceneNode
  /** Reports the owner before its override maps are written into. */
  willChange(): void
}

/**
 * What the owner records for a layer: each field with the value it holds, as overrides hold
 * them, without a swap to a component the document has, which the new copy gets by being switched
 * again.
 */
interface KeptOverrides {
  fields: Map<string, unknown>
  /**
   * What the layer bound, with its unit conversions at its component's scale. An override records
   * only a binding's variable, while a `.fig` binding can multiply it by a factor of its own.
   */
  bindings: Bindings
  /** The component a nested instance was switched to. */
  swappedTo?: string
}

/** The override that swaps a nested instance, which a new copy gets by being switched again. */
const SWAP_FIELD = 'componentId'

/**
 * Overrides on layers a switch removed, by switched instance and then by the layer's path from
 * it: each step's name and its order among the same-named layers beside it, the way a switch
 * pairs layers. Figma brings them back when the instance switches to a variant that draws the
 * layer again, though its saved records keep none of them while the layer is gone (desktop
 * 126), so they live with the open document only.
 */
const keptByGraph = new WeakMap<SceneGraph, Map<string, Map<string, KeptOverrides>>>()

function keptFor(scope: OverrideScope, create: true): Map<string, KeptOverrides>
function keptFor(scope: OverrideScope, create: false): Map<string, KeptOverrides> | undefined
function keptFor(scope: OverrideScope, create: boolean) {
  let byInstance = keptByGraph.get(scope.graph)
  if (!byInstance && create) {
    byInstance = new Map()
    keptByGraph.set(scope.graph, byInstance)
  }
  let byPath = byInstance?.get(scope.instance.id)
  if (!byPath && byInstance && create) {
    byPath = new Map()
    byInstance.set(scope.instance.id, byPath)
  }
  return byPath
}

/**
 * Moves what switches kept for renamed instances, such as a nested instance an outer switch names
 * after its new layer, to their new ids. An id one instance leaves keeps nothing of it, so another
 * that takes that id later never gets what the first kept. Every entry is read before any is
 * written, so instances that take each other's ids, or a chain of them, each keep their own. A
 * history that puts the old ids back calls this with the reverse renames
 * (`NodeChangeObserver.renamed`).
 */
export function renameKeptOverrides(graph: SceneGraph, renames: ReadonlyMap<string, string>): void {
  const byInstance = keptByGraph.get(graph)
  if (!byInstance) return
  const moved = [...renames].map(([from, to]) => [to, byInstance.get(from)] as const)
  for (const from of renames.keys()) byInstance.delete(from)
  // What an earlier holder of a new id left there is not the renamed instance's.
  for (const to of renames.values()) byInstance.delete(to)
  for (const [to, kept] of moved) if (kept) byInstance.set(to, kept)
}

/** A layer's path from the switched instance, by names and their order among namesakes. */
function layerPath(scope: OverrideScope, node: SceneNode): string | undefined {
  const steps: string[] = []
  let current = node
  while (current.id !== scope.instance.id) {
    const parent: SceneNode | undefined = current.parentId
      ? scope.graph.getNode(current.parentId)
      : undefined
    if (!parent) return undefined
    let ordinal = 0
    for (const id of parent.childIds) {
      if (id === current.id) break
      if (scope.graph.getNode(id)?.name === current.name) ordinal++
    }
    steps.push(`${current.name}\u0000${ordinal}`)
    current = parent
  }
  return steps.reverse().join('\u0001')
}

/**
 * The fields `fields` records for `node`, with the values they hold. A field recorded without one,
 * as a reader records the fields a file overrides before it settles their values, holds what the
 * layer shows, as recording it now would.
 */
function keptFields(
  graph: SceneGraph,
  node: SceneNode,
  fields: ReadonlyMap<string, unknown>
): KeptOverrides | undefined {
  const kept = new Map<string, unknown>()
  for (const [field, value] of fields) {
    if (field !== SWAP_FIELD || swappedInMissingComponent(value)) {
      kept.set(field, value === undefined ? layerOverrideValue(node, field) : value)
    }
  }
  const swappedTo = fields.has(SWAP_FIELD) ? swappedComponent(graph, node, fields) : undefined
  if (kept.size === 0 && !swappedTo) return undefined
  const { variableBindingScales } = scaleVariableBindingUnits(node, 1 / node.componentScale)
  return {
    fields: kept,
    bindings: {
      boundVariables: node.boundVariables,
      // A binding without a conversion of its own has none to give back.
      variableBindingScales: pickBy(
        variableBindingScales ?? {},
        (_, field) =>
          Object.hasOwn(node.boundVariables, field) &&
          node.variableBindingScales[field] !== undefined
      )
    },
    swappedTo
  }
}

/** The component a swap the owner records shows, which a new copy is switched to again. */
function swappedComponent(
  graph: SceneGraph,
  node: SceneNode,
  fields: ReadonlyMap<string, unknown>
): string | undefined {
  if (node.type !== 'INSTANCE') return undefined
  const recorded = fields.get(SWAP_FIELD)
  return typeof recorded === 'string' ? recorded : instanceMainComponent(graph, node)?.id
}

/** Takes what the owner overrides on a layer off it. */
function takeOverrides(scope: OverrideScope, node: SceneNode): KeptOverrides | undefined {
  const path = copyPath(node)
  const fields = instanceOverridesAt(scope.owner.instanceOverrides, path)
  if (path.length === 0 || fields.size === 0) return undefined
  const kept = keptFields(scope.graph, node, fields)
  scope.willChange()
  scope.owner.instanceOverrides.layers.delete(overridePathKey(path))
  return kept
}

/**
 * Keeps what is overridden on a copy and its layers before a switch removes it. A layer
 * removed with nothing overridden clears what an earlier removal kept for its path, so a value
 * the user reset does not come back.
 */
export function keepOverrides(scope: OverrideScope, copy: SceneNode): void {
  const path = layerPath(scope, copy)
  const taken = takeOverrides(scope, copy)
  if (path && taken) keptFor(scope, true).set(path, taken)
  else if (path) keptFor(scope, false)?.delete(path)
  for (const child of scope.graph.getChildren(copy.id)) keepOverrides(scope, child)
}

/**
 * Switches a nested instance switched to another variant again first, so what is kept for it
 * and its layers lands on what it then shows. Returns the node as it then stands.
 */
function switchAsKept(scope: OverrideScope, copy: SceneNode, kept: KeptOverrides) {
  const { swappedTo } = kept
  if (copy.componentId !== null && swappedInMissingComponent(kept.fields.get(SWAP_FIELD))) {
    showNoComponent(scope.graph, copy)
  } else if (
    swappedTo &&
    copy.type === 'INSTANCE' &&
    scope.graph.getNode(swappedTo) &&
    instanceMainComponent(scope.graph, copy)?.id !== swappedTo
  ) {
    scope.graph.swapInstanceComponent(copy.id, swappedTo)
  }
  return scope.graph.getNode(copy.id) ?? copy
}

/**
 * Records what was kept for a copy on its owner again and shows it on the copy, as a new copy
 * shows what its owner records (`createCopy`): its values at the copy's scale, its bindings, and
 * its property values, which then show in its layers.
 */
function giveOverrides(scope: OverrideScope, copy: SceneNode, kept: KeptOverrides) {
  const node = switchAsKept(scope, copy, kept)
  const path = copyPath(node)
  if (path.length === 0 || kept.fields.size === 0) return
  scope.willChange()
  const own = instanceOverridesAt(scope.owner.instanceOverrides, path)
  const fields = new Map([...own, ...kept.fields])
  scope.owner.instanceOverrides.layers.set(overridePathKey(path), fields)
  const source = instanceLayerSource(scope.graph, node)
  const driven = source ? propertyDrivenFields(scope.graph, node, source) : new Set<string>()
  const claims = bindingClaims(fields, node)
  const bindings = recordedBindingChanges(claims, node, node.componentScale)
  const changes: Partial<SceneNode> = { ...bindings }
  if (bindings) {
    changes.variableBindingScales = {
      ...bindings.variableBindingScales,
      ...keptConversions(node, kept.bindings, claims)
    }
  }
  Object.assign(
    changes,
    overrideValueChanges(
      fields,
      node.componentScale,
      changes.boundVariables ?? node.boundVariables,
      (field) => driven.has(field)
    )
  )
  const modes = recordedModeChanges(fields, changes.variableModes ?? node.variableModes)
  if (modes) changes.variableModes = modes
  if (source)
    changes.interactions = shownInteractions(scope.graph, source, node.componentId, fields)
  changes.pluginData = claimedPluginData(node.pluginData, fields)
  // A layer a switch brings back shows the size it was given, which sync and new copies leave to
  // layout, unless a variable it binds gives it one.
  for (const field of SIZE_FIELDS) {
    const bound = (changes.boundVariables ?? node.boundVariables)[field]
    if (fields.has(field) && !bound && !driven.has(field))
      Object.assign(changes, {
        [field]: appliedOverrideValue(field, fields.get(field), node.componentScale)
      })
  }
  const assignments = recordedAssignments(fields)
  if (assignments) {
    changes.componentPropertyAssignments = { ...node.componentPropertyAssignments, ...assignments }
  }
  // Strokes take recorded line fields, as a new copy's do.
  applySyncedStrokeLines(node, changes, (field) => fields.has(field))
  const changed = omitBy(changes, (value, key) => isEqual(value, node[key]))
  if (!isEmptyObject(changed)) scope.graph.updateNode(node.id, changed)
  if (assignments) reapplyComponentPropertyAssignments(scope.graph, node.id)
}

/**
 * The unit conversions, at `node`'s scale, of the kept bindings whose variable is the one
 * `claims` records; a record that arrived without its layer names another, which they are not for.
 */
function keptConversions(
  node: SceneNode,
  kept: Bindings,
  claims: ReadonlyMap<string, unknown>
): SceneNode['variableBindingScales'] {
  const { variableBindingScales } = scaleVariableBindingUnits(
    { ...node, ...kept },
    node.componentScale
  )
  return pickBy(
    variableBindingScales ?? {},
    (_, field) =>
      kept.variableBindingScales[field] !== undefined &&
      claims.get(bindingOverrideField(field)) === kept.boundVariables[field]
  )
}

/**
 * The recorded fields with a claim on every binding, as removing a variable records it, spelled
 * binding by binding over what the layer binds.
 */
function bindingClaims(
  fields: ReadonlyMap<string, unknown>,
  node: SceneNode
): ReadonlyMap<string, unknown> {
  const all = fields.get('boundVariables')
  // Beside a claim on one binding, it says which binding the layer holds, not all of them.
  if (!isPlainObject(all) || !claimsEveryBinding(fields.keys())) return fields
  const claims = new Map(fields)
  for (const field of uniq([...Object.keys(node.boundVariables), ...Object.keys(all)])) {
    const claim = bindingOverrideField(field)
    if (claims.has(claim)) continue
    const variable = all[field]
    claims.set(claim, typeof variable === 'string' ? variable : null)
  }
  return claims
}

/** The property values recorded for a nested instance, or undefined when none are. */
function recordedAssignments(
  fields: ReadonlyMap<string, unknown>
): Record<string, string> | undefined {
  let assignments: Record<string, string> | undefined
  for (const [field, value] of fields) {
    const property = overriddenAssignmentId(field)
    if (property === undefined || typeof value !== 'string') continue
    assignments ??= {}
    assignments[property] = value
  }
  return assignments
}

/** Gives a copy just placed, and its layers, what an earlier switch kept for their paths. */
export function restoreOverrides(scope: OverrideScope, copy: SceneNode): void {
  const kept = keptFor(scope, false)
  if (!kept?.size) return
  const restore = (node: SceneNode) => {
    const path = layerPath(scope, node)
    const found = path ? kept.get(path) : undefined
    // Kept, not taken: undoing this switch and switching again gives them back once more.
    if (found) giveOverrides(scope, node, found)
    for (const child of scope.graph.getChildren(node.id)) restore(child)
  }
  restore(copy)
}
