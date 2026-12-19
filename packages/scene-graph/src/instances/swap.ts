import { isEqual } from 'es-toolkit/predicate'

import { appendAll } from '@open-pencil/std/arrays'

import { reapplyComponentPropertyAssignments } from '../components/properties'
import type { SceneGraph } from '../graph'
import { ownsSlotContent, slotPropertyId } from '../slots/frames'
import type { SceneNode } from '../types'
import { applyBoundPaintColorsIn, refreshBoundPaintsIn } from '../variables/paints'
import { instanceLayerSource, isSwappedAt } from './addressing'
import { applyEnclosingAssignments } from './assignments'
import {
  contentsOf,
  copyPath,
  copyScopeOf,
  createCopies,
  createCopy,
  type CopyScope
} from './build'
import { keepOverrides, restoreOverrides, type OverrideScope } from './kept-overrides'
import {
  copyLayerId,
  instanceLayerId,
  overridePathKey,
  parseInstanceLayerId,
  parseOverridePathKey,
  pathStartsWith
} from './layer-ids'
import { ownsFillField } from './main-component'
import {
  claimsEveryBinding,
  instanceOverridesAt,
  overriddenAssignmentId,
  overriddenBindingField
} from './overrides'
import { bindingProtection, NOTHING_PROTECTED } from './protection'
import { syncCopy, type MatchedCopy } from './sync'

const REPLACED_LAYER_FIELDS = ['textPathData', 'textPathBox', 'exportSettings'] as const

interface CopiesByLayer {
  linked: Map<string, (SceneNode | undefined)[]>
  unlinked: Map<string, SceneNode[]>
}

interface Swap {
  graph: SceneGraph
  instance: SceneNode
  /** The outermost instance, which records overrides, and the scope naming the new copies. */
  context: CopyScope
  changed: boolean
  parked: ReadonlySet<string>
  namesakeOrdinals: Map<string, number>
  /**
   * The layers copies inside a renamed copy copied before the rename, which named them after
   * layers the new variant may not have. They pair by those layers until they are matched.
   */
  previousSources: Map<SceneNode, SceneNode>
}

/** The layer a copy copies now, before the switch gives it another. */
function sourceLayer(swap: Swap, copy: SceneNode): SceneNode | undefined {
  return swap.previousSources.get(copy) ?? instanceLayerSource(swap.graph, copy)
}

function ownerFields(swap: Swap, copy: SceneNode): ReadonlyMap<string, unknown> {
  return instanceOverridesAt(swap.context.owner.instanceOverrides, copyPath(copy))
}

function namesakeOrdinal(swap: Swap, layer: SceneNode): number {
  const known = swap.namesakeOrdinals.get(layer.id)
  if (known !== undefined) {
    return known
  }
  const parent = layer.parentId ? swap.graph.getNode(layer.parentId) : undefined
  const seen = new Map<string, number>()
  for (const id of parent?.childIds ?? []) {
    const sibling = swap.graph.getNode(id)
    if (sibling) {
      const ordinal = seen.get(sibling.name) ?? 0
      seen.set(sibling.name, ordinal + 1)
      swap.namesakeOrdinals.set(id, ordinal)
    }
  }
  return swap.namesakeOrdinals.get(layer.id) ?? 0
}

function addLinkedCopy(
  byLayer: CopiesByLayer,
  copy: SceneNode,
  source: SceneNode,
  ordinal: number
): boolean {
  const namesakes = byLayer.linked.get(source.name) ?? []
  byLayer.linked.set(source.name, namesakes)
  if (namesakes[ordinal] !== undefined) {
    return false
  }
  namesakes[ordinal] = copy
  return true
}

function addUnlinkedCopy(byLayer: CopiesByLayer, copy: SceneNode): void {
  const namesakes = byLayer.unlinked.get(copy.name)
  if (namesakes) {
    namesakes.push(copy)
  } else {
    byLayer.unlinked.set(copy.name, [copy])
  }
}

function copiesByLayer(swap: Swap, parent: SceneNode, stale: SceneNode[]): CopiesByLayer {
  const byLayer: CopiesByLayer = { linked: new Map(), unlinked: new Map() }
  for (const id of parent.childIds) {
    const copy = swap.graph.getNode(id)
    if (!copy || swap.parked.has(id)) {
      continue
    }
    const source = sourceLayer(swap, copy)
    if (!source) {
      addUnlinkedCopy(byLayer, copy)
    } else if (!addLinkedCopy(byLayer, copy, source, namesakeOrdinal(swap, source))) {
      stale.push(copy)
    }
  }
  return byLayer
}

