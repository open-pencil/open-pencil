import { describe, expect, test } from 'bun:test'

import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { SECRET, alice, DELIVERY, setUpWebhook, sentEvent } from '#cloud-tests/helpers/webhooks'
import { DOCUMENT_CHANGED_WINDOW_MS } from '#cloud/contract'
import {
  createWebhookRecorder,
  pruneWebhookDeliveries,
  WEBHOOK_MAXIMUM_ATTEMPTS,
  WebhookTransportError
} from '#cloud/server/webhooks'
import { signWebhook } from '#cloud/server/webhooks/signing'

import { DAY_MS, MINUTE_MS } from '@open-pencil/std/timing'

describe('webhook delivery', () => {
  test('sends each event signed as Standard Webhooks verify it, and records the delivery', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      expect(await hook.deliveries.deliverPending({ ...DELIVERY, now })).toMatchObject({
        claimed: 1,
        delivered: 1
      })
      const [request] = hook.sent
      if (!request) throw new Error('Nothing was sent')
      const event = sentEvent(request)
      expect(request.url).toBe('https://hooks.example.com/openpencil')
      expect(request.headers['webhook-id']).toBe(event.id)
      const timestamp = Number(request.headers['webhook-timestamp'])
      expect(timestamp).toBe(Math.floor(now.getTime() / 1000))
      expect(request.headers['webhook-signature']).toBe(
        signWebhook({ id: event.id, timestamp, body: request.body }, [hook.secret])
      )
      expect(event).toMatchObject({
        type: 'document.created',
        workspace: { id: hook.workspaceId, name: 'Studio' },
        actor: { kind: 'person', id: alice.id, name: 'Alice' },
        data: { document: hook.document }
      })
      const [delivery] = await hook.rows()
      expect(delivery).toMatchObject({ status: 'delivered', attemptCount: 1, responseStatus: 200 })
      // Sent once: a second pass finds nothing due.
      expect((await hook.deliveries.deliverPending(DELIVERY)).claimed).toBe(0)
    } finally {
      await runtime.close()
    }
  })

  test('retries a failure later, waiting longer each time, until it gives up', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      let now = new Date()
      hook.answers.push(500, new WebhookTransportError('timeout', 'No answer'))
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      let [delivery] = await hook.rows()
      expect(delivery).toMatchObject({ status: 'pending', attemptCount: 1, lastError: 'http_500' })
      expect(delivery?.nextAttemptAt.getTime()).toBe(now.getTime() + MINUTE_MS)
      expect((await hook.state()).failingSince?.getTime()).toBe(now.getTime())

      // Not due yet.
      expect((await hook.deliveries.deliverPending({ ...DELIVERY, now })).claimed).toBe(0)
      now = new Date(now.getTime() + MINUTE_MS)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      ;[delivery] = await hook.rows()
      expect(delivery).toMatchObject({ status: 'pending', attemptCount: 2, lastError: 'timeout' })
      expect(delivery?.nextAttemptAt.getTime()).toBe(now.getTime() + 2 * MINUTE_MS)

      await runtime.database
        .updateTable('webhookDelivery')
        .set({ attemptCount: WEBHOOK_MAXIMUM_ATTEMPTS - 1, nextAttemptAt: now })
        .execute()
      hook.answers.push(503)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      ;[delivery] = await hook.rows()
      expect(delivery).toMatchObject({ status: 'failed', attemptCount: WEBHOOK_MAXIMUM_ATTEMPTS })
    } finally {
      await runtime.close()
    }
  })

  test('a comment event carries the whole comment only where the endpoint asked for it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['comment.created'])
      const comment = {
        id: crypto.randomUUID(),
        threadId: crypto.randomUUID(),
        author: { id: alice.id, name: 'Alice' },
        excerpt: 'Looks good',
        body: 'Looks good, **ship it**',
        url: 'https://cloud.example.com/documents/x?comment=y'
      }
      const record = () =>
        hook.recorder.record(runtime.database, {
          workspaceId: hook.workspaceId,
          type: 'comment.created',
          actor: { userId: alice.id },
          data: { document: hook.document, comment }
        })
      await record()
      await runtime.database
        .updateTable('webhookEndpoint')
        .set({ includeCommentText: true })
        .execute()
      await record()
      await hook.deliveries.deliverPending(DELIVERY)
      const [short, whole] = hook.sent.map(sentEvent)
      expect(short?.data).toEqual({
        document: hook.document,
        comment: { ...comment, body: undefined }
      })
      expect(hook.sent[0]?.body).not.toContain('ship it')
      expect(whole?.data).toEqual({ document: hook.document, comment })
    } finally {
      await runtime.close()
    }
  })

  test('a document’s changes wait out their window as one delivery of the latest revision', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.changed'])
      const changed = (revision: string) =>
        hook.recorder.record(runtime.database, {
          workspaceId: hook.workspaceId,
          type: 'document.changed',
          actor: { userId: alice.id },
          data: {
            document: hook.document,
            revision: { id: revision, savedAt: new Date().toISOString() }
          }
        })
      await changed('first')
      const [waiting] = await hook.rows()
      await changed('second')
      const rows = await hook.rows()
      expect(rows).toHaveLength(1)
      expect(rows[0]?.nextAttemptAt.getTime()).toBe(waiting?.nextAttemptAt.getTime() ?? 0)
      expect(rows[0]?.nextAttemptAt.getTime()).toBe(
        (waiting?.createdAt.getTime() ?? 0) + DOCUMENT_CHANGED_WINDOW_MS
      )

      expect((await hook.deliveries.deliverPending(DELIVERY)).claimed).toBe(0)
      await hook.deliveries.deliverPending({
        ...DELIVERY,
        now: new Date(Date.now() + DOCUMENT_CHANGED_WINDOW_MS)
      })
      expect(hook.sent.map((request) => sentEvent(request).data)).toEqual([
        { document: hook.document, revision: expect.objectContaining({ id: 'second' }) }
      ])
      // Once sent, the next change waits as a delivery of its own.
      await changed('third')
      expect(await hook.rows()).toHaveLength(2)
    } finally {
      await runtime.close()
    }
  })

  test('settled deliveries are forgotten after their retention', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      await hook.deliveries.deliverPending({ ...DELIVERY, batchSize: 1 })
      expect(await pruneWebhookDeliveries(runtime.database, new Date(Date.now() + DAY_MS))).toBe(1)
      expect((await hook.rows()).map((row) => row.status)).toEqual(['pending'])
    } finally {
      await runtime.close()
    }
  })

  test('a workspace whose plan dropped webhooks sends nothing more', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'], { webhooksAllowed: false })
      await hook.created()
      expect(await hook.deliveries.deliverPending(DELIVERY)).toMatchObject({ failed: 1 })
      expect(hook.sent).toEqual([])
      expect((await hook.rows())[0]?.lastError).toBe('feature_unavailable')
    } finally {
      await runtime.close()
    }
  })

  test('a change after its window ran out opens a new window instead of replacing what is due', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.changed'])
      let at = new Date()
      const recorder = createWebhookRecorder({
        encryptionSecret: SECRET,
        publicURL: 'https://cloud.example.com',
        now: () => at
      })
      const changed = (revision: string) =>
        recorder.record(runtime.database, {
          workspaceId: hook.workspaceId,
          type: 'document.changed',
          actor: { userId: alice.id },
          data: { document: hook.document, revision: { id: revision, savedAt: at.toISOString() } }
        })
      await changed('first')
      at = new Date(at.getTime() + DOCUMENT_CHANGED_WINDOW_MS + 1)
      await changed('second')
      await hook.deliveries.deliverPending({ ...DELIVERY, now: at })
      expect(hook.sent.map((request) => sentEvent(request).data)).toEqual([
        { document: hook.document, revision: expect.objectContaining({ id: 'first' }) }
      ])
      expect((await hook.rows()).filter((row) => row.status === 'pending')).toHaveLength(1)
    } finally {
      await runtime.close()
    }
  })

  test('a plan that drops webhooks mid-batch stops the rest of it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const plan = { webhooksAllowed: true }
      const hook = await setUpWebhook(runtime, ['document.created'], plan)
      await hook.created()
      await hook.created()
      hook.onSend.push(async () => {
        plan.webhooksAllowed = false
      })
      const result = await hook.deliveries.deliverPending(DELIVERY)
      expect(result).toMatchObject({ delivered: 1, failed: 1 })
      expect(hook.sent).toHaveLength(1)
    } finally {
      await runtime.close()
    }
  })
})
