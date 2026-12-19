// Overrides a variant switch keeps for the layers it removes, to give back to the next copies.
import { omit, omitBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { reapplyComponentPropertyAssignments } from '../components/properties'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { instanceLayerSource } from './addressing'
import { propertyDrivenFields } from './assignments'
import { copyPath } from './build'
import { overridePathKey } from './layer-ids'
import { instanceMainComponent } from './main-component'
import {
  claimsEveryBinding,
  instanceOverridesAt,
  overriddenAssignmentId,
  overriddenBindingField
} from './overrides'
import { overrideValueChanges } from './overrides/values'
import { applySyncedStrokeLines } from './synced-fields'

/** Where a switch runs: the switched instance and the outermost instance that records overrides. */
export interface OverrideScope {
  graph: SceneGraph
  instance: SceneNode
  owner: SceneNode
  /** Reports the owner before its override maps are written into. */
  willChange(): void
}

/** What the owner overrides on a layer, with the values the layer showed. */
interface KeptOverrides {
  fields: Map<string, unknown>
  values: Partial<SceneNode>
  /** Bindings the overrides claim, with their unit scales; an absent variable claims none. */
  bindings: Record<string, { variableId: string | undefined; scale: number | undefined }>
  /** Set when the overrides claim every binding, as removing a variable records. */
  allBindings?: { boundVariables: SceneNode['boundVariables']; scales: Scales }
  /** The component a nested instance was switched to, which its new copy is switched to again. */
  swappedTo?: string
  /** Property values the overrides claim on a nested instance. */
  assignments: Record<string, string>
}

type Scales = SceneNode['variableBindingScales']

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

function snapshot(
  graph: SceneGraph,
  node: SceneNode,
  fields: ReadonlyMap<string, unknown>
): KeptOverrides | undefined {
  const kept = new Map([...fields].filter(([field]) => field !== SWAP_FIELD))
  // A swap is kept as the component it shows; the new copy records it again when switched.
  const swappedTo =
    fields.has(SWAP_FIELD) && node.type === 'INSTANCE'
      ? instanceMainComponent(graph, node)?.id
      : undefined
  if (kept.size === 0 && !swappedTo) return undefined
  const values: Partial<SceneNode> = {}
  const bindings: KeptOverrides['bindings'] = {}
  const assignments: Record<string, string> = {}
  for (const field of kept.keys()) {
    const binding = overriddenBindingField(field)
    const assigned = overriddenAssignmentId(field)
    if (assigned !== undefined) {
      if (Object.hasOwn(node.componentPropertyAssignments, assigned))
        assignments[assigned] = node.componentPropertyAssignments[assigned]
    } else if (binding !== null) {
      bindings[binding] = {
        variableId: node.boundVariables[binding],
        scale: node.variableBindingScales[binding]
      }
    } else if (field in node && field !== 'boundVariables') {
      Object.assign(values, { [field]: structuredClone(node[field as keyof SceneNode]) })
    }
  }
  const allBindings = claimsEveryBinding(kept.keys())
    ? {
        boundVariables: { ...node.boundVariables },
        scales: { ...node.variableBindingScales }
      }
    : undefined
  return { fields: kept, values, bindings, allBindings, swappedTo, assignments }
}

/** Takes what the owner overrides on a layer off it. */
function takeOverrides(scope: OverrideScope, node: SceneNode): KeptOverrides | undefined {
  const path = copyPath(node)
  const fields = instanceOverridesAt(scope.owner.instanceOverrides, path)
  if (path.length === 0 || fields.size === 0) return undefined
  const kept = snapshot(scope.graph, node, fields)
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
  if (
    swappedTo &&
    copy.type === 'INSTANCE' &&
    scope.graph.getNode(swappedTo) &&
    instanceMainComponent(scope.graph, copy)?.id !== swappedTo
  ) {
    scope.graph.swapInstanceComponent(copy.id, swappedTo)
  }
  return scope.graph.getNode(copy.id) ?? copy
}

/** The bindings and unit scales a layer shows with the kept bindings applied over its own. */
function keptBindings(node: SceneNode, { bindings, allBindings }: KeptOverrides) {
  let boundVariables: Record<string, string> = allBindings
    ? { ...allBindings.boundVariables }
    : { ...node.boundVariables }
  let scales: Scales = allBindings ? { ...allBindings.scales } : { ...node.variableBindingScales }
  for (const [field, { variableId, scale }] of Object.entries(bindings)) {
    boundVariables = variableId
      ? { ...boundVariables, [field]: variableId }
      : omit(boundVariables, [field])
    scales = scale !== undefined ? { ...scales, [field]: scale } : omit(scales, [field])
  }
  return { boundVariables, scales }
}

function giveOverrides(scope: OverrideScope, copy: SceneNode, kept: KeptOverrides) {
  const node = switchAsKept(scope, copy, kept)
  const path = copyPath(node)
  if (path.length === 0) return
  if (kept.fields.size > 0) {
    scope.willChange()
    const own = instanceOverridesAt(scope.owner.instanceOverrides, path)
    scope.owner.instanceOverrides.layers.set(
      overridePathKey(path),
      new Map([...own, ...kept.fields])
    )
  }
  const { boundVariables, scales } = keptBindings(node, kept)
  // What a component property decides stays recorded, but the copy shows the property's value.
  const source = instanceLayerSource(scope.graph, node)
  const driven = source ? propertyDrivenFields(scope.graph, node, source) : new Set<string>()
  // What the owner records wins over what the layer showed when it was removed, which an edit
  // to the record since may have changed.
  const values: Partial<SceneNode> = {
    ...structuredClone(omitBy(kept.values, (_, field) => driven.has(field))),
    ...overrideValueChanges(kept.fields, node.componentScale, boundVariables, (field) =>
      driven.has(field)
    )
  }
  // Recorded strokes hold the line values of when they were recorded; line fields recorded or
  // bound since win, as a new copy draws them.
  applySyncedStrokeLines(
    node,
    values,
    (field) => Object.hasOwn(values, field) || Object.hasOwn(boundVariables, field)
  )
  if (!isEqual(boundVariables, node.boundVariables)) values.boundVariables = boundVariables
  if (!isEqual(scales, node.variableBindingScales)) values.variableBindingScales = scales
  const assigns = Object.keys(kept.assignments).length > 0
  if (assigns) {
    values.componentPropertyAssignments = {
      ...node.componentPropertyAssignments,
      ...kept.assignments
    }
  }
  if (Object.keys(values).length > 0) scope.graph.updateNode(node.id, values)
  // The values a nested instance is given show in its layers, as a matched copy's do.
  if (assigns) reapplyComponentPropertyAssignments(scope.graph, node.id)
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