function takeCopy(byLayer: CopiesByLayer, name: string, ordinal: number): SceneNode | undefined {
  const namesakes = byLayer.linked.get(name)
  const linked = namesakes?.[ordinal]
  if (namesakes && linked) {
    namesakes[ordinal] = undefined
    return linked
  }
  return byLayer.unlinked.get(name)?.shift()
}

function untakenCopies(byLayer: CopiesByLayer): SceneNode[] {
  const untaken: SceneNode[] = []
  for (const namesakes of byLayer.linked.values()) {
    for (const copy of namesakes) {
      if (copy) {
        untaken.push(copy)
      }
    }
  }
  for (const namesakes of byLayer.unlinked.values()) {
    appendAll(untaken, namesakes)
  }
  return untaken
}

function changeOwner(swap: Swap): void {
  if (!swap.changed) {
    swap.graph.willChangeNode(swap.context.owner)
    swap.changed = true
  }
}

/** Drops what the owner overrides on a copy and the layers inside it. */
function forgetOverrides(swap: Swap, node: SceneNode): void {
  const { layers } = swap.context.owner.instanceOverrides
  const path = copyPath(node)
  if (path.length > 0 && layers.size > 0) {
    for (const key of layers.keys()) {
      if (!pathStartsWith(parseOverridePathKey(key), path)) continue
      changeOwner(swap)
      layers.delete(key)
    }
  }
  for (const child of swap.graph.getChildren(node.id)) forgetOverrides(swap, child)
}

function removeCopy(swap: Swap, copy: SceneNode): void {
  forgetOverrides(swap, copy)
  swap.graph.deleteNode(copy.id)
}

/**
 * Names a copy after the layer it now copies, and the copies inside it whose paths go through
 * it, moving what the owner overrides on them to their new paths.
 */
function renameCopy(swap: Swap, copy: SceneNode, layer: SceneNode): void {
  const { owner, scope } = swap.context
  const id = copyLayerId(swap.graph, scope, layer)
  const from = parseInstanceLayerId(copy.id)
  const to = parseInstanceLayerId(id)
  if (id === copy.id || !from || !to || from.owner !== owner.id) return
  const renames = new Map<string, string>()
  const rename = (node: SceneNode) => {
    const address = parseInstanceLayerId(node.id)
    if (address?.owner === owner.id && pathStartsWith(address.path, from.path)) {
      renames.set(
        node.id,
        instanceLayerId(owner.id, [...to.path, ...address.path.slice(from.path.length)])
      )
      // Read while the id still names it: the new one may name a layer the new variant lacks.
      const source = node === copy ? undefined : sourceLayer(swap, node)
      if (source) swap.previousSources.set(node, source)
    }
    for (const child of swap.graph.getChildren(node.id)) rename(child)
  }
  rename(copy)
  const { layers } = owner.instanceOverrides
  // Keys are moved while the map is read, so it is read from a copy.
  for (const [key, fields] of Array.from(layers)) {
    const path = parseOverridePathKey(key)
    if (!pathStartsWith(path, from.path)) continue
    changeOwner(swap)
    layers.delete(key)
    layers.set(overridePathKey([...to.path, ...path.slice(from.path.length)]), fields)
  }
  swap.graph.renameNodes(renames)
}

/** The switch as the kept overrides see it. */
function overrideScope(swap: Swap): OverrideScope {
  return {
    graph: swap.graph,
    instance: swap.instance,
    owner: swap.context.owner,
    willChange: () => changeOwner(swap)
  }
}

/**
 * Removes copies the new variant has no layer for, keeping their overrides for a later switch.
 * All are kept before any is removed, so each one's order among its namesakes is read with them
 * all still standing.
 */
function removeStaleCopies(swap: Swap, copies: readonly SceneNode[]): void {
  const scope = overrideScope(swap)
  for (const copy of copies) keepOverrides(scope, copy)
  for (const copy of copies) removeCopy(swap, copy)
}

function isSwappedCopy(swap: Swap, copy: SceneNode): boolean {
  return copy.type === 'INSTANCE' && isSwappedAt(swap.context.owner, copyPath(copy))
}

