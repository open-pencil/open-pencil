import type { SceneGraph } from '../graph'
import { isOwnedSlotContent } from '../slots/frames'
import type { SceneNode } from '../types'
import { createsComponentCycle, nearestParent } from './cycles'
import { isInstanceLayerId } from './layer-ids'
import { findInstanceAncestor } from './main-component'

/** Whether a layer has the type of a component or a set, as an instance's copy of one also does. */
export function isComponentOrSet(node: Pick<SceneNode, 'type'>): boolean {
  return node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'
}

/**
 * Whether main components can go under `parentId`: anywhere but inside an instance, whose slots
 * show instances of them, as in Figma.
 */
export function canHoldMainComponents(graph: SceneGraph, parentId: string): boolean {
  return !findInstanceAncestor(graph, parentId)
}

/**
 * Whether a layer is an instance's copy, which keeps the type of the layer it shows. Content of a
 * slot the instance owns is none, though it keeps the id it had as one.
 */
export function isShownCopy(graph: SceneGraph, node: SceneNode): boolean {
  return (
    isInstanceLayerId(node.id) &&
    !!findInstanceAncestor(graph, node.id) &&
    !isOwnedSlotContent(graph, node)
  )
}

/**
 * The outermost main components and sets in a layer, itself included. What an instance shows
 * counts for nothing: a copy of a component is not a main one.
 */
export function outermostMainComponents(graph: SceneGraph, nodeId: string): SceneNode[] {
  const node = graph.getNode(nodeId)
  if (!node || node.type === 'INSTANCE') {
    return []
  }
  if (isComponentOrSet(node) && !isShownCopy(graph, node)) {
    return [node]
  }
  return node.childIds.flatMap((id) => outermostMainComponents(graph, id))
}

/** Whether moving `nodeId` under `parentId` would put a main component inside an instance. */
export function putsMainInInstance(graph: SceneGraph, nodeId: string, parentId: string): boolean {
  return (
    graph.getNode(nodeId)?.parentId !== parentId &&
    !canHoldMainComponents(graph, parentId) &&
    outermostMainComponents(graph, nodeId).length > 0
  )
}

/**
 * Whether a person or a script may move `nodeId` under `parentId`: not a component into itself,
 * nor a main component into an instance.
 */
export function canMoveLayerInto(graph: SceneGraph, nodeId: string, parentId: string): boolean {
  return (
    !createsComponentCycle(graph, nodeId, parentId) && !putsMainInInstance(graph, nodeId, parentId)
  )
}

/** `parentId`, or its nearest ancestor that main components can go under. */
export function mainSafeParent(graph: SceneGraph, parentId: string): string {
  return nearestParent(graph, parentId, (candidateId) => canHoldMainComponents(graph, candidateId))
}

/** `parentId`, or its nearest ancestor these layers may move into. */
export function layerSafeParent(
  graph: SceneGraph,
  parentId: string,
  nodeIds: readonly string[]
): string {
  return nearestParent(graph, parentId, (candidateId) =>
    nodeIds.every((id) => canMoveLayerInto(graph, id, candidateId))
  )
}

/**
 * The main components and sets inside instances, innermost first, which no `.fig` can say: a room
 * shared with an older build, or two people's edits at once, can leave one there. One that another
 * of them holds with no instance between goes along with that one, as a variant does with its set.
 */
export function mainComponentsInInstances(graph: SceneGraph): SceneNode[] {
  const held = new Set(
    [...graph.nodes.values()].filter(
      (node) =>
        isComponentOrSet(node) &&
        !!findInstanceAncestor(graph, node.id) &&
        !isShownCopy(graph, node)
    )
  )
  return [...held]
    .filter(({ parentId }) => {
      const holder =
        parentId && graph.closest(parentId, (node) => node.type === 'INSTANCE' || held.has(node))
      return !!holder && holder.type === 'INSTANCE'
    })
    .toSorted((a, b) => graph.depthOf(b.id) - graph.depthOf(a.id))
}
