import type { SceneGraph } from '@open-pencil/scene-graph'

function createAsset(graph: SceneGraph, pageId: string, name: string) {
  graph.createNode('COMPONENT', pageId, { name, symbolDescription: 'Library component' })
}

/** `count` components on the page, named in the order the Assets panel lists them. */
export function createAssetCollection(graph: SceneGraph, pageId: string, count: number): void {
  for (let index = 0; index < count; index++) {
    createAsset(graph, pageId, `Asset ${String(index).padStart(3, '0')}`)
  }
}

/**
 * `count` components on the page, then `pages` more pages of one component each, which the panel
 * lists after them: tall rows of assets first, then page names between single rows.
 */
export function createAssetPages(
  graph: SceneGraph,
  pageId: string,
  count: number,
  pages: number
): void {
  createAssetCollection(graph, pageId, count)
  for (let index = 0; index < pages; index++) {
    const name = String(index).padStart(3, '0')
    createAsset(graph, graph.addPage(`Sheet ${name}`).id, `Single ${name}`)
  }
}
