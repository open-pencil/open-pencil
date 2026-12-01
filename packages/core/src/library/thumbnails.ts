import type { SceneGraph } from '@open-pencil/scene-graph'

import { isLibraryComponentAsset } from './asset-keys'
import type { LibraryAssetDescriptor } from './types'

/** The longest side of a library asset's thumbnail, in pixels. */
export const LIBRARY_THUMBNAIL_SIZE = 256

/**
 * Draws a layer of a revision as a PNG whose longest side is `LIBRARY_THUMBNAIL_SIZE`: the app
 * with its canvas renderer, the CLI headless.
 */
export type LibraryThumbnailRenderer = (
  graph: SceneGraph,
  pageId: string,
  nodeId: string
) => Promise<Uint8Array | null>

/**
 * Draws a thumbnail of each published component and set, for catalogs that cannot draw it, by
 * asset key. Drawing may lay out the layers it draws, so the graph is hashed after it.
 */
export async function renderLibraryThumbnails(
  graph: SceneGraph,
  assets: readonly Pick<LibraryAssetDescriptor, 'key' | 'type' | 'sourceId'>[],
  render: LibraryThumbnailRenderer
): Promise<Map<string, Uint8Array>> {
  const thumbnails = new Map<string, Uint8Array>()
  for (const asset of assets) {
    if (!isLibraryComponentAsset(asset)) continue
    const pageId = graph.pageOf(asset.sourceId)
    if (!pageId) continue
    const png = await render(graph, pageId, asset.sourceId)
    if (png) thumbnails.set(asset.key, png)
  }
  return thumbnails
}
