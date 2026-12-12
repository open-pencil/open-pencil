import type { SceneGraph } from '@open-pencil/scene-graph'

/**
 * Notes where each layer laying out `roots` can move or resize is: the layers above them, up to
 * their page, and the layers in each auto layout among those. The function returned names the
 * ones that moved or resized since.
 */
export function watchPlacementsAround(graph: SceneGraph, roots: readonly string[]): () => string[] {
  const placed = new Map<string, string>()
  const note = (id: string) => {
    if (!placed.has(id)) placed.set(id, placementOf(graph, id))
  }
  for (const id of roots) {
    for (let node = graph.getNode(graph.getNode(id)?.parentId ?? ''); node;) {
      if (node.type === 'CANVAS') break
      note(node.id)
      if (node.layoutMode !== 'NONE') for (const childId of node.childIds) note(childId)
      node = node.parentId ? graph.getNode(node.parentId) : undefined
    }
  }
  return () => [...placed].filter(([id, was]) => placementOf(graph, id) !== was).map(([id]) => id)
}

function placementOf(graph: SceneGraph, id: string): string {
  const node = graph.getNode(id)
  return node ? `${node.x},${node.y},${node.width},${node.height}` : ''
}
