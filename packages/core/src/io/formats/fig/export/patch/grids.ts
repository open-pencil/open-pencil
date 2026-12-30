import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { ArchiveChangeSummary } from '#core/kiwi/fig/session/archive/changes'

function isOrWasGrid(node: SceneNode): boolean {
  return node.layoutMode === 'GRID' || node.source.fig.layout?.stackMode === 'GRID'
}

/**
 * A grid's record holds the rows its layers add, and a layer the grid places by itself is saved in
 * the cell it shows in, so an edit to a grid or a layer in one can change the records of them all.
 */
export function addGrids(
  graph: SceneGraph,
  changes: ArchiveChangeSummary,
  add: (id: string) => unknown
): void {
  const grids = new Set<string>()
  for (const id of changes.touched) {
    const node = graph.getNode(id)
    if (!node) continue
    if (isOrWasGrid(node)) grids.add(id)
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    if (parent && isOrWasGrid(parent)) grids.add(parent.id)
  }
  for (const id of grids) {
    add(id)
    for (const child of graph.getChildren(id)) add(child.id)
  }
}
