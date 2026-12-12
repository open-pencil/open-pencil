import { fittedLayerRenderer, renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import {
  ensureLibraryAssetKeys,
  LIBRARY_THUMBNAIL_SIZE,
  publishableLibraryAssets,
  type LibraryAssetChange,
  type LibraryThumbnailRenderer
} from '@open-pencil/core/library'
import type { SourceLibraryPublication } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'

/**
 * The library a document publishes as, in the catalog chosen now: `revisionId` is the revision the
 * next publish follows, or null where the document has not published this library yet.
 */
export type LibraryPublication = Omit<SourceLibraryPublication, 'revisionId'> & {
  revisionId: string | null
}

/** Every asset the document can publish, each as an addition to a library not published yet. */
export function unpublishedLibraryChanges(editor: EditorStore): LibraryAssetChange[] {
  ensureLibraryAssetKeys(editor.graph)
  return publishableLibraryAssets(editor.graph).map((asset) => ({
    kind: 'added' as const,
    asset: { ...asset, contentHash: '' }
  }))
}

/** Draws published components with the editor's canvas renderer, once it has one. */
export function libraryThumbnailRenderer(
  editor: EditorStore
): LibraryThumbnailRenderer | undefined {
  const { renderer } = editor
  if (!renderer) return undefined
  return fittedLayerRenderer(
    (graph, pageId, nodeIds, { scale }) =>
      renderNodesToImage(renderer.ck, renderer, graph, pageId, nodeIds, { scale, format: 'PNG' }),
    LIBRARY_THUMBNAIL_SIZE
  )
}