function copyProtection(
  swap: Swap,
  copy: SceneNode,
  previous: SceneNode | undefined
): (field: string) => boolean {
  const fields = ownerFields(swap, copy)
  if (fields.size === 0) return NOTHING_PROTECTED
  const own = new Set(fields.keys())
  const protectedField = bindingProtection([own])
  return (field) =>
    protectedField(field) ||
    ownsFillField(own, field) ||
    (previous !== undefined && divergesFromLayer(copy, previous, field, own))
}

function divergesFromLayer(
  copy: SceneNode,
  layer: SceneNode,
  field: string,
  own: ReadonlySet<string>
): boolean {
  const binding = overriddenBindingField(field)
  if (binding !== null) {
    return (
      (own.has(field) || claimsEveryBinding(own)) &&
      !isEqual(copy.boundVariables[binding], layer.boundVariables[binding])
    )
  }
  if (field === 'boundVariables' || !own.has(field)) {
    return false
  }
  const key = field as keyof SceneNode
  return !isEqual(copy[key], layer[key])
}

function followReplacedLayerFields(graph: SceneGraph, copy: SceneNode, layer: SceneNode): void {
  const changes: Partial<SceneNode> = {}
  for (const key of REPLACED_LAYER_FIELDS) {
    if (copy[key] !== layer[key] && !isEqual(copy[key], layer[key])) {
      Object.assign(changes, { [key]: structuredClone(layer[key]) })
    }
  }
  if (Object.keys(changes).length > 0) {
    graph.updateNode(copy.id, changes)
  }
}

function userAssignedIds(swap: Swap, copy: SceneNode): Set<string> {
  const ids = new Set<string>()
  for (const field of ownerFields(swap, copy).keys()) {
    const propertyId = overriddenAssignmentId(field)
    if (propertyId !== undefined) ids.add(propertyId)
  }
  return ids
}

function followAssignments(swap: Swap, copy: SceneNode, layer: SceneNode): boolean {
  if (isEqual(copy.componentPropertyAssignments, layer.componentPropertyAssignments)) {
    return false
  }
  const userAssigned = userAssignedIds(swap, copy)
  const assignments = { ...layer.componentPropertyAssignments }
  for (const [propertyId, value] of Object.entries(copy.componentPropertyAssignments)) {
    if (userAssigned.has(propertyId)) {
      assignments[propertyId] = value
    }
  }
  if (isEqual(assignments, copy.componentPropertyAssignments)) {
    return false
  }
  swap.graph.updateNode(copy.id, { componentPropertyAssignments: assignments })
  return true
}

function cloneLayer(
  swap: Swap,
  compParent: SceneNode,
  instParent: SceneNode,
  layer: SceneNode
): SceneNode {
  const clone = createCopy(swap.graph, swap.context, layer, compParent, instParent)
  const contents = contentsOf(swap.graph, swap.context, clone, layer)
  if (contents && contents.source.childIds.length > 0)
    createCopies(swap.graph, contents.context, contents.source, clone)
  // A new copy shows its variables where it sits; overrides restored after this keep theirs.
  applyBoundPaintColorsIn(swap.graph, clone.id)
  return clone
}

function matchCopies(swap: Swap, compParent: SceneNode, instParent: SceneNode) {
  const stale: SceneNode[] = []
  /** Copies whose layer the new variant draws as another type, by that layer's index. */
  const retyped = new Map<number, SceneNode>()
  const byLayer = copiesByLayer(swap, instParent, stale)
  const ordinals = new Map<string, number>()
  const matched = compParent.childIds.map((layerId, index) => {
    const layer = swap.graph.getNode(layerId)
    if (!layer) {
      return undefined
    }
    const ordinal = ordinals.get(layer.name) ?? 0
    ordinals.set(layer.name, ordinal + 1)
    const copy = takeCopy(byLayer, layer.name, ordinal)
    if (!copy || copy.type === layer.type) {
      return copy
    }
    retyped.set(index, copy)
    return undefined
  })
  appendAll(stale, untakenCopies(byLayer))
  return { matched, stale, retyped }
}

function standsInOrderFor(swap: Swap, copy: SceneNode, layer: SceneNode, index: number): boolean {
  if (copy.type !== layer.type || swap.parked.has(copy.id)) {
    return false
  }
  const source = sourceLayer(swap, copy)
  if (!source) {
    return copy.name === layer.name
  }
  const sourceParent = source.parentId ? swap.graph.getNode(source.parentId) : undefined
  return source.name === layer.name && sourceParent?.childIds[index] === source.id
}

