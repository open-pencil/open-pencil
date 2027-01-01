import { isEqual, mapValues, pick, zip } from 'es-toolkit'

import { componentPropertyDefinitions } from '../components/properties'
import { CONNECTOR_END_FIELDS, resolvedEnds } from '../connectors/ends'
import type { SceneGraph } from '../graph'
import { refreshInteractions } from '../instances/interactions'
import { isInstanceLayerId } from '../instances/layer-ids'
import {
  instanceSwapLookup,
  instanceSwapPropertyIds,
  overriddenAssignmentId,
  remapInstanceOverrideState,
  swapPropertyIds,
  type InstanceOverrideState
} from '../instances/overrides'
import { copiedReferences } from '../instances/own-content'
import { resolvedInteractions } from '../interactions/followed'
import { mapInteractionReferences } from '../interactions/references'
import { remapStyleRunReferences } from '../text/references'
import type { SceneNode } from '../types'

/** How a layer's references to other layers are resolved anew. */
export interface ReferenceResolvers {
  /** The component a reference names now; `previous` is the one the layer named, if any. */
  component: (id: string, previous: string | null) => string
  /** The layer an override names now; `component` is the one its instance now draws. */
  layer: (id: string, component: string | null) => string
  /** The layer a connector's end follows, or an interaction goes to, now. */
  endpoint: (id: string) => string
  /**
   * The layer a text link names now. Without it links keep naming their layers, as Figma's
   * duplicate and paste do (desktop 126); copies into another document, which lacks those
   * layers, pass it.
   */
  link?: (id: string) => string
  variable: (id: string) => string
}

/** Copies placed in another document, whose text links must follow the copy. */
export interface CopiedReferenceOptions {
  followTextLinks?: boolean
  /**
   * Layers the target already holds in place of ones left out of the copy, by the ID each stands
   * for. References to them point there; the layers themselves are not copies and stay as they are.
   */
  aliases?: ReadonlyMap<string, string>
}

/** Whether an instance records a property value for an instance inside it. */
function recordsPropertyValues(state: InstanceOverrideState): boolean {
  for (const fields of state.layers.values())
    for (const field of fields.keys()) if (overriddenAssignmentId(field) !== undefined) return true
  return false
}

/**
 * `node`'s references to other layers, resolved anew: its main component, the layers its
 * overrides change and the components they swap in, the components its instance-swap properties
 * default to or are set to, and the layers its connector ends and interactions name. `previous` is the layer
 * whose references these replace, so a resolver can keep what it already pointed at. Only the
 * fields whose references change are returned: every write is an update collaboration sends.
 */
export function resolvedReferences(
  node: SceneNode,
  previous: SceneNode,
  resolve: ReferenceResolvers,
  isSwapProperty: (propertyId: string) => boolean
): Partial<SceneNode> {
  const changes: Partial<SceneNode> = {}
  const componentId = node.componentId
    ? resolve.component(node.componentId, previous.componentId)
    : null
  if (componentId !== node.componentId) changes.componentId = componentId
  const overrides = remapInstanceOverrideState(node.instanceOverrides, {
    node: (id) => resolve.layer(id, componentId),
    swapProperty: isSwapProperty,
    variable: resolve.variable,
    link: resolve.link,
    target: resolve.endpoint
  })
  if (!isEqual(overrides, node.instanceOverrides)) changes.instanceOverrides = overrides
  const previousDefaults = new Map(
    previous.componentPropertyDefinitions.map((definition) => [
      definition.id,
      definition.defaultValue
    ])
  )
  const definitions = node.componentPropertyDefinitions.map((definition) =>
    definition.type === 'INSTANCE_SWAP' && definition.defaultValue
      ? {
          ...definition,
          defaultValue: resolve.component(
            definition.defaultValue,
            previousDefaults.get(definition.id) ?? null
          )
        }
      : definition
  )
  if (!isEqual(definitions, node.componentPropertyDefinitions))
    changes.componentPropertyDefinitions = definitions
  const references = copiedReferences(node.componentPropertyReferences, (id) =>
    resolve.layer(id, null)
  )
  if (!isEqual(references, node.componentPropertyReferences))
    changes.componentPropertyReferences = references
  const assignments = mapValues(node.componentPropertyAssignments, (value, id) =>
    isSwapProperty(id)
      ? resolve.component(value, previous.componentPropertyAssignments[id] ?? null)
      : value
  )
  if (!isEqual(assignments, node.componentPropertyAssignments))
    changes.componentPropertyAssignments = assignments
  Object.assign(changes, resolvedLayerLinks(node, resolve.endpoint))
  if (resolve.link) {
    const styleRuns = remapStyleRunReferences(node.styleRuns, {
      variable: (id) => id,
      style: (id) => id,
      node: resolve.link
    })
    if (!isEqual(styleRuns, node.styleRuns)) changes.styleRuns = styleRuns
  }
  return changes
}

