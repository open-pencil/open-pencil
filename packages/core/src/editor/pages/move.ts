import type { SceneGraph } from '@open-pencil/scene-graph'

export interface MovePageOptions {
  includeInternal?: boolean
}

/** Move a page in graph order. The .fig exporter derives order keys from this order. */
export function movePageInGraph(
  graph: SceneGraph,
  pageId: string,
  index: number,
  options: MovePageOptions = {}
): number | null {
  const rootId = graph.rootId
  const page = graph.getNode(pageId)
  if (page?.type !== 'CANVAS' || page.parentId !== rootId || !Number.isFinite(index)) {
    return null
  }

  const includeInternal = options.includeInternal ?? false
  const pages = graph.getPages(includeInternal)
  const currentIndex = pages.findIndex((candidate) => candidate.id === pageId)
  if (currentIndex === -1) return null

  if (pages.length === 1) return currentIndex

  const nextIndex = Math.max(0, Math.min(Math.trunc(index), pages.length - 1))
  const rootChildren = graph.getChildren(rootId)
  const currentRootIndex = rootChildren.findIndex((child) => child.id === pageId)
  const remainingChildren = rootChildren.filter((child) => child.id !== pageId)
  const remainingPages = remainingChildren.filter(
    (child) => child.type === 'CANVAS' && (includeInternal || !child.internalOnly)
  )
  let rootIndex = remainingChildren.length
  if (nextIndex < remainingPages.length) {
    const nextPage = remainingPages[nextIndex]
    rootIndex = remainingChildren.findIndex((child) => child.id === nextPage.id)
  } else if (remainingPages.length > 0) {
    const lastPage = remainingPages[remainingPages.length - 1]
    rootIndex = remainingChildren.findIndex((child) => child.id === lastPage.id) + 1
  }
  if (currentRootIndex === rootIndex) return nextIndex

  graph.insertChildAt(pageId, rootId, rootIndex)
  return nextIndex
}
