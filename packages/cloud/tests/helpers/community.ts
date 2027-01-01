import { cloudTestApp } from '#cloud-tests/helpers/app'
import { cloudTestConfig } from '#cloud-tests/helpers/config'
import { contractClient } from '#cloud-tests/helpers/contract'
import { saveDocument } from '#cloud-tests/helpers/save'
import { cloudChecksum } from '#cloud/client'
import { testClient } from 'hono/testing'

const config = cloudTestConfig()

/**
 * Alice's server with two workspaces: Community, which the deployment names as its gallery, and
 * Studio, which stays private. Requests to `community` come from nobody signed in.
 */
export async function gallery() {
  const { runtime, objects, api: ownerAPI, appFor } = await cloudTestApp({ config })

  async function workspace(name: string) {
    const created = await ownerAPI.workspaces.create({ body: { name } })
    return created.workspace.id
  }
  async function document(workspaceId: string, name: string) {
    const created = await ownerAPI.documents.create({ params: { workspaceId }, body: { name } })
    return created.document.id
  }
  const save = (
    documentId: string,
    baseRevisionId: string | null,
    label: string,
    cover?: Uint8Array
  ) =>
    saveDocument(
      { api: ownerAPI, database: runtime.database, objects: objects.store },
      documentId,
      baseRevisionId,
      label,
      cover
    )
  async function nameVersion(documentId: string, name: string, description = '') {
    const named = await ownerAPI.versions.save({
      params: { documentId },
      body: { name, description }
    })
    return named.version.id
  }

  /** Publishes a named version as the library `libraryId`, its file holding `label`. */
  async function publishLibrary(
    target: { documentId: string; versionId: string },
    libraryId: string,
    label: string,
    previousRevisionId: string | null = null
  ) {
    const bytes = new TextEncoder().encode(JSON.stringify({ label }))
    const checksum = await cloudChecksum(bytes)
    const upload = await ownerAPI.libraries.createUpload({
      params: { documentId: target.documentId },
      body: { byteSize: bytes.byteLength, checksum, contentType: 'application/json' }
    })
    const row = await runtime.database
      .selectFrom('upload')
      .select('objectKey')
      .where('id', '=', upload.id)
      .executeTakeFirstOrThrow()
    await objects.store.write({
      key: row.objectKey,
      bytes,
      checksum,
      contentType: 'application/json'
    })
    const library = {
      libraryId,
      revisionId: `${libraryId}-${label}`,
      previousRevisionId,
      name: libraryId,
      assetCount: 2
    }
    await ownerAPI.libraries.publish({
      params: target,
      body: { uploadId: upload.id, checksum, library }
    })
    return { ...library, checksum }
  }

  const communityId = await workspace('Community')
  const studioId = await workspace('Studio')
  const community = appFor(null, {
    config: { ...config, community: { workspaceId: communityId } }
  })
  return {
    runtime,
    ownerAPI,
    workspace: { community: communityId, studio: studioId },
    document,
    save,
    nameVersion,
    publishLibrary,
    objects,
    visitor: testClient(community),
    visitorAPI: contractClient(community),
    /** A request to the gallery's server as a page sends it, headers and all. */
    request: (path: string, init?: RequestInit) => community.request(path, init),
    /** The gallery's server, naming `tour` as the tour editors open. */
    withTour: (tour: string) =>
      appFor(null, {
        config: { ...config, community: { workspaceId: communityId, tourDocumentId: tour } }
      }),
    withoutGalleryAPI: contractClient(appFor(null, { config }))
  }
}
