import { uniqBy } from 'es-toolkit'

import type { LintIgnore, SceneGraph } from '@open-pencil/scene-graph'
import { lintIgnoreKey } from '@open-pencil/scene-graph/plugin-data'

export function ignoresOnPages(
  ignores: readonly LintIgnore[],
  graph: Pick<SceneGraph, 'getNode' | 'pageOf'>,
  pageIds: readonly string[]
): LintIgnore[] {
  const pageOrder = new Map(pageIds.map((pageId, index) => [pageId, index]))
  const placed = uniqBy(ignores, lintIgnoreKey).flatMap((ignore) => {
    const pageId = graph.getNode(ignore.nodeId) ? graph.pageOf(ignore.nodeId) : null
    const order = pageId === null ? undefined : pageOrder.get(pageId)
    return order === undefined ? [] : [{ ignore, order }]
  })
  return placed.toSorted((first, second) => first.order - second.order).map(({ ignore }) => ignore)
}
