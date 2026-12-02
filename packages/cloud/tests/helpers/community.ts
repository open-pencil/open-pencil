import { contractClient } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import { saveDocument } from '#cloud-tests/helpers/save'
import { cloudChecksum } from '#cloud/client'
import {
  createBetterAuthAdapter,
  createCloudApp,
  parseCloudServerConfig,
  type CloudActor,
  type CloudServerConfig
} from '#cloud/server'
import { testClient } from 'hono/testing'

const config = parseCloudServerConfig({
  deployment: 'self-hosted',
  publicURL: 'http://localhost:8787',
  databaseURL: 'postgresql://test:test@localhost/test',
  authSecret: 'integration-test-secret-at-least-32-characters',
  s3Endpoint: 'http://localhost:9000',
  s3Region: 'us-east-1',
  s3Bucket: 'openpencil',
  s3AccessKeyId: 'openpencil',
  s3SecretAccessKey: 'openpencil-secret'
})

const alice: CloudActor = { userId: 'alice', email: 'alice@example.com', name: 'Alice' }

/** Every gallery's database, until `closeGalleries` closes them after a test. */
const opened: { close(): Promise<void> }[] = []

/** Closes the databases of the galleries a test made; run after each test. */
export async function closeGalleries(): Promise<void> {
  for (const runtime of opened.splice(0)) await runtime.close()
}

/**
 * Alice's server with two workspaces: Community, which the deployment names as its gallery, and
 * Studio, which stays private. Requests to `community` come from nobody signed in.
 */
export async function gallery() {
  const runtime = await createCloudTestDatabase()
  opened.push(runtime)
  const objects = createMemoryObjectStore()
  const app = (serverConfig: CloudServerConfig, signedIn: boolean) =>
    createCloudApp({
      config: serverConfig,
      database: runtime.database,
      auth: createBetterAuthAdapter(serverConfig, runtime.database),
      objects: objects.store,
      resolveSession: async () => (signedIn ? alice : null)
    })
  const ownerApp = app(config, true)
  const ownerAPI = contractClient(ownerApp)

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
  const community = app({ ...config, community: { workspaceId: communityId } }, false)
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
      app({ ...config, community: { workspaceId: communityId, tourDocumentId: tour } }, false),
    withoutGalleryAPI: contractClient(app(config, false))
  }
}
