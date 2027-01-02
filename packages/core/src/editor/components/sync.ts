import type { SceneGraph } from '@open-pencil/scene-graph'

import { computeAllLayouts } from '#core/layout'

/**
 * The components holding a layer, or being it, innermost first. A component can sit inside
 * another, whose instances show copies of its layers too.
 */
function componentsHolding(graph: SceneGraph, id: string): string[] {
  const components: string[] = []
  // The walk visits every ancestor; `closest` stops on a parent cycle in bad data.
  graph.closest(id, (node) => {
    if (node.type === 'COMPONENT') components.push(node.id)
    return false
  })
  return components
}

/**
 * The components to sync after `seeds` changed, each before the components that hold it or its
 * instances, so a copy of an instance syncs from a component already synced.
 */
export function componentSyncOrder(graph: SceneGraph, seeds: Set<string>): string[] {
  const dependents = new Map<string, Set<string>>()
  const discover = (id: string): void => {
    if (dependents.has(id)) return
    const parents = new Set(componentsHolding(graph, id))
    parents.delete(id)
    dependents.set(id, parents)
    for (const instance of graph.getInstances(id)) {
      for (const parent of componentsHolding(graph, instance.id)) parents.add(parent)
    }
    for (const parent of parents) discover(parent)
  }
  for (const id of seeds) discover(id)
  const result: string[] = []
  const active = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string): void => {
    if (active.has(id)) throw new Error('Cyclic component synchronization dependency')
    if (visited.has(id)) return
    active.add(id)
    for (const parent of dependents.get(id) ?? []) visit(parent)
    active.delete(id)
    visited.add(id)
    result.push(id)
  }
  for (const id of seeds) visit(id)
  return result.reverse()
}

/**
 * Brings the instances of every component holding one of `ids` in line with it, inner components
 * first, and returns those components. A removed layer is found through the parent it left.
 */
export function syncComponentsHolding(graph: SceneGraph, ids: Iterable<string>): Set<string> {
  const componentIds = new Set<string>()
  for (const id of ids) {
    for (const component of componentsHolding(graph, id)) componentIds.add(component)
  }
  graph.syncInstancesTogether(componentSyncOrder(graph, componentIds))
  return componentIds
}

type ComputeLayouts = (graph: SceneGraph, scopeId?: string) => void

/**
 * Only the pages that actually changed need layout work: the edited subtrees, the components
 * they belong to, and every instance of those components, which may sit on another page.
 */
function affectedPageIds(
  graph: SceneGraph,
  editedIds: Iterable<string>,
  componentIds: Iterable<string>
): Set<string> {
  const pageIds = new Set<string>()
  const addPageOf = (nodeId: string) => {
    // Layout recomputation is scoped to pages.
    const pageId = graph.pageOf(nodeId)
    if (pageId) pageIds.add(pageId)
  }

  for (const id of editedIds) addPageOf(id)
  for (const componentId of componentIds) {
    addPageOf(componentId)
    for (const instance of graph.getInstances(componentId)) addPageOf(instance.id)
  }
  return pageIds
}

export function createComponentSyncScheduler(
  getGraph: () => SceneGraph,
  requestRender: () => void,
  computeLayouts: ComputeLayouts = computeAllLayouts
) {
  let pendingComponentSync: Set<string> | null = null
  let isFlushingComponentSync = false
  let syncPaused = false

  function flushComponentSync() {
    const ids = pendingComponentSync
    if (!ids) return
    pendingComponentSync = null
    isFlushingComponentSync = true
    try {
      const graph = getGraph()
      const componentIds = syncComponentsHolding(graph, ids)
      if (componentIds.size > 0) {
        const pageIds = affectedPageIds(graph, ids, componentIds)
        if (pageIds.size === 0) computeLayouts(graph)
        else for (const pageId of pageIds) computeLayouts(graph, pageId)
        requestRender()
      }
    } finally {
      isFlushingComponentSync = false
    }
  }

  function scheduleComponentSync(nodeId: string) {
    // Import/materialization has already resolved component overrides. These updates
    // are not authored component edits and must not reset instances to their defaults.
    // Layout's own writes are results, not edits: it lays out the instances too, and the edit
    // that made it run has already scheduled its sync. A collaborator's change arrives with its
    // instances already synced; syncing them again here would copy new layers in twice (#2451).
    const graph = getGraph()
    if (syncPaused || isFlushingComponentSync) return
    if (graph.isApplyingImportedState || graph.isApplyingLayout || graph.isApplyingPeerChanges) {
      return
    }
    if (!pendingComponentSync) {
      pendingComponentSync = new Set()
      queueMicrotask(flushComponentSync)
    }
    pendingComponentSync.add(nodeId)
  }

  return {
    scheduleComponentSync,
    /** Brings instances in line with the component edits scheduled so far, now. */
    flushComponentSync,
    /** Instances are being brought in line with their components: results, not edits. */
    isSyncingComponents: () => isFlushingComponentSync,
    /**
     * Runs `fn` without scheduling component syncs for its writes, for an edit that already
     * gives every instance layer what syncing would, such as converting each stored color.
     */
    withoutComponentSync: <T>(fn: () => T): T => {
      const previous = syncPaused
      syncPaused = true
      try {
        return fn()
      } finally {
        syncPaused = previous
      }
    }
  }
}
