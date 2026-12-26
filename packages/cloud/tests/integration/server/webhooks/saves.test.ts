import { describe, expect, test } from 'bun:test'

import { contractClient } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import { saveDocument } from '#cloud-tests/helpers/save'
import { webhookEventSchema, type WebhookEvent } from '#cloud/contract'
import {
  createBetterAuthAdapter,
  createCloudApp,
  parseCloudServerConfig,
  type CloudActor
} from '#cloud/server'
import { decryptWebhookValue } from '#cloud/server/webhooks/crypto'
import * as v from 'valibot'

const config = parseCloudServerConfig({
  deployment: 'self-hosted',
  publicURL: 'https://cloud.example.com',
  databaseURL: 'postgresql://test:test@localhost/test',
  authSecret: 'integration-test-secret-at-least-32-characters',
  s3Endpoint: 'http://localhost:9000',
  s3Region: 'us-east-1',
  s3Bucket: 'openpencil',
  s3AccessKeyId: 'openpencil',
  s3SecretAccessKey: 'openpencil-secret'
})
const alice = { userId: crypto.randomUUID(), email: 'alice@example.com', name: 'Alice' }
const READY = { id: 'ready', name: 'Ready for dev' }
const REVIEW = { id: 'review', name: 'In review' }

/** A workspace with a document and an endpoint that hears about saves. */
async function savedDocument() {
  const runtime = await createCloudTestDatabase()
  await runtime.database
    .insertInto('user')
    .values({ id: alice.userId, name: alice.name, email: alice.email, emailVerified: true })
    .execute()
  const objects = createMemoryObjectStore().store
  const actor: CloudActor = alice
  const app = createCloudApp({
    config,
    database: runtime.database,
    auth: createBetterAuthAdapter(config, runtime.database),
    objects,
    resolveSession: async () => actor
  })
  const api = contractClient(app, { Origin: config.publicURL })
  const { workspace } = await api.workspaces.create({ body: { name: 'Studio' } })
  const { endpoint } = await api.webhooks.create({
    params: { workspaceId: workspace.id },
    body: {
      url: 'https://hooks.example.com/openpencil',
      events: ['document.created', 'document.renamed', 'document.changed', 'status.changed']
    }
  })
  const { document } = await api.documents.create({
    params: { workspaceId: workspace.id },
    body: { name: 'Checkout' }
  })
  const saver = { api, database: runtime.database, objects }
  async function events(type: WebhookEvent['type']): Promise<WebhookEvent[]> {
    const rows = await runtime.database
      .selectFrom('webhookDelivery')
      .select('payloadEncrypted')
      .where('endpointId', '=', endpoint.id)
      .where('type', '=', type)
      .orderBy('createdAt')
      .execute()
    return Promise.all(
      rows.map(async (row) =>
        v.parse(
          v.pipe(v.string(), v.parseJson(), webhookEventSchema),
          await decryptWebhookValue(config.authSecret, endpoint.id, 'payload', row.payloadEncrypted)
        )
      )
    )
  }
  return { runtime, saver, documentId: document.id, events }
}

