// Copies that become layers of their own, as detaching an instance or cloning out of one makes them.
import type { SceneGraph } from '../graph'
import { composedOverride, mapInteractionClaim } from '../interactions/claims'
import type { Interaction, InteractionChange } from '../interactions/types'
import { STROKE_WEIGHT_SIDES } from '../strokes'
import type { SceneNode } from '../types'
import { CORNER_RADIUS_SIDES } from '../variables/corners'
import {
  instanceLayerLineage,
  isSwappedCopy,
  lineageOverrides,
  overriddenFields,
  overrideTarget
} from './addressing'
import { isOverridableField } from './fields'
import { followedLayerId } from './followed-layer'
import { refreshInteractions } from './interactions'
import { instanceLayerId, overridePathKey, parseInstanceLayerId, pathStartsWith } from './layer-ids'
import { adoptedMissingComponent } from './missing-component'
import {
  bindingOverrideField,
  claimsEveryBinding,
  createInstanceOverrideState,
  forEachInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride,
  overriddenBindingField,
  remapInstanceOverrideState,
  setInstanceOverride,
  type InstanceOverrideField,
  type InstanceOverrideState,
  type OverridePath
} from './overrides'
import { overriddenInteractionId } from './overrides/interactions'

/** A copy of a nested instance about to stand on its own, and its path in its owner. */
export interface AdoptedInstance {
  readonly node: SceneNode
  readonly prefix: OverridePath
}

function withFlagsOfDrawnSides(fields: ReadonlySet<string>, layer: SceneNode): ReadonlySet<string> {
  const claimsEvery = claimsEveryBinding(fields)
  const claimsBinding = (side: string) =>
    fields.has(bindingOverrideField(side)) || (claimsEvery && side in layer.boundVariables)
  const flags = [CORNER_RADIUS_SIDES, STROKE_WEIGHT_SIDES]
    .filter(({ whole, sides, independent }) => {
      const drawn = layer[independent] ? sides : [whole]
      return drawn.some((side) => fields.has(side) || claimsBinding(side))
    })
    .map(({ independent }) => independent)
  return new Set([...fields, ...flags])
}

/**
 * The fields a copy its owner swapped keeps from the layer it replaced, such as the size the
 * component it sits in gave that layer. Figma keeps a template's overrides across a nested swap
 * and does not write them again for the swap, so a swap read from a file records none of them,
 * where a swap made here records them when it happens. Each layer the copy derives from has its
 * own set, as a claim on every binding holds only among the claims recorded with it.
 */
export function swappedTemplateScopes(
  graph: SceneGraph,
  instance: SceneNode
): ReadonlySet<string>[] {
  if (!isSwappedCopy(graph, instance)) return []
  const lineage = instanceLayerLineage(graph, instance)
  return lineage.map((source) => {
    const fields = new Set([...overriddenFields(graph, source)].filter(isAdoptedField))
    return withFlagsOfDrawnSides(fields, lineage[0])
  })
}

/** The copies inside `instance` its owner names below `prefix`, the instance included. */
function copiesBelow(graph: SceneGraph, instance: SceneNode, prefix: OverridePath): SceneNode[] {
  const owner = parseInstanceLayerId(instance.id)?.owner
  return [instance, ...graph.flattenTree(instance.id).map(({ node }) => node)].filter((node) => {
    const address = parseInstanceLayerId(node.id)
    return !!address && address.owner === owner && pathStartsWith(address.path, prefix)
  })
}

/** A recorded value whose interaction, if it is one, goes to the layers `target` gives. */
export function retargetedOverride(
  field: InstanceOverrideField,
  value: unknown,
  target: (named: string) => string
): unknown {
  return overriddenInteractionId(field) !== undefined && value
    ? mapInteractionClaim(value as Interaction | InteractionChange, { target })
    : value
}

/**
 * A value recorded for the layer `id` as an instance of its own records it: an interaction goes to
 * the copy it means where the layer sits now.
 */
function resolvedOverride(
  graph: SceneGraph,
  id: string,
  field: InstanceOverrideField,
  value: unknown
): unknown {
  return retargetedOverride(field, value, (named) => followedLayerId(graph, { id }, named))
}

/**
 * The overrides a copy of a nested instance needs once it stands on its own to keep looking as
 * it does: what its owner recorded inside it, and what the layers its copies derive from
 * override, such as what the component that held it set on them. A swap recorded for the
 * instance itself belongs to its owner and stays behind.
 */
