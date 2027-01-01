import { describe, expect, test } from 'bun:test'

import { alice, cloudTestApp } from '#cloud-tests/helpers/app'
import { outcome } from '#cloud-tests/helpers/contract'
import { createDocumentService, type CloudActor } from '#cloud/server'
import * as v from 'valibot'

const checksum = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='

async function testApp(actor: CloudActor = alice) {
  const { runtime, objects, api, as } = await cloudTestApp({ actor })
  const workspace = await api.workspaces.create({
    body: { name: 'Documents', slug: 'documents-team' }
  })
  return {
    runtime,
    objects,
    api,
    workspaceId: workspace.workspace.id,
    as
  }
}

/** What accepting an invitation leaves: the grant the API then changes. */
async function invitationGrant(
  context: Awaited<ReturnType<typeof testApp>>,
  documentId: string,
  userId: string
) {
  await context.runtime.database
    .insertInto('documentGrant')
    .values({ id: crypto.randomUUID(), documentId, userId, permission: 'view', createdBy: 'alice' })
    .execute()
}

describe('Cloud document routes', () => {
  test('creates and lists document metadata', async () => {
    const context = await testApp()
    const created = await context.api.documents.create({
      params: { workspaceId: context.workspaceId },
      body: { name: 'Homepage' }
    })
    expect(created.document.version).toBe(0)

    expect(
      await context.api.documents.list({ params: { workspaceId: context.workspaceId } })
    ).toMatchObject({
      documents: [
        { id: created.document.id, name: 'Homepage', kind: 'design', currentRevisionId: null }
      ]
    })

    const board = await context.api.documents.create({
      params: { workspaceId: context.workspaceId },
      body: { name: 'Retro', kind: 'board' }
    })
    expect(board).toMatchObject({ document: { name: 'Retro', kind: 'board' } })
  })

  test.each([false, true])(
    'commits immutable revisions with direct grant: %s',
    async (directGrant) => {
      const context = await testApp()
      const document = await context.api.documents.create({
        params: { workspaceId: context.workspaceId },
        body: { name: 'Homepage' }
      })
      if (directGrant) {
        await invitationGrant(context, document.document.id, 'bob')
        await context.api.sharing.putGrant({
          params: { documentId: document.document.id, userId: 'bob' },
          body: { permission: 'edit' }
        })
        context.as({ userId: 'bob', email: 'bob@example.com', name: 'Bob' })
        expect(
          await outcome(
            context.api.documents.list({ params: { workspaceId: context.workspaceId } })
          )
        ).toMatchObject({ status: 404 })
      }
      const upload = await context.api.documents.createUpload({
        params: { documentId: document.document.id },
        body: {
          baseRevisionId: null,
          byteSize: 128,
          checksum,
          contentType: 'application/octet-stream'
        }
      })
      const uploadRow = await context.runtime.database
        .selectFrom('upload')
        .select('objectKey')
        .where('id', '=', upload.id)
        .executeTakeFirstOrThrow()
      context.objects.put(uploadRow.objectKey, {
        byteSize: 128,
        checksum,
        checksumVerification: 'native',
        contentType: 'application/octet-stream'
      })

      const committed = await context.api.documents.commitUpload({
        params: { uploadId: upload.id },
        body: { checksum, name: 'Updated homepage', kind: 'board' }
      })
      expect(committed.document.currentRevisionId).toBeString()
      expect(committed.document.version).toBe(1)
      expect(committed.document.name).toBe('Updated homepage')
      expect(committed.document.kind).toBe('board')

      expect(
        await context.api.documents.commitUpload({
          params: { uploadId: upload.id },
          body: { checksum, name: 'Stale retry' }
        })
      ).toMatchObject({
        document: {
          name: 'Updated homepage',
          currentRevisionId: committed.document.currentRevisionId,
          version: 1
        }
      })

      context.as(alice)
      expect(
        await context.api.documents.usage({ params: { workspaceId: context.workspaceId } })
      ).toEqual({
        usage: { bytesUsed: 128, objectCount: 1, documentCount: 1 }
      })

      expect(
        await context.api.documents.download({ params: { documentId: document.document.id } })
      ).toMatchObject({
        document: {
          document: { id: document.document.id, version: 1, name: 'Updated homepage' },
          revisionId: committed.document.currentRevisionId,
          byteSize: 128,
          checksum,
          download: { method: 'GET' }
        }
      })

      const revision = await context.runtime.database
        .selectFrom('documentRevision')
        .select(['parentRevisionId'])
        .executeTakeFirstOrThrow()
      expect(revision.parentRevisionId).toBeNull()
    }
  )

  test('abandons and deletes expired pending uploads', async () => {
    const context = await testApp()
    const document = await context.api.documents.create({
      params: { workspaceId: context.workspaceId },
      body: { name: 'Homepage' }
    })
    const upload = await context.api.documents.createUpload({
      params: { documentId: document.document.id },
      body: {
        baseRevisionId: null,
        byteSize: 128,
        checksum,
        contentType: 'application/octet-stream'
      }
    })
    const row = await context.runtime.database
      .selectFrom('upload')
      .select('objectKey')
      .where('id', '=', upload.id)
      .executeTakeFirstOrThrow()
    const service = createDocumentService(context.runtime.database, context.objects.store)
    expect(await service.cleanupExpiredUploads(new Date(Date.now() + 16 * 60 * 1000))).toBe(1)
    expect(context.objects.deletedKeys).toEqual([row.objectKey])
    expect(
      await context.runtime.database
        .selectFrom('upload')
        .select('status')
        .where('id', '=', upload.id)
        .executeTakeFirstOrThrow()
    ).toEqual({ status: 'abandoned' })
  })

  test('rejects stale base revisions and unverified uploads', async () => {
    const context = await testApp()
    const document = await context.api.documents.create({
      params: { workspaceId: context.workspaceId },
      body: { name: 'Homepage' }
    })
    expect(
      await outcome(
        context.api.documents.createUpload({
          params: { documentId: document.document.id },
          body: {
            baseRevisionId: crypto.randomUUID(),
            byteSize: 128,
            checksum,
            contentType: 'application/octet-stream'
          }
        })
      )
    ).toMatchObject({ status: 409 })

    const upload = await context.api.documents.createUpload({
      params: { documentId: document.document.id },
      body: {
        baseRevisionId: null,
        byteSize: 128,
        checksum,
        contentType: 'application/octet-stream'
      }
    })
    expect(
      await outcome(
        context.api.documents.commitUpload({
          params: { uploadId: upload.id },
          body: { checksum }
        })
      )
    ).toEqual({ status: 422, code: 'invalid_upload' })
    expect(
      await context.runtime.database
        .selectFrom('upload')
        .select('status')
        .where('id', '=', upload.id)
        .executeTakeFirstOrThrow()
    ).toEqual({ status: 'pending' })
  })

  test('answers a commit with its own revision when another lands before the reply', async () => {
    const context = await testApp()
    const document = await context.api.documents.create({
      params: { workspaceId: context.workspaceId },
      body: { name: 'Homepage' }
    })
    const documentId = document.document.id
    async function stagedUpload(baseRevisionId: string | null) {
      const upload = await context.api.documents.createUpload({
        params: { documentId },
        body: { baseRevisionId, byteSize: 128, checksum, contentType: 'application/octet-stream' }
      })
      const row = await context.runtime.database
        .selectFrom('upload')
        .select('objectKey')
        .where('id', '=', upload.id)
        .executeTakeFirstOrThrow()
      context.objects.put(row.objectKey, {
        byteSize: 128,
        checksum,
        checksumVerification: 'native',
        contentType: 'application/octet-stream'
      })
      return upload.id
    }
    const first = await stagedUpload(null)
    async function landSuccessor() {
      const own = await context.runtime.database
        .selectFrom('document')
        .select('currentRevisionId')
        .where('id', '=', documentId)
        .executeTakeFirstOrThrow()
      const next = await context.api.documents.commitUpload({
        params: { uploadId: await stagedUpload(own.currentRevisionId) },
        body: { checksum }
      })
      return next.document.currentRevisionId
    }
    // Another editor's save lands once this commit's is in, and anything read after waits for it.
    let successor: Promise<string | null> | undefined
    const documents = createDocumentService(
      context.runtime.database.withPlugin({
        transformQuery: (args) => args.node,
        async transformResult(args) {
          await successor
          return args.result
        }
      }),
      context.objects.store,
      { onVersionsChanged: () => (successor = landSuccessor()) }
    )

    const committed = await documents.commitUpload(alice.userId, first, {
      checksum,
      images: []
    })

    const revision = await context.runtime.database
      .selectFrom('documentRevision')
      .select('id')
      .where('documentId', '=', documentId)
      .where('parentRevisionId', 'is', null)
      .executeTakeFirstOrThrow()
    // The other save did land, as a revision of its own.
    const landed = await successor
    expect(landed).toEqual(expect.any(String))
    expect(landed).not.toBe(revision.id)
    expect(committed.currentRevisionId).toBe(revision.id)
  })
})

