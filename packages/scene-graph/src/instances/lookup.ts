import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { findInstanceAncestor } from './main-component'
import { copiedComponentLayerId } from './overrides'

/** The layer a copy's instance recorded it copies, which a swap keeps apart from `componentId`. */
function recordedSource(graph: SceneGraph, node: SceneNode): string | undefined {
  const owner = node.parentId ? findInstanceAncestor(graph, node.parentId) : undefined
  return owner ? copiedComponentLayerId(owner.instanceOverrides, owner.id, node) : undefined
}

/**
 * The layers a copy was made from, nearest first, through copies of copies: a layer inside a
 * nested instance copies the nested instance's copy, which copies the component's layer. A swap
 * replaces a copy's `componentId`, so at each step the layer its instance recorded it copies is
 * followed too; a copy of a swapped layer reaches the swapped layer's source that way.
 */
export function copySources(graph: SceneGraph, node: SceneNode): Set<string> {
  const found = new Set<string>()
  const queue: string[] = [node.componentId, recordedSource(graph, node)].filter(
    (id): id is string => typeof id === 'string'
  )
  for (const id of queue) {
    if (found.has(id)) continue
    found.add(id)
    const source = graph.getNode(id)
    if (!source) continue
    if (source.componentId) queue.push(source.componentId)
    const recorded = recordedSource(graph, source)
    if (recorded) queue.push(recorded)
  }
  return found
}

/** The copy in `root`'s layers made from the layer `sourceId`, at any depth. */
export function findCopy(
  graph: SceneGraph,
  root: SceneNode,
  sourceId: string
): SceneNode | undefined {
  const queue = graph.getChildren(root.id)
  for (const node of queue) {
    if (copySources(graph, node).has(sourceId)) return node
    for (const child of graph.getChildren(node.id)) queue.push(child)
  }
  return undefined
}

/**
 * The copy an override path names in `instance`: component layer IDs, each inside the copy of the
 * nested instance the one before it names.
 */
export function resolveCopyPath(
  graph: SceneGraph,
  instance: SceneNode,
  sourceIds: readonly string[]
): SceneNode | undefined {
  let current: SceneNode | undefined = instance
  for (const id of sourceIds) current = current ? findCopy(graph, current, id) : undefined
  return current
}