export function ownOverrides(
  graph: SceneGraph,
  adopted: AdoptedInstance,
  ownerOverrides: InstanceOverrideState
): InstanceOverrideState {
  const state = createInstanceOverrideState()
  const { prefix } = adopted
  const owner = parseInstanceLayerId(adopted.node.id)?.owner ?? adopted.node.id
  forEachInstanceOverride(ownerOverrides, (path, field, value) => {
    if (!pathStartsWith(path, prefix)) return
    const own = path.slice(prefix.length)
    if (own.length === 0 && field === 'componentId') return
    const resolved = resolvedOverride(graph, instanceLayerId(owner, path), field, value)
    setInstanceOverride(state, own, field, resolved)
  })
  for (const copy of copiesBelow(graph, adopted.node, prefix)) {
    const own = (parseInstanceLayerId(copy.id)?.path ?? []).slice(prefix.length)
    for (const [field, value] of lineageOverrides(graph, copy)) {
      if (own.length === 0 && field === 'componentId') continue
      const inner = resolvedOverride(graph, copy.id, field, value)
      const outer = hasInstanceOverride(state, own, field)
        ? composedOverride(field, inner, getInstanceOverride(state, own, field))
        : inner
      setInstanceOverride(state, own, field, outer)
    }
  }
  return state
}

/**
 * Turns the copies below `root` into layers of their own, as detaching an instance does. They get
 * fresh ids; nested instances among them become instances of their own, holding the overrides
 * their contents need, whose copies are renamed under them. Returns the new id of every renamed
 * layer.
 */
export function adoptCopies(graph: SceneGraph, root: SceneNode): ReadonlyMap<string, string> {
  // The instance that records overrides for the root's layers: the root itself, or the
  // outermost instance a nested copy sits in.
  return adoptLayers(graph, overrideTarget(graph, root)?.owner, graph.getChildren(root.id))
}

/**
 * Turns `layers`, copies `owner` records overrides for, and the copies inside them into layers of
 * their own, as `adoptCopies` does for an instance's layers. Returns the new id of every renamed
 * layer.
 */
export function adoptLayers(
  graph: SceneGraph,
  owner: SceneNode | undefined,
  layers: readonly SceneNode[]
): ReadonlyMap<string, string> {
  const renames = new Map<string, string>()
  const issued = new Set<string>()
  const adopted: AdoptedInstance[] = []
  const visit = (node: SceneNode, scope: { owner: string; prefix: OverridePath } | null) => {
    const address = parseInstanceLayerId(node.id)
    // An instance of the root's own, such as one placed in its slot, owns its copies already.
    if (!address && node.type === 'INSTANCE') return
    let next = scope
    if (address && scope) {
      renames.set(node.id, instanceLayerId(scope.owner, address.path.slice(scope.prefix.length)))
    } else if (address) {
      const id = graph.nextNodeId(issued)
      renames.set(node.id, id)
      if (node.type === 'INSTANCE') {
        adopted.push({ node, prefix: address.path })
        next = { owner: id, prefix: address.path }
      }
    }
    for (const child of graph.getChildren(node.id)) visit(child, next)
  }
  for (const layer of layers) visit(layer, null)
  if (renames.size === 0) return renames

  // What adopted instances need is read while their copies still name the layers they copy.
  const states = owner
    ? adopted.map((instance) => ownOverrides(graph, instance, owner.instanceOverrides))
    : []
  const sources = adopted.map(({ node }) => adoptedMissingComponent(graph, node))
  const adoptedPaths = new Set(
    [...renames.keys()].flatMap((id) => {
      const address = parseInstanceLayerId(id)
      return address ? [overridePathKey(address.path)] : []
    })
  )
  graph.renameNodes(renames)
  adopted.forEach(({ node }, index) => {
    const source = sources[index]
    if (source) {
      graph.updateNode(node.id, { source })
    }
  })
  if (!owner) return renames

  adopted.forEach((instance, index) =>
    graph.updateNode(instance.node.id, {
      instanceOverrides: remapInstanceOverrideState(states[index], {
        node: (id) => id,
        variable: (id) => id,
        target: (id) => renames.get(id) ?? id
      })
    })
  )
  refreshInteractions(
    graph,
    adopted.flatMap(({ node }) => [node, ...graph.flattenTree(node.id).map((each) => each.node)])
  )
  // The owner no longer overrides layers that are now its own or another instance's.
  const remaining = createInstanceOverrideState()
  forEachInstanceOverride(owner.instanceOverrides, (path, field, value) => {
    const inside = adopted.some((instance) => pathStartsWith(path, instance.prefix))
    if (path.length === 0 || (!adoptedPaths.has(overridePathKey(path)) && !inside))
      setInstanceOverride(remaining, path, field, value)
  })
  graph.updateNode(owner.id, { instanceOverrides: remaining })
  return renames
}

/**
 * The layer that has the copy id `id` of `owner`, when the instance still holds it. Content moved
 * out of a slot keeps its copy id where it went, so once its component's layer needs the id for a
 * copy again, the moved layer becomes one of its own and stays there.
 */
export function heldCopy(graph: SceneGraph, owner: SceneNode, id: string): SceneNode | undefined {
  const copy = graph.getNode(id)
  if (!copy || graph.isDescendant(id, owner.id)) return copy
  adoptLayers(graph, owner, [copy])
  return undefined
}

/** Whether adoption keeps a field: one an edit records, a binding's marker, or an interaction. */
export function isAdoptedField(field: string): boolean {
  return (
    isOverridableField(field) ||
    overriddenBindingField(field) !== null ||
    overriddenInteractionId(field) !== undefined
  )
}
