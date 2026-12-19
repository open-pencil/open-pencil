import type { CloudTestDatabase } from '#cloud-tests/helpers/database'
import {
  webhookEventSchema,
  type SubscribableWebhookEvent,
  type WebhookEvent
} from '#cloud/contract'
import {
  createWebhookDeliveryService,
  createWebhookEndpointService,
  createWebhookRecorder,
  WebhookTransportError,
  type WebhookPause,
  type WebhookRequest
} from '#cloud/server/webhooks'
import * as v from 'valibot'

import { MINUTE_MS } from '@open-pencil/std/timing'

export const SECRET = 'webhook-delivery-test-secret-at-least-32-characters'
export const alice = { id: crypto.randomUUID(), name: 'Alice' }
export const DELIVERY = { batchSize: 50, leaseDurationMs: MINUTE_MS }

type Answer = number | WebhookTransportError

/** A workspace with Alice as its admin, and one endpoint subscribed to `events`. */
export async function setUpWebhook(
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

export function sentEvent(request: WebhookRequest | undefined): WebhookEvent {
  if (!request) throw new Error('Nothing was sent')
  return v.parse(v.pipe(v.string(), v.parseJson(), webhookEventSchema), request.body)
}
