import { compact } from 'es-toolkit/array'

import type { SceneGraph } from '@open-pencil/scene-graph'

import type { FigArchiveAccess } from '#core/kiwi/fig/session/archive/access'
import { archiveBaseline } from '#core/kiwi/fig/session/archive/changes'
import {
  hasPendingReaderPages,
  isReaderPagePending,
  populateFigPage
} from '#core/kiwi/fig/session/document-state'

export function loadPendingPages(
  graph: SceneGraph,
  pageIdsByGuid: ReadonlyMap<string, string>,
  pageGuids: readonly string[]
): boolean {
  let loaded = false
  for (const pageGuid of pageGuids) {
    const pageId = pageIdsByGuid.get(pageGuid)
    if (pageId && isReaderPagePending(graph, pageId)) {
      loaded = populateFigPage(graph, pageId) || loaded
    }
  }
  return loaded
}

export async function loadRemovedModePages(
  graph: SceneGraph,
  archive: FigArchiveAccess,
  pageIdsByGuid: ReadonlyMap<string, string>
): Promise<boolean> {
  if (!hasPendingReaderPages(graph)) {
    return false
  }
  const modeIds = savedModeIdsRemovedSince(graph)
  if (modeIds.length === 0) {
    return false
  }
  return loadPendingPages(graph, pageIdsByGuid, await archive.modePages(modeIds))
}

function savedModeIdsRemovedSince(graph: SceneGraph): string[] {
  return (archiveBaseline(graph)?.collections ?? []).flatMap(([id, saved]) => {
    const collection = graph.variableCollections.get(id)
    if (!collection) {
      return []
    }
    const kept = new Set(collection.modes.map((mode) => mode.modeId))
    const withTheirLibraryModes = saved.modes
      .filter((mode) => !kept.has(mode.modeId))
      .flatMap((mode) => compact([mode.modeId, mode.libraryModeId]))
    return withTheirLibraryModes
  })
}
