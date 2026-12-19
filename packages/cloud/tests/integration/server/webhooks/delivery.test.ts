import { describe, expect, test } from 'bun:test'

import { createCloudTestDatabase, type CloudTestDatabase } from '#cloud-tests/helpers/database'
import {
  DOCUMENT_CHANGED_WINDOW_MS,
  webhookEventSchema,
  type SubscribableWebhookEvent,
  type WebhookEvent
} from '#cloud/contract'
import {
  createWebhookDeliveryService,
  createWebhookEndpointService,
  createWebhookRecorder,
  pruneWebhookDeliveries,
  WEBHOOK_FAILING_PAUSE_MS,
  WEBHOOK_MAXIMUM_ATTEMPTS,
  WebhookTransportError,
  type WebhookPause,
  type WebhookRequest
} from '#cloud/server/webhooks'
import { signWebhook } from '#cloud/server/webhooks/signing'
import * as v from 'valibot'

import { DAY_MS, MINUTE_MS } from '@open-pencil/std/timing'

const SECRET = 'webhook-delivery-test-secret-at-least-32-characters'
const alice = { id: crypto.randomUUID(), name: 'Alice' }
const DELIVERY = { batchSize: 50, leaseDurationMs: MINUTE_MS }

type Answer = number | WebhookTransportError

/** A workspace with Alice as its admin, and one endpoint subscribed to `events`. */
async function setUp(
  runtime: CloudTestDatabase,
  events: SubscribableWebhookEvent[],
  options: { includeCommentText?: boolean; webhooksAllowed?: boolean } = {}
) {
  const { database } = runtime
  const workspaceId = crypto.randomUUID()
  await database
    .insertInto('user')
    .values({ id: alice.id, name: alice.name, email: 'alice@example.com', emailVerified: true })
    .execute()
  await database
    .insertInto('workspace')
    .values({
      id: workspaceId,
      name: 'Studio',
      slug: 'studio',
      createdBy: alice.id,
      ownerId: alice.id
    })
    .execute()
  await database
    .insertInto('workspaceMember')
    .values({ workspaceId, userId: alice.id, role: 'admin' })
    .execute()
  const endpoints = createWebhookEndpointService(database, {
    encryptionSecret: SECRET,
    allowPrivateAddresses: false
  })
  const { endpoint, secret } = await endpoints.create(alice.id, workspaceId, {
    url: 'https://hooks.example.com/openpencil',
    description: '',
    events,
    includeCommentText: options.includeCommentText ?? false
  })
  const recorder = createWebhookRecorder({
    encryptionSecret: SECRET,
    publicURL: 'https://cloud.example.com'
  })
  const sent: WebhookRequest[] = []
  const answers: Answer[] = []
  /** Runs as a request reaches the receiver, before it answers. */
  const onSend: (() => Promise<void>)[] = []
  const paused: WebhookPause[] = []
  /** Whether telling the admins about a pause fails, which fails the pause with it. */
  const hook = { failPause: false }
  const deliveries = createWebhookDeliveryService(database, {
    encryptionSecret: SECRET,
    transport: {
      async send(request) {
        sent.push(request)
        await onSend.shift()?.()
        const answer = answers.shift() ?? 200
        if (answer instanceof WebhookTransportError) throw answer
        return { status: answer }
      }
    },
    onPaused: async (pause) => {
      if (hook.failPause) throw new Error('No email today')
      paused.push(pause)
    },
    webhooksAllowed: async () => options.webhooksAllowed ?? true
  })
  const document = recorder.document({ id: crypto.randomUUID(), name: 'Checkout', kind: 'design' })
  const created = () =>
    recorder.record(database, {
      workspaceId,
      type: 'document.created',
      actor: { userId: alice.id },
      data: { document }
    })
  const row = () =>
    database
      .selectFrom('webhookDelivery')
      .selectAll()
      .where('endpointId', '=', endpoint.id)
      .orderBy('createdAt')
      .execute()
  const state = () =>
    database
      .selectFrom('webhookEndpoint')
      .select(['paused', 'failingSince'])
      .where('id', '=', endpoint.id)
      .executeTakeFirstOrThrow()
  return Object.assign(hook, {
    workspaceId,
    endpoints,
    endpoint,
    secret,
    recorder,
    deliveries,
    sent,
    answers,
    onSend,
    paused,
    document,
    created,
    rows: row,
    state
  })
}

