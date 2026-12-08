import type { SceneGraph } from '@open-pencil/scene-graph'

const NAMED_CONTAINERS = 2

export function layerLocation(graph: Pick<SceneGraph, 'getNode'>, nodeId: string): string | null {
  const names: string[] = []
  let container = containerOf(graph, nodeId)
  while (container && names.length < NAMED_CONTAINERS) {
    names.unshift(container.name)
    container = containerOf(graph, container.id)
  }
  if (names.length === 0) {
    return null
  }
  return names.join(' / ')
}

function containerOf(graph: Pick<SceneGraph, 'getNode'>, nodeId: string) {
  const parentId = graph.getNode(nodeId)?.parentId
  const parent = parentId ? graph.getNode(parentId) : undefined
  return parent?.type === 'CANVAS' ? undefined : parent
}
