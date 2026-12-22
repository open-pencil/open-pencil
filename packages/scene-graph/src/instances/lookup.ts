import { isEqual } from 'es-toolkit/predicate'

import { appendAll } from '@open-pencil/std/arrays'

import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { instanceLayerLineage } from './addressing'
import { instanceLayerId, instanceScope, layerSegments } from './layer-ids'

/**
 * The layers a copy was made from, nearest first, through copies of copies: a layer inside a
 * nested instance copies the nested instance's copy, which copies the component's layer. Below
 * a swap they are the layers of the component swapped in.
 */
export function copySources(graph: SceneGraph, node: SceneNode): Set<string> {
  return new Set(instanceLayerLineage(graph, node).map((source) => source.id))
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
 * nested instance the one before it names, as the copy's own id spells them. A layer named as the
 * copy an instance of the component holds names that instance too, which counts once.
 */
export function resolveCopyPath(
  graph: SceneGraph,
  instance: SceneNode,
  sourceIds: readonly string[]
): SceneNode | undefined {
  if (sourceIds.length === 0) return instance
  const { owner, prefix } = instanceScope(instance)
  const path: string[] = []
  for (const id of sourceIds) {
    const segments = layerSegments(graph, { id })
    let shared = Math.min(segments.length - 1, path.length)
    while (shared > 0 && !isEqual(segments.slice(0, shared), path.slice(-shared))) shared--
    appendAll(path, segments.slice(shared))
  }
  return graph.getNode(instanceLayerId(owner, [...prefix, ...path]))
}