function hasCopiesInOrder(swap: Swap, compParent: SceneNode, instParent: SceneNode): boolean {
  const layerIds = compParent.childIds
  const copyIds = instParent.childIds
  if (layerIds.length !== copyIds.length) {
    return false
  }
  for (let index = 0; index < layerIds.length; index++) {
    const layer = swap.graph.getNode(layerIds[index])
    const copy = swap.graph.getNode(copyIds[index])
    if (!layer || !copy || !standsInOrderFor(swap, copy, layer, index)) {
      return false
    }
  }
  return true
}

function followCopiesInOrder(swap: Swap, compParent: SceneNode, instParent: SceneNode): void {
  compParent.childIds.forEach((layerId, index) => {
    const compChild = swap.graph.getNode(layerId)
    const instChild = swap.graph.getNode(instParent.childIds[index])
    if (compChild && instChild) {
      followCopy(swap, { compParent, instParent, compChild, instChild })
    }
  })
}

function followLayers(swap: Swap, compParent: SceneNode, instParent: SceneNode): void {
  if (hasCopiesInOrder(swap, compParent, instParent)) {
    followCopiesInOrder(swap, compParent, instParent)
    return
  }
  const { graph } = swap
  const { matched, stale, retyped } = matchCopies(swap, compParent, instParent)
  // Paths are read while the old copies still stand in their old order. A copy the new variant
  // draws as another type gives its overrides to the new copy the same way, so the layers in it
  // keep theirs too, as Figma keeps a rectangle's opacity on the ellipse of the same name.
  removeStaleCopies(swap, [...stale, ...retyped.values()])
  compParent.childIds.forEach((layerId, index) => {
    const layer = graph.getNode(layerId)
    if (!layer) {
      return
    }
    // Slot content parked for the switch may still have the id of this layer's copy, as content
    // claimed from the component's does; it goes back into its slot, so no default copy is made.
    if (!matched[index] && swap.parked.has(copyLayerId(graph, swap.context.scope, layer))) {
      return
    }
    const copy = matched[index] ?? cloneLayer(swap, compParent, instParent, layer)
    if (instParent.childIds[index] !== copy.id) {
      graph.insertChildAt(copy.id, instParent.id, index)
    }
    if (copy === matched[index]) {
      followCopy(swap, { compParent, instParent, compChild: layer, instChild: copy })
    } else {
      // A new copy takes the values the instances around it assign, as one a sync adds does.
      applyEnclosingAssignments(graph, copy)
      restoreOverrides(overrideScope(swap), copy)
      // A mode restored on the copy changes what its unclaimed bound paints resolve to.
      refreshBoundPaintsIn(graph, copy.id)
    }
  })
}

function followCopy(swap: Swap, match: MatchedCopy): void {
  const { compChild: layer, instChild: copy } = match
  const previous = sourceLayer(swap, copy)
  renameCopy(swap, copy, layer)
  // Matched now, it copies `layer` under the id it was just given.
  swap.previousSources.delete(copy)
  const swapped = isSwappedCopy(swap, copy)
  const protection = copyProtection(swap, copy, previous)
  syncCopy(swap.graph, swap.context, match, protection)
  if (previous !== layer) {
    followReplacedLayerFields(swap.graph, copy, layer)
  }
  if (swapped || ownsSlotContent(swap.graph, copy, slotPropertyId(layer))) {
    return
  }
  const reassigned = copy.type === 'INSTANCE' && followAssignments(swap, copy, layer)
  followLayers(swap, layer, copy)
  if (reassigned) {
    reapplyComponentPropertyAssignments(swap.graph, copy.id)
  }
}

/**
 * Makes `instance`'s copies follow `component`, which it shows now: copies of layers the new
 * component draws under the same name and order are kept, renamed after their new layers with
 * what their owner overrides on them, as Figma keeps overrides across a swap; the others go,
 * their overrides kept for a later switch that draws them again.
 */
export function followComponentLayers(
  graph: SceneGraph,
  instance: SceneNode,
  component: SceneNode,
  parked: ReadonlySet<string>
): void {
  const context = copyScopeOf(graph, instance)
  if (!context) return
  const swap: Swap = {
    graph,
    instance,
    context,
    changed: false,
    parked,
    namesakeOrdinals: new Map(),
    previousSources: new Map()
  }
  followLayers(swap, component, instance)
  if (swap.changed) {
    graph.updateNode(context.owner.id, { instanceOverrides: context.owner.instanceOverrides })
  }
}