function body(request: WebhookRequest | undefined): WebhookEvent {
  if (!request) throw new Error('Nothing was sent')
  return v.parse(v.pipe(v.string(), v.parseJson(), webhookEventSchema), request.body)
}

describe('webhook delivery', () => {
  test('sends each event signed as Standard Webhooks verify it, and records the delivery', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      expect(await hook.deliveries.deliverPending({ ...DELIVERY, now })).toMatchObject({
        claimed: 1,
        delivered: 1
      })
      const [request] = hook.sent
      if (!request) throw new Error('Nothing was sent')
      const event = body(request)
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
      const hook = await setUp(runtime, ['document.created'])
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

  test('a success clears the failing state', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      hook.answers.push(500)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      await hook.deliveries.deliverPending({
        ...DELIVERY,
        now: new Date(now.getTime() + MINUTE_MS)
      })
      expect(await hook.state()).toEqual({ paused: null, failingSince: null })
    } finally {
      await runtime.close()
    }
  })

  test('410 Gone pauses the endpoint, fails what waits for it, and tells its admins', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      hook.answers.push(410)
      const result = await hook.deliveries.deliverPending({ ...DELIVERY, batchSize: 1 })
      expect(result).toMatchObject({ claimed: 1, failed: 1 })
      expect((await hook.state()).paused).toBe('gone')
      // Recorded in the same instant, the two may sort either way.
      expect((await hook.rows()).map((row) => `${row.status} ${row.lastError}`).toSorted()).toEqual(
        ['failed endpoint_paused', 'failed gone']
      )
      expect(hook.paused).toEqual([
        {
          endpointId: hook.endpoint.id,
          workspaceId: hook.workspaceId,
          url: hook.endpoint.url,
          reason: 'gone'
        }
      ])
      // Nothing more is recorded for it while it is paused.
      await hook.created()
      expect(await hook.rows()).toHaveLength(2)
    } finally {
      await runtime.close()
    }
  })

  test('an endpoint failing for three days is paused', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      await runtime.database
        .updateTable('webhookEndpoint')
        .set({ failingSince: new Date(now.getTime() - WEBHOOK_FAILING_PAUSE_MS) })
        .execute()
      hook.answers.push(502)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      expect((await hook.state()).paused).toBe('failing')
      expect(hook.paused.map((pause) => pause.reason)).toEqual(['failing'])
    } finally {
      await runtime.close()
    }
  })

  test('a comment event carries the whole comment only where the endpoint asked for it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['comment.created'])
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
      const [short, whole] = hook.sent.map(body)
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
      const hook = await setUp(runtime, ['document.changed'])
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
      expect(hook.sent.map((request) => body(request).data)).toEqual([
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
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      await hook.deliveries.deliverPending({ ...DELIVERY, batchSize: 1 })
      expect(await pruneWebhookDeliveries(runtime.database, new Date(Date.now() + DAY_MS))).toBe(1)
      expect((await hook.rows()).map((row) => row.status)).toEqual(['pending'])
    } finally {
      await runtime.close()
    }
  })

  test('a delivery claimed before its endpoint was turned off is not sent', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      // The first send turns the endpoint off while the batch still holds the second row.
      hook.onSend.push(async () => {
        await runtime.database.updateTable('webhookEndpoint').set({ paused: 'disabled' }).execute()
      })
      const result = await hook.deliveries.deliverPending(DELIVERY)
      expect(result).toMatchObject({ claimed: 2, delivered: 1, failed: 1 })
      expect(hook.sent).toHaveLength(1)
      expect((await hook.rows()).map((row) => row.lastError).toSorted()).toEqual([
        'endpoint_paused',
        null
      ])
    } finally {
      await runtime.close()
    }
  })

  test('a workspace whose plan dropped webhooks sends nothing more', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'], { webhooksAllowed: false })
      await hook.created()
      expect(await hook.deliveries.deliverPending(DELIVERY)).toMatchObject({ failed: 1 })
      expect(hook.sent).toEqual([])
      expect((await hook.rows())[0]?.lastError).toBe('feature_unavailable')
    } finally {
      await runtime.close()
    }
  })

  test('a success between failures starts the failing run over', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      const now = new Date()
      // Claimed together, failing long enough to pause; the first one succeeds.
      await runtime.database
        .updateTable('webhookEndpoint')
        .set({ failingSince: new Date(now.getTime() - WEBHOOK_FAILING_PAUSE_MS) })
        .execute()
      hook.answers.push(200, 500)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      expect(await hook.state()).toEqual({ paused: null, failingSince: now })
    } finally {
      await runtime.close()
    }
  })

  test('a change after its window ran out opens a new window instead of replacing what is due', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.changed'])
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
      expect(hook.sent.map((request) => body(request).data)).toEqual([
        { document: hook.document, revision: expect.objectContaining({ id: 'first' }) }
      ])
      expect((await hook.rows()).filter((row) => row.status === 'pending')).toHaveLength(1)
    } finally {
      await runtime.close()
    }
  })

  test('an address changed mid-batch takes the rest, and the old one cannot pause it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      const moved = 'https://new.example.com/hook'
      hook.onSend.push(async () => {
        await runtime.database.updateTable('webhookEndpoint').set({ url: moved }).execute()
      })
      hook.answers.push(410, 200)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(hook.sent.map((request) => request.url)).toEqual([hook.endpoint.url, moved])
      expect(hook.paused).toEqual([])
      expect((await hook.state()).paused).toBeNull()
    } finally {
      await runtime.close()
    }
  })

  test('a pause that fails to commit leaves the 410 delivery to send again', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      hook.failPause = true
      hook.answers.push(410, 410)
      await expect(hook.deliveries.deliverPending(DELIVERY)).rejects.toThrow('No email today')
      expect((await hook.rows())[0]?.status).toBe('sending')
      expect((await hook.state()).paused).toBeNull()

      hook.failPause = false
      const later = new Date(Date.now() + 2 * DELIVERY.leaseDurationMs)
      await hook.deliveries.deliverPending({ ...DELIVERY, now: later })
      expect((await hook.state()).paused).toBe('gone')
    } finally {
      await runtime.close()
    }
  })

  test('an address changed mid-send leaves the old one’s failure behind', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      const started = new Date(Date.now() - WEBHOOK_FAILING_PAUSE_MS)
      await runtime.database.updateTable('webhookEndpoint').set({ failingSince: started }).execute()
      hook.onSend.push(async () => {
        await hook.endpoints.update(alice.id, hook.workspaceId, hook.endpoint.id, {
          url: 'https://new.example.com/hook'
        })
      })
      hook.answers.push(500)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(await hook.state()).toEqual({ paused: null, failingSince: null })
    } finally {
      await runtime.close()
    }
  })

  test('turning an endpoint off fails what waits for it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      const turn = (enabled: boolean) =>
        hook.endpoints.update(alice.id, hook.workspaceId, hook.endpoint.id, { enabled })
      await turn(false)
      await turn(true)
      expect(await hook.deliveries.deliverPending(DELIVERY)).toMatchObject({ claimed: 0 })
      expect((await hook.rows())[0]).toMatchObject({
        status: 'failed',
        lastError: 'endpoint_paused'
      })
    } finally {
      await runtime.close()
    }
  })

  test('turning an endpoint off takes back what a worker holds', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      const turn = (enabled: boolean) =>
        hook.endpoints.update(alice.id, hook.workspaceId, hook.endpoint.id, { enabled })
      // While the first request is out, the endpoint goes off and on again; its failure comes
      // after, and the second delivery has not been sent yet.
      hook.onSend.push(async () => {
        await turn(false)
        await turn(true)
      })
      hook.answers.push(500)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(hook.sent).toHaveLength(1)
      expect((await hook.rows()).map((row) => [row.status, row.lastError, row.claimId])).toEqual([
        ['failed', 'endpoint_paused', null],
        ['failed', 'endpoint_paused', null]
      ])
      expect(await hook.state()).toEqual({ paused: null, failingSince: null })
    } finally {
      await runtime.close()
    }
  })

  test('a 410 whose delivery another worker took over pauses nothing', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUp(runtime, ['document.created'])
      await hook.created()
      hook.onSend.push(async () => {
        await runtime.database
          .updateTable('webhookDelivery')
          .set({ claimId: crypto.randomUUID() })
          .execute()
      })
      hook.answers.push(410)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(hook.paused).toEqual([])
      expect((await hook.state()).paused).toBeNull()
      expect((await hook.rows())[0]?.status).toBe('sending')
    } finally {
      await runtime.close()
    }
  })
})
