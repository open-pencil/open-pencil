import { isGeneratedFrame } from '../generated'
import type { SceneGraph } from '../graph'
import {
  deleteLayerOverride,
  instanceLayerSource,
  isSwappedCopy,
  overrideTarget
} from '../instances/addressing'
import { heldCopy } from '../instances/adopt'
import { groupCopyRemovals } from '../instances/copies'
import {
  instanceLayerId,
  isInstanceLayerId,
  layerSegments,
  overridePathKey,
  parseInstanceLayerId,
  parseOverridePathKey,
  pathStartsWith
} from '../instances/layer-ids'
import { assignmentOverrideField } from '../instances/overrides'
import { syncCopyFromSource } from '../instances/sync'
import type { SceneNode } from '../types'
import { assignOwnSlotContent, isOwnedSlotContent, ownsSlotContent, slotPropertyId } from './frames'

/**
 * Where layers may be added, moved, or removed under a parent:
 * - `free`: outside any instance, or inside a component definition;
 * - `slot`: inside a slot of an instance, whose content the instance owns or can claim;
 * - `locked`: anywhere else inside an instance, whose layers come from its component, or inside a
 *   generated frame such as a sticky note, whose layers come from its template.
 */
export type SlotScope =
  | { kind: 'free' }
  | { kind: 'slot'; frame: SceneNode; instance: SceneNode; propertyId: string }
  | { kind: 'locked'; owner: SceneNode }

function parentOf(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  return node.parentId ? graph.nodes.get(node.parentId) : undefined
}

function nearestInstance(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  let current = parentOf(graph, node)
  while (current && current.type !== 'INSTANCE') current = parentOf(graph, current)
  return current
}

export function slotScope(graph: SceneGraph, parentId: string): SlotScope {
  let current = graph.nodes.get(parentId)
  while (current) {
    const propertyId = slotPropertyId(current)
    if (propertyId) {
      const instance = nearestInstance(graph, current)
      return instance ? { kind: 'slot', frame: current, instance, propertyId } : { kind: 'free' }
    }
    if (current.type === 'INSTANCE' || isGeneratedFrame(current))
      return { kind: 'locked', owner: current }
    current = parentOf(graph, current)
  }
  return { kind: 'free' }
}

/**
 * Make the instance own its slot's content, as Figma does on the first edit: the layers stay
 * where they are, under the ids they have, but stop following the component. What the instance
 * overrode on them becomes their own values; overrides inside nested instances still apply.
 */
export function claimSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  const { frame, instance, propertyId } = scope
  if (ownsSlotContent(graph, frame, propertyId)) return
  const content: string[] = []
  const visit = (node: SceneNode): void => {
    for (const child of graph.getChildren(node.id)) {
      const address = parseInstanceLayerId(child.id)
      if (address) content.push(overridePathKey(address.path))
      if (child.type !== 'INSTANCE') visit(child)
    }
  }
  visit(frame)
  const owner = overrideTarget(graph, frame)?.owner
  const { layers } = owner?.instanceOverrides ?? { layers: new Map() }
  if (owner && content.some((key) => layers.has(key))) {
    graph.willChangeNode(owner)
    for (const key of content) layers.delete(key)
    graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
  }
  assignOwnSlotContent(graph, instance, propertyId)
}

/**
 * The paths the copies of a slot's component content have in the instance whose slot frame,
 * at `framePath`, copies that slot: every layer inside the component's slot frame.
 */
function componentContentPaths(
  graph: SceneGraph,
  source: SceneNode,
  framePath: readonly string[]
): string[][] {
  if (framePath.length === 0) return []
  const prefix = framePath.slice(0, framePath.length - layerSegments(graph, source).length)
  return graph.flattenTree(source.id).map(({ node }) => [...prefix, ...layerSegments(graph, node)])
}

/**
 * What a reset slot goes back to: what the layer `instance` copies assigns, which may be content
 * of its own. A swapped copy shows another component, whose slot that content never filled, and
 * one in a slot its instance owns follows no layer, so both show their own component's default.
 */
function inheritedAssignments(graph: SceneGraph, instance: SceneNode) {
  if (isSwappedCopy(graph, instance) || isOwnedSlotContent(graph, instance)) return undefined
  return instanceLayerSource(graph, instance)?.componentPropertyAssignments
}

/** Return the slot to its component's content: the instance stops owning it. */
export function resetSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  const { frame, instance, propertyId } = scope
  // The slot frame's component layer holds the content it goes back to; without one there is
  // nothing to build again, so the slot keeps what it has.
  const source = instanceLayerSource(graph, frame)
  if (!source) return
  // What the owner overrides on the layers in the slot goes with them, inside nested instances
  // too: the copies the component's content builds again are named as they were. That covers
  // the layers in it now and the copies of the component's content, deleted ones included.
  const target = overrideTarget(graph, frame)
  const owner = target?.owner
  const contentPaths = componentContentPaths(graph, source, target?.path ?? [])
  // Content moved out of the slot takes what the owner overrides on it along, before that goes.
  if (owner)
    for (const path of contentPaths) heldCopy(graph, owner, instanceLayerId(owner.id, path))
  const paths = [
    ...graph.flattenTree(frame.id).flatMap(({ node }) => {
      const address = parseInstanceLayerId(node.id)
      return address && address.owner === owner?.id ? [address.path] : []
    }),
    ...contentPaths
  ]
  const layers = owner?.instanceOverrides.layers
  const dropped = layers
    ? [...layers.keys()].filter((key) => {
        const path = parseOverridePathKey(key)
        return paths.some((inside) => pathStartsWith(path, inside))
      })
    : []
  if (owner && layers && dropped.length > 0) {
    graph.willChangeNode(owner)
    for (const key of dropped) layers.delete(key)
    graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
  }
  for (const childId of Array.from(frame.childIds)) graph.deleteNode(childId)
  const holder =
    isInstanceLayerId(instance.id) &&
    deleteLayerOverride(graph, instance, assignmentOverrideField(propertyId))
  if (holder) graph.updateNode(holder.id, { instanceOverrides: holder.instanceOverrides })
  const inherited = inheritedAssignments(graph, instance)
  const assignments = { ...instance.componentPropertyAssignments }
  if (inherited && Object.hasOwn(inherited, propertyId))
    assignments[propertyId] = inherited[propertyId]
  else Reflect.deleteProperty(assignments, propertyId)
  graph.updateNode(instance.id, { componentPropertyAssignments: assignments })
  // Syncing the slot's frame from the layer it copies builds the component's content again.
  groupCopyRemovals(graph, (removals) => syncCopyFromSource(graph, frame, removals))
}

/** Remove everything from the slot; the instance keeps owning it, now empty. */
export function clearSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  claimSlotContent(graph, scope)
  for (const childId of Array.from(scope.frame.childIds)) graph.deleteNode(childId)
}
