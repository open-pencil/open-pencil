import {
  publishCloudLibrary,
  type CloudAPIClient,
  type CloudObjectFetch
} from '@open-pencil/cloud/client'
import { DOCUMENT_VERSION_NAME_MAX_LENGTH } from '@open-pencil/cloud/contract'
import { parseFigFile } from '@open-pencil/core/io/formats/fig'
import { fittedLayerRenderer, headlessRenderNodes } from '@open-pencil/core/io/formats/raster'
import {
  createLibraryRevision,
  encodeStoredLibraryRevision,
  ensureLibraryAssetKeys,
  LIBRARY_THUMBNAIL_SIZE
} from '@open-pencil/core/library'

/** What publishing a library needs of the API client, so tests can pass a fake one. */
export type LibraryClient = Pick<
  CloudAPIClient,
  'listWorkspaceLibraries' | 'createLibraryUpload' | 'publishLibrary'
>

/** What publishing did to an example's library: published on the version now, or already. */
export type LibraryOutcome = 'published' | 'existing'

/** The components' thumbnails, drawn headlessly as the editor draws them when it publishes. */
const renderThumbnail = fittedLayerRenderer(
  (graph, pageId, nodeIds, { scale }) =>
    headlessRenderNodes(graph, pageId, nodeIds, { scale, format: 'PNG' }),
  LIBRARY_THUMBNAIL_SIZE
)

/**
 * Publishes an example's components as the library `libraryId` on a named version of its gallery
 * document, as the editor publishes a Cloud library: every component of the file, with thumbnails,
 * following the library's newest revision. A version the library is already newest at is left as
 * it is, so running it again for the same release changes nothing.
 */
export async function publishExampleLibrary(input: {
  cloud: LibraryClient
  workspaceId: string
  documentId: string
  versionId: string
  libraryId: string
  name: string
  bytes: Uint8Array
  objectFetch: CloudObjectFetch
}): Promise<LibraryOutcome> {
  const { cloud, libraryId } = input
  const current = (await cloud.listWorkspaceLibraries(input.workspaceId)).find(
    (library) => library.libraryId === libraryId
  )
  if (current?.versionId === input.versionId) return 'existing'
  if (current && current.documentId !== input.documentId) {
    throw new Error(`The library ${libraryId} is another gallery document’s`)
  }
  const graph = await parseFigFile(input.bytes.slice().buffer, { populate: 'all' })
  // A component without a key of its own takes one, as the editor gives it when it publishes.
  ensureLibraryAssetKeys(graph)
  const name = input.name.slice(0, DOCUMENT_VERSION_NAME_MAX_LENGTH)
  const revision = await createLibraryRevision({
    libraryId,
    name,
    graph,
    previousRevisionId: current?.revisionId ?? null,
    renderThumbnail
  })
  const { manifest } = revision
  await publishCloudLibrary({
    cloud,
    documentId: input.documentId,
    versionId: input.versionId,
    bytes: new TextEncoder().encode(JSON.stringify(encodeStoredLibraryRevision(revision))),
    library: {
      libraryId,
      revisionId: manifest.revisionId,
      previousRevisionId: manifest.previousRevisionId,
      name,
      assetCount: manifest.assets.length
    },
    objectFetch: input.objectFetch
  })
  return 'published'
}
