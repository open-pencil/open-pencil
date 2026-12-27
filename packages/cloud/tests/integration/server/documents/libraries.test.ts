import { describe, expect, test } from 'bun:test'

import { contractClient, outcome } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import type { PublishedLibrary } from '#cloud/contract'
import {
  createBetterAuthAdapter,
  createCloudApp,
  parseCloudServerConfig,
  type CloudActor
} from '#cloud/server'
import { documentObjects } from '#cloud/server/cleanup/documents'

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
const bob: CloudActor = { userId: 'bob', email: 'bob@example.com', name: 'Bob' }
const FILE_BYTES = 128

/** A checksum the memory store takes at its word, one per file a test sends. */
function checksumOf(index: number): string {
  return `${String.fromCharCode(64 + index).repeat(43)}=`
}

async function testApp() {
  const runtime = await createCloudTestDatabase()
  const objects = createMemoryObjectStore()
  let actor = alice
  const app = createCloudApp({
    config,
    database: runtime.database,
    auth: createBetterAuthAdapter(config, runtime.database),
    objects: objects.store,
    resolveSession: async () => actor
  })
  const api = contractClient(app)
  const workspace = await api.workspaces.create({ body: { name: 'Studio' } })
  const workspaceId = workspace.workspace.id
  let files = 0

  /** Puts a file where an upload said, as the editor's transfer would. */
  async function store(uploadId: string, checksum: string) {
    const row = await runtime.database
      .selectFrom('upload')
      .select('objectKey')
      .where('id', '=', uploadId)
      .executeTakeFirstOrThrow()
    objects.put(row.objectKey, {
      byteSize: FILE_BYTES,
      checksum,
      checksumVerification: 'native',
      contentType: row.objectKey.endsWith('.json') ? 'application/json' : 'application/octet-stream'
    })
  }

  const currentRevision = new Map<string, string | null>()

  /** Saves the document once more and names that state, as publishing does first. */
  async function saveAndName(documentId: string, name: string) {
    const checksum = checksumOf(++files)
    const upload = await api.documents.createUpload({
      params: { documentId },
      body: {
        baseRevisionId: currentRevision.get(documentId) ?? null,
        byteSize: FILE_BYTES,
        checksum,
        contentType: 'application/octet-stream'
      }
    })
    await store(upload.id, checksum)
    const committed = await api.documents.commitUpload({
      params: { uploadId: upload.id },
      body: { checksum }
    })
    currentRevision.set(documentId, committed.document.currentRevisionId)
    const { version } = await api.versions.save({ params: { documentId }, body: { name } })
    return { documentId, versionId: version.id }
  }

  /** A document of the workspace, saved once and named. */
  async function namedDocument(name: string) {
    const created = await api.documents.create({ params: { workspaceId }, body: { name } })
    return saveAndName(created.document.id, name)
  }

  /** Publishes the version as the library the editor described, with a file of its own. */
  async function publish(
    target: { documentId: string; versionId: string },
    library: PublishedLibrary
  ) {
    const checksum = checksumOf(++files)
    const upload = await api.libraries.createUpload({
      params: { documentId: target.documentId },
      body: { byteSize: FILE_BYTES, checksum, contentType: 'application/json' }
    })
    await store(upload.id, checksum)
    return api.libraries.publish({
      params: target,
      body: { uploadId: upload.id, checksum, library }
    })
  }

  return {
    runtime,
    api,
    workspaceId,
    namedDocument,
    saveAndName,
    publish,
    signIn(next: CloudActor) {
      actor = next
    }
  }
}

function library(overrides: Partial<PublishedLibrary> = {}): PublishedLibrary {
  return {
    libraryId: 'brand',
    revisionId: 'revision-1',
    previousRevisionId: null,
    name: 'Brand',
    assetCount: 3,
    ...overrides
  }
}