describe('documents shared with a person', () => {
  const bob: CloudActor = { userId: 'bob', email: 'bob@example.com', name: 'Bob' }
  const SharedDocuments = v.object({
    documents: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        kind: v.string(),
        workspaceName: v.string(),
        permission: v.string(),
        sharedBy: v.nullable(v.object({ name: v.string() }))
      })
    )
  })

  test('lists direct grants outside the person’s workspaces, with their kind, until they are revoked', async () => {
    const aliceAccount = crypto.randomUUID()
    const context = await testApp({ ...alice, userId: aliceAccount })
    const now = new Date()
    await context.runtime.database
      .insertInto('user')
      .values({
        id: aliceAccount,
        name: 'Alice',
        email: 'alice@example.com',
        emailVerified: true,
        image: null,
        banExpires: null,
        createdAt: now,
        updatedAt: now
      })
      .execute()
    const created = await context.api.documents.create({
      params: { workspaceId: context.workspaceId },
      body: { name: 'Brief', kind: 'board' }
    })
    const documentId = created.document.id
    await invitationGrant(context, documentId, 'bob')
    await context.api.sharing.putGrant({
      params: { documentId, userId: 'bob' },
      body: { permission: 'view' }
    })

    context.as(bob)
    const shared = v.parse(SharedDocuments, await context.api.documents.listShared())
    expect(shared.documents).toEqual([
      {
        id: documentId,
        name: 'Brief',
        kind: 'board',
        workspaceName: 'Documents',
        permission: 'view',
        sharedBy: { name: 'Alice' }
      }
    ])

    await context.runtime.database
      .insertInto('workspaceMember')
      .values({ workspaceId: context.workspaceId, userId: 'bob', role: 'viewer' })
      .execute()
    const asMember = await context.api.documents.listShared()
    expect(asMember.documents).toEqual([])

    await context.runtime.database
      .deleteFrom('workspaceMember')
      .where('userId', '=', 'bob')
      .execute()
    context.as({ ...alice, userId: aliceAccount })
    expect(
      await outcome(context.api.sharing.revokeGrant({ params: { documentId, userId: 'bob' } }))
    ).toBe('ok')
    context.as(bob)
    const afterRevoke = await context.api.documents.listShared()
    expect(afterRevoke.documents).toEqual([])
  })
})