/**
 * Points copied layers at one another, as `prepareNodeTransfer` does for a paste: an instance's
 * main component, the layers its overrides change and the components they swap in, the
 * components an instance-swap property defaults to or is set to, and the layers a connector's
 * ends follow. `mappedIds` maps each copied layer to its copy, such as a library copy or a design
 * JSX render folded into the layers it replaces; a reference outside the copy stays as it is, and
 * so do variable IDs, since the copies keep their source's variables. Text links follow the copy
 * only with `followTextLinks`, and `aliases` points references at layers already there.
 */
export function remapCopiedReferences(
  graph: SceneGraph,
  mappedIds: ReadonlyMap<string, string>,
  options: CopiedReferenceOptions = {}
): void {
  const mapped = (id: string) => mappedIds.get(id) ?? options.aliases?.get(id) ?? id
  const resolve: ReferenceResolvers = {
    component: mapped,
    layer: mapped,
    endpoint: mapped,
    link: options.followTextLinks ? mapped : undefined,
    variable: (id) => id
  }
  // A layer copied out of an instance names what it did there, not its component's layers.
  for (const [from, to] of mappedIds) {
    const copy = graph.getNode(to)
    if (!copy || !isInstanceLayerId(from) || isInstanceLayerId(to)) continue
    if (copy.interactions.length > 0) {
      const interactions = resolvedInteractions(graph, { ...copy, id: from })
      if (!isEqual(interactions, copy.interactions)) graph.updateNode(to, { interactions })
    }
    if (copy.type !== 'CONNECTOR') continue
    const ends = resolvedEnds(graph, { ...copy, id: from })
    if (!isEqual(ends, pick(copy, CONNECTOR_END_FIELDS))) graph.updateNode(to, ends)
  }
  const copies = [...mappedIds.values()].flatMap((id) => graph.getNode(id) ?? [])
  const copiedSwaps = instanceSwapPropertyIds(copies)
  // Values an instance records for the instances inside it name properties of their components,
  // which may be anywhere in the document; those are looked up there, once and only if asked.
  const documentSwap = instanceSwapLookup(() => graph.getAllNodes())
  for (const node of copies) {
    // An instance's swap property may be defined on a component the copy leaves behind.
    const own = new Set(swapPropertyIds(componentPropertyDefinitions(graph, node)))
    const recorded = recordsPropertyValues(node.instanceOverrides)
    const isSwapProperty = (id: string) =>
      copiedSwaps.has(id) || own.has(id) || (recorded && documentSwap(id))
    const changes = resolvedReferences(node, node, resolve, isSwapProperty)
    if (Object.keys(changes).length > 0) graph.updateNode(node.id, changes)
  }
  refreshInteractions(graph, copies)
}

/** The connector ends and interactions of `node` that name another layer once `layer` maps them. */
function resolvedLayerLinks(node: SceneNode, layer: (id: string) => string): Partial<SceneNode> {
  const changes: Partial<SceneNode> = {}
  for (const field of CONNECTOR_END_FIELDS) {
    const endpoint = node[field]
    const nodeId = endpoint?.nodeId ? layer(endpoint.nodeId) : null
    if (endpoint && nodeId && nodeId !== endpoint.nodeId) changes[field] = { ...endpoint, nodeId }
  }
  const interactions = mapInteractionReferences(node.interactions, { target: layer })
  if (!isEqual(interactions, node.interactions)) changes.interactions = interactions
  return changes
}

/**
 * Joins trees cloned one by one from layers copied together: a connector or interaction that
 * names a layer of another tree takes that tree's copy of it. An instance's claims do too, but
 * what it follows its component for stays the component's, as in Figma's paste (desktop 126).
 */
export function linkClonedTrees(
  graph: SceneGraph,
  clones: ReadonlyArray<{ sourceId: string; cloneId: string }>
): void {
  if (clones.length < 2) return
  const copies = new Map<string, string>()
  const pair = (sourceId: string, cloneId: string): void => {
    copies.set(sourceId, cloneId)
    const cloned = graph.getNode(cloneId)?.childIds ?? []
    for (const [child, copy] of zip(graph.getNode(sourceId)?.childIds ?? [], cloned))
      if (child && copy) pair(child, copy)
  }
  for (const { sourceId, cloneId } of clones) pair(sourceId, cloneId)
  const layer = (named: string) => copies.get(named) ?? named
  const cloned = [...copies.values()].flatMap((id) => graph.getNode(id) ?? [])
  for (const node of cloned) {
    if (isInstanceLayerId(node.id)) continue
    const changes = resolvedLayerLinks(node, layer)
    const instanceOverrides = remapInstanceOverrideState(node.instanceOverrides, {
      node: (id) => id,
      variable: (id) => id,
      target: layer
    })
    if (!isEqual(instanceOverrides, node.instanceOverrides))
      changes.instanceOverrides = instanceOverrides
    if (Object.keys(changes).length > 0) graph.updateNode(node.id, changes)
  }
  refreshInteractions(graph, cloned)
}