describe('Cloud libraries', () => {
  test('lists a published document as its workspace’s library, at its newest revision', async () => {
    const context = await testApp()
    try {
      const source = await context.namedDocument('Brand kit')
      await context.publish(source, library())
      const next = await context.saveAndName(source.documentId, 'Brand kit 2')
      await context.publish(
        next,
        library({ revisionId: 'revision-2', previousRevisionId: 'revision-1', assetCount: 4 })
      )

      const { libraries } = await context.api.libraries.list({
        params: { workspaceId: context.workspaceId }
      })
      expect(libraries).toEqual([
        expect.objectContaining({
          libraryId: 'brand',
          revisionId: 'revision-2',
          name: 'Brand',
          assetCount: 4,
          documentId: source.documentId,
          versionId: next.versionId
        })
      ])

      const newest = await context.api.libraries.download({
        params: { workspaceId: context.workspaceId, libraryId: 'brand' },
        query: {}
      })
      expect(newest.library.revisionId).toBe('revision-2')
      expect(newest.byteSize).toBe(FILE_BYTES)
      // A file that still uses the first revision opens it.
      const first = await context.api.libraries.download({
        params: { workspaceId: context.workspaceId, libraryId: 'brand' },
        query: { revisionId: 'revision-1' }
      })
      expect(first.library.versionId).toBe(source.versionId)
      expect(first.download.url).not.toBe(newest.download.url)

      // Home marks the document as the library, and its history the versions published.
      const { documents } = await context.api.documents.list({
        params: { workspaceId: context.workspaceId }
      })
      expect(documents.find((document) => document.id === source.documentId)?.library).toEqual({
        libraryId: 'brand',
        name: 'Brand'
      })
      const history = await context.api.versions.list({
        params: { documentId: source.documentId },
        query: {}
      })
      expect(
        history.versions.filter((version) => version.library).map((version) => version.id)
      ).toEqual([next.versionId, source.versionId])
    } finally {
      await context.runtime.close()
    }
  })

  test('refuses a revision that does not follow the newest, and an ID another document holds', async () => {
    const context = await testApp()
    try {
      const source = await context.namedDocument('Brand kit')
      await context.publish(source, library())
      expect(
        await outcome(
          context.publish(source, library({ revisionId: 'revision-2', previousRevisionId: null }))
        )
      ).toMatchObject({ status: 409, code: 'revision_conflict' })
      // A version keeps the revision it was published at, which files using it still read.
      expect(
        await outcome(
          context.publish(
            source,
            library({ revisionId: 'revision-2', previousRevisionId: 'revision-1' })
          )
        )
      ).toMatchObject({ status: 409, code: 'revision_conflict' })

      const other = await context.namedDocument('Copy of Brand kit')
      expect(await outcome(context.publish(other, library()))).toMatchObject({
        status: 409,
        code: 'library_taken'
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('lets the workspace’s viewers use a library and only its editors publish it', async () => {
    const context = await testApp()
    try {
      const source = await context.namedDocument('Brand kit')
      await context.publish(source, library())
      await context.runtime.database
        .insertInto('workspaceMember')
        .values({ workspaceId: context.workspaceId, userId: bob.userId, role: 'viewer' })
        .execute()

      context.signIn(bob)
      const { libraries } = await context.api.libraries.list({
        params: { workspaceId: context.workspaceId }
      })
      expect(libraries.map((item) => item.libraryId)).toEqual(['brand'])
      expect(
        await outcome(
          context.api.libraries.createUpload({
            params: { documentId: source.documentId },
            body: { byteSize: FILE_BYTES, checksum: checksumOf(9), contentType: 'application/json' }
          })
        )
      ).toMatchObject({ status: 403 })

      context.signIn({ userId: 'carol', email: 'carol@example.com', name: 'Carol' })
      expect(
        await outcome(context.api.libraries.list({ params: { workspaceId: context.workspaceId } }))
      ).toMatchObject({ status: 404 })
    } finally {
      await context.runtime.close()
    }
  })

  test('leaves a library in Trash out of the list, and frees its files with the document', async () => {
    const context = await testApp()
    try {
      const source = await context.namedDocument('Brand kit')
      await context.publish(source, library())
      const held = await documentObjects(context.runtime.database, source.documentId)
      expect(held.filter((object) => object.objectKey.endsWith('.json'))).toHaveLength(1)

      await context.api.documents.remove({ params: { documentId: source.documentId } })
      const { libraries } = await context.api.libraries.list({
        params: { workspaceId: context.workspaceId }
      })
      // Listed for its ID, which is still the document's, but not to enable.
      expect(libraries).toEqual([
        expect.objectContaining({
          libraryId: 'brand',
          documentId: source.documentId,
          available: false
        })
      ])
      expect(
        await outcome(
          context.api.libraries.download({
            params: { workspaceId: context.workspaceId, libraryId: 'brand' },
            query: {}
          })
        )
      ).toMatchObject({ status: 404 })
      // Its ID stays its own, so restoring it never finds another document holding it.
      const other = await context.namedDocument('Another kit')
      expect(await outcome(context.publish(other, library()))).toMatchObject({
        status: 409,
        code: 'library_taken'
      })
    } finally {
      await context.runtime.close()
    }
  })
})