describe('webhook events from saves', () => {
  test('a save that retitles the document is told as a rename', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      const first = await saveDocument(saver, documentId, null, 'one')
      await saveDocument(saver, documentId, first, 'two', undefined, { name: 'Checkout v2' })
      expect((await events('document.renamed')).map((event) => event.data)).toEqual([
        expect.objectContaining({
          document: expect.objectContaining({ name: 'Checkout v2' }),
          previousName: 'Checkout'
        })
      ])
    } finally {
      await runtime.close()
    }
  })

  test('saves in a burst wait as one change, naming the latest revision', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      const first = await saveDocument(saver, documentId, null, 'one')
      const second = await saveDocument(saver, documentId, first, 'two')
      const changes = await events('document.changed')
      expect(changes.map((event) => event.data)).toEqual([
        expect.objectContaining({ revision: expect.objectContaining({ id: second }) })
      ])
    } finally {
      await runtime.close()
    }
  })

  test('statuses a save changed are told, compared with the save before', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      const layer = { id: '1:4', name: 'Payment' }
      const first = await saveDocument(saver, documentId, null, 'one', undefined, {
        statuses: [{ ...layer, status: REVIEW }]
      })
      const second = await saveDocument(saver, documentId, first, 'two', undefined, {
        statuses: [{ ...layer, status: READY }]
      })
      await saveDocument(saver, documentId, second, 'three', undefined, { statuses: [] })
      expect((await events('status.changed')).map((event) => event.data)).toEqual([
        expect.objectContaining({
          revision: { id: first },
          layers: [{ ...layer, status: REVIEW, previousStatus: null }]
        }),
        expect.objectContaining({
          revision: { id: second },
          layers: [{ ...layer, status: READY, previousStatus: REVIEW }]
        }),
        expect.objectContaining({
          layers: [{ ...layer, status: null, previousStatus: READY }]
        })
      ])
    } finally {
      await runtime.close()
    }
  })

  test('the first list a document with earlier saves reports only sets where to compare from', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      const first = await saveDocument(saver, documentId, null, 'one')
      await saveDocument(saver, documentId, first, 'two', undefined, {
        statuses: [{ id: '1:4', name: 'Payment', status: READY }]
      })
      expect(await events('status.changed')).toEqual([])
    } finally {
      await runtime.close()
    }
  })

  test('a save after one that reported no statuses is not told as changing them', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      const layer = { id: '1:4', name: 'Payment' }
      const first = await saveDocument(saver, documentId, null, 'one', undefined, { statuses: [] })
      // An older editor may have set the status the next save reports.
      const second = await saveDocument(saver, documentId, first, 'two')
      const third = await saveDocument(saver, documentId, second, 'three', undefined, {
        statuses: [{ ...layer, status: READY }]
      })
      expect(await events('status.changed')).toEqual([])
      await saveDocument(saver, documentId, third, 'four', undefined, { statuses: [] })
      expect(await events('status.changed')).toHaveLength(1)
    } finally {
      await runtime.close()
    }
  })

  test('a restore tells what it changed, and the next save only its own changes', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      const statuses = [{ id: '1:4', name: 'Payment', status: READY }]
      await saveDocument(saver, documentId, null, 'one', undefined, { statuses })
      const { version } = await saver.api.versions.save({
        params: { documentId },
        body: { name: 'Approved' }
      })
      await saveDocument(saver, documentId, version.revisionId, 'two', undefined, { statuses: [] })
      const { document } = await saver.api.versions.restore({
        params: { documentId, versionId: version.id }
      })
      const restored = document.currentRevisionId
      const told = (await events('status.changed')).map((event) => event.data)
      expect(told).toHaveLength(3)
      expect(told).toContainEqual(
        expect.objectContaining({
          revision: { id: restored },
          layers: [{ id: '1:4', name: 'Payment', status: READY, previousStatus: null }]
        })
      )
      expect((await events('document.changed')).map((event) => event.data)).toEqual([
        expect.objectContaining({ revision: expect.objectContaining({ id: restored }) })
      ])
      await saveDocument(saver, documentId, restored, 'three', undefined, { statuses })
      expect(await events('status.changed')).toHaveLength(3)
    } finally {
      await runtime.close()
    }
  })

  test('a document made from a version is told as created', async () => {
    const { runtime, saver, documentId, events } = await savedDocument()
    try {
      await saveDocument(saver, documentId, null, 'one')
      const { version } = await saver.api.versions.save({
        params: { documentId },
        body: { name: 'Approved' }
      })
      const { document } = await saver.api.versions.duplicate({
        params: { documentId, versionId: version.id },
        body: { name: 'Checkout, approved' }
      })
      expect((await events('document.created')).map((event) => event.data)).toContainEqual({
        document: expect.objectContaining({ id: document.id, name: 'Checkout, approved' })
      })
    } finally {
      await runtime.close()
    }
  })
})
