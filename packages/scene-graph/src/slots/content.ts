import { isGeneratedFrame } from '../generated'
import type { SceneGraph } from '../graph'
import {
  deleteLayerOverride,
  instanceLayerSource,
  isSwappedCopy,
  overrideTarget
} from '../instances/addressing'
import { heldCopy } from '../instances/adopt'
import {
  holdsComponents,
  turnCopiesIntoFrames,
  turnCopiesIntoInstances
} from '../instances/component-copies'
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
import { isShownCopy } from '../instances/main-placement'
import { assignmentOverrideField } from '../instances/overrides'
import { trackRenames } from '../instances/renames'
import { syncCopyFromSource } from '../instances/sync'
import type { SceneNode } from '../types'
import { assignOwnSlotContent, ownsSlotContent, slotPropertyId } from './frames'

/**
 * Where layers may be added, moved, or removed under a parent:
 * - `free`: outside any instance, or inside a component definition;
 * - `slot`: inside a slot of an instance, whose content the instance owns or can claim;
 * - `locked`: anywhere else inside an instance, whose layers come from its component, inside the
 *   copy of a component a slot shows, whose layers come from that component, or inside a generated
 *   frame such as a sticky note, whose layers come from its template.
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

/** The copy of a component an instance shows that `parentId` is or sits in directly. */
function shownComponentAround(graph: SceneGraph, parentId: string): SceneNode | undefined {
  const holder = graph.closest(parentId, ({ type }) => type === 'COMPONENT' || type === 'INSTANCE')
  return holder?.type === 'COMPONENT' && isShownCopy(graph, holder) ? holder : undefined
}

export function slotScope(graph: SceneGraph, parentId: string): SlotScope {
  const shown = shownComponentAround(graph, parentId)
  if (shown) {
    return { kind: 'locked', owner: shown }
  }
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
 * Whether `claimSlotContent` would change what layers in the slot are, and not only whose they
 * are: a component's copy there becomes an instance or a frame, and layers in it get new ids.
 */
export function claimTurnsLayers(
  graph: SceneGraph,
  { frame, propertyId }: Extract<SlotScope, { kind: 'slot' }>
): boolean {
  return (
    !ownsSlotContent(graph, frame, propertyId) &&
    frame.childIds.some((id) => holdsComponents(graph, id))
  )
}

/**
 * Make the instance own its slot's content, as Figma does on the first edit: the layers stay
 * where they are, under the ids they have, but stop following the component. What the instance
 * overrode on them becomes their own values; overrides inside nested instances still apply. A
 * copy of a main component, which the component's own slot may hold, becomes an instance of it and
 * keeps its overrides, as it still follows that component.
 */
export function claimSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  if (ownsSlotContent(graph, scope.frame, scope.propertyId)) return
  const { renames } = trackRenames(graph, () => takeOverSlotContent(graph, scope))
  if (renames.size > 0) {
    graph.reportSlotClaim(renames)
  }
}

function takeOverSlotContent(
  graph: SceneGraph,
  { frame, instance, propertyId }: Extract<SlotScope, { kind: 'slot' }>
): void {
  const following = new Set(turnCopiesIntoInstances(graph, graph.getChildren(frame.id)))
  const content: string[] = []
  const visit = (node: SceneNode): void => {
    for (const child of graph.getChildren(node.id)) {
      const address = parseInstanceLayerId(child.id)
      if (address && !following.has(child)) {
        content.push(overridePathKey(address.path))
      }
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
  turnCopiesIntoFrames(graph, frame.childIds)
  assignOwnSlotContent(graph, instance, propertyId)
  for (const { id } of following) {
    graph.syncInstance(id)
  }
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
  // A copy goes back to what its component's layer assigns, which may be content of its own; a
  // swapped one shows another component, whose slot that content never filled.
  const holder =
    isInstanceLayerId(instance.id) &&
    deleteLayerOverride(graph, instance, assignmentOverrideField(propertyId))
  if (holder) graph.updateNode(holder.id, { instanceOverrides: holder.instanceOverrides })
  const inherited = isSwappedCopy(graph, instance)
    ? undefined
    : instanceLayerSource(graph, instance)?.componentPropertyAssignments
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
