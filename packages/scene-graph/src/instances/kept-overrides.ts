// Overrides a variant switch keeps for the layers it removes, to give back to the next copies.
import { omit } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { randomHex } from '@open-pencil/std/random'

import { reapplyComponentPropertyAssignments } from '../components/properties'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { copyPath } from './build'
import { overridePathKey } from './layer-ids'
import { instanceMainComponent } from './main-component'
import { instanceOverridesAt, overriddenAssignmentId, overriddenBindingField } from './overrides'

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
 * A stamp for what switches kept for each instance, by instance id, that follows the instance
 * through renames. A history replays a rename by stamp, so it moves what this instance kept, never
 * what another instance that took the id since has kept.
 */
const stampsByGraph = new WeakMap<SceneGraph, Map<string, string>>()

/** The stamp of what switches kept, and keep later, for the instance `instanceId` names. */
export function keptOverridesStamp(graph: SceneGraph, instanceId: string): string {
  let stamps = stampsByGraph.get(graph)
  if (!stamps) {
    stamps = new Map()
    stampsByGraph.set(graph, stamps)
  }
  let stamp = stamps.get(instanceId)
  if (!stamp) {
    stamp = randomHex()
    stamps.set(instanceId, stamp)
  }
  return stamp
}

/**
 * Moves entries to their new keys, reading every one before writing any, so keys that take each
 * other's places, or a chain of them, each keep their own. A key left keeps nothing.
 */
function renameKeys<T>(entries: Map<string, T> | undefined, renames: ReadonlyMap<string, string>) {
  if (!entries) return
  const moved = [...renames].map(([from, to]) => [to, entries.get(from)] as const)
  for (const from of renames.keys()) entries.delete(from)
  for (const [to, entry] of moved) if (entry !== undefined) entries.set(to, entry)
}

/**
 * Moves what switches kept for renamed instances, such as a nested instance an outer switch names
 * after its new layer, to their new ids. An id one instance leaves keeps nothing of it, so another
 * that takes that id later never gets what the first kept.
 */
export function renameKeptOverrides(graph: SceneGraph, renames: ReadonlyMap<string, string>): void {
  renameKeys(keptByGraph.get(graph), renames)
  renameKeys(stampsByGraph.get(graph), renames)
}

/**
 * Moves what switches kept, named by stamp (`keptOverridesStamp`), to the ids given, from
 * whichever ids the instances hold now: a history putting renames back or forward moves only what
 * its own layers kept, wherever later renames outside it took them. A stamp no instance holds
 * moves nothing.
 */
export function moveKeptOverrides(
  graph: SceneGraph,
  moves: Iterable<readonly [stamp: string, to: string]>
): void {
  const stamps = stampsByGraph.get(graph)
  if (!stamps) return
  const holders = new Map([...stamps].map(([id, stamp]) => [stamp, id]))
  const renames = new Map<string, string>()
  for (const [stamp, to] of moves) {
    const from = holders.get(stamp)
    if (from !== undefined && from !== to) renames.set(from, to)
  }
  renameKeptOverrides(graph, renames)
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
  const allBindings = kept.has('boundVariables')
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
  const values: Partial<SceneNode> = structuredClone(kept.values)
  const { boundVariables, scales } = keptBindings(node, kept)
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
