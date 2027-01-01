import { expectDefined } from '#test-support/assert'

import type { NodeType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'

export function collectAllNodes(graph: SceneGraph): SceneNode[] {
  const all: SceneNode[] = []
  function walk(id: string) {
    const node = graph.getNode(id)
    if (!node) return
    all.push(node)
    for (const child of graph.getChildren(id)) {
      walk(child.id)
    }
  }
  for (const page of graph.getPages()) {
    for (const child of graph.getChildren(page.id)) {
      walk(child.id)
    }
  }
  return all
}

/** The layers under `id`, depth first in document order, without the layer itself. */
export function layersUnder(graph: SceneGraph, id: string): SceneNode[] {
  return graph.flattenTree(id).map(({ node }) => node)
}

/** The names of the layers under `id`, as `layersUnder` orders them; none without an `id`. */
export function namesUnder(graph: SceneGraph, id: string | undefined): string[] {
  return id === undefined ? [] : layersUnder(graph, id).map((node) => node.name)
}

export function countByType(nodes: SceneNode[]): Map<NodeType, number> {
  const counts = new Map<NodeType, number>()
  for (const node of nodes) {
    counts.set(node.type, (counts.get(node.type) ?? 0) + 1)
  }
  return counts
}

/** The first layer, page included, called `name`, failing the test when there is none. */
export function layerNamed(graph: SceneGraph, name: string): SceneNode {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    `layer ${name}`
  )
}

/** The page called `name`, failing the test when there is none; internal pages do not count. */
export function pageNamed(graph: SceneGraph, name: string): SceneNode {
  return expectDefined(
    graph.getPages().find((page) => page.name === name),
    `page ${name}`
  )
}

export function childNamed(
  graph: SceneGraph,
  parent: SceneNode | undefined,
  name: string
): SceneNode | undefined {
  return parent ? graph.getChildren(parent.id).find((node) => node.name === name) : undefined
}

export function childMatching(
  graph: SceneGraph,
  parent: SceneNode | undefined,
  predicate: (node: SceneNode) => boolean
): SceneNode | undefined {
  return parent ? graph.getChildren(parent.id).find(predicate) : undefined
}

export function previewChild(
  graph: SceneGraph,
  nodes: SceneNode[],
  name: string
): SceneNode | undefined {
  const preview = nodes.find((node) => node.name === 'Preview Thumbnail')
  return childNamed(graph, preview, name)
}
