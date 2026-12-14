import type { SceneNode } from '@open-pencil/scene-graph'

import type { SceneDependencyClosure } from './dependency-closure'
import type { AssemblyState } from './materialize'
import { recordMapWrites, recordSetWrites } from './writes'

/** Roll back selected-page mutations without cloning unrelated document payloads. */
export function loadPageTransaction(
  state: AssemblyState,
  closure: SceneDependencyClosure,
  action: () => void
): void {
  const { graph } = state
  const snapshots = new Map<SceneNode, SceneNode>()
  const candidateIds = new Set([graph.rootId, ...graph.getPages(true).map((page) => page.id)])
  for (const source of [...closure.contentIds, ...closure.ancestorIds]) {
    const id = state.sources.get(source)
    if (id) candidateIds.add(id)
  }
  for (const id of candidateIds) {
    const node = graph.getNode(id)
    if (node) snapshots.set(node, structuredClone(node))
  }
  // A load writes a page's worth of entries; recording those keeps a failed one undoable
  // without copying what the document holds already, which grows with every page.
  const nodes = recordMapWrites(graph.nodes)
  const maps = [
    recordMapWrites(state.sources),
    recordMapWrites(state.components),
    recordMapWrites(state.componentIds)
  ]
  const sets = [recordSetWrites(state.savedSizeNodes), recordSetWrites(graph.connectorIds)]
  const recorders = [nodes, ...maps, ...sets]
  const nextImportedId = state.nextImportedId
  graph.withBufferedEvents(() => {
    try {
      action()
    } catch (error) {
      for (const recorder of recorders) recorder.stop()
      for (const [id, before] of nodes.prior) {
        if (before.had) continue
        const node = graph.nodes.get(id)
        if (node?.componentId) graph.instanceIndex.get(node.componentId)?.delete(id)
      }
      for (const recorder of recorders) recorder.undo()
      for (const [node, snapshot] of snapshots) {
        if (node.componentId) graph.instanceIndex.get(node.componentId)?.delete(node.id)
        Object.assign(node, snapshot)
        if (node.type === 'INSTANCE' && node.componentId) {
          const entries = graph.instanceIndex.get(node.componentId) ?? new Set<string>()
          entries.add(node.id)
          graph.instanceIndex.set(node.componentId, entries)
        }
      }
      state.nextImportedId = nextImportedId
      for (const [id, entries] of graph.instanceIndex)
        if (!entries.size) graph.instanceIndex.delete(id)
      graph.clearAbsPosCache()
      graph.sharedStyleIndex.invalidate()
      throw error
    } finally {
      for (const recorder of recorders) recorder.stop()
    }
  })
}

/**
 * The layers a load added, each placed before the first layer that follows it in saved order;
 * the layers that were there keep the order they had.
 */
function mergeSavedOrder(
  previous: readonly string[],
  current: readonly string[],
  saved: readonly string[]
): string[] {
  const rank = new Map(saved.map((id, index) => [id, index]))
  const present = new Set(current)
  const earlier = new Set(previous)
  const added = new Set(current.filter((id) => !earlier.has(id)))
  const merged: string[] = []
  let savedIndex = 0

  function appendSavedBefore(end: number): void {
    while (savedIndex < end) {
      const id = saved[savedIndex]
      if (rank.get(id) === savedIndex && added.delete(id)) merged.push(id)
      savedIndex++
    }
  }

  // An edited sibling order can visit ranks out of order. Each saved child is emitted once,
  // before the first retained sibling whose rank is greater.
  for (const id of previous) {
    if (!present.has(id)) continue
    appendSavedBefore(rank.get(id) ?? -1)
    merged.push(id)
  }

  // An addition without a saved rank originally appended after everything inserted so far.
  // Its position in the tail is after the greatest saved rank reached when it arrived.
  const unsaved: { id: string; after: number }[] = []
  let lastRank = savedIndex - 1
  for (const id of added) {
    const index = rank.get(id)
    if (index === undefined) unsaved.push({ id, after: lastRank })
    else lastRank = Math.max(lastRank, index)
  }
  for (const { id, after } of unsaved) {
    appendSavedBefore(after + 1)
    merged.push(id)
  }
  appendSavedBefore(saved.length)
  return merged
}

/**
 * Run a load that adds layers to containers earlier loads built: those keep the order they had,
 * and each new layer takes its saved place among them.
 */
export function keepContainerOrder(
  state: AssemblyState,
  reader: { savedChildIds: (sourceId: string) => readonly string[] },
  containerIds: Iterable<string>,
  load: () => void
): void {
  const containers = [...new Set(containerIds)].flatMap((sourceId) => {
    const layer = state.graph.getNode(state.sources.get(sourceId) ?? '')
    return layer && layer.childIds.length > 0
      ? [{ sourceId, layer, previous: [...layer.childIds] }]
      : []
  })
  load()
  for (const { sourceId, layer, previous } of containers) {
    const saved = reader
      .savedChildIds(sourceId)
      .flatMap((childId) => state.sources.get(childId) ?? [])
    if (saved.length > 0) {
      layer.childIds = mergeSavedOrder(previous, layer.childIds, saved)
    }
  }
}
