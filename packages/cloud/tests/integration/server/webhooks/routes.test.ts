import { describe, expect, test } from 'bun:test'

import { contractClient, outcome } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import { MAX_WEBHOOK_ENDPOINTS, webhookEventSchema, type WebhookEvent } from '#cloud/contract'
import {
  createBetterAuthAdapter,
  createCloudApp,
  parseCloudServerConfig,
  type CloudActor
} from '#cloud/server'
import { decryptWebhookValue } from '#cloud/server/webhooks/crypto'
import { signingSecrets } from '#cloud/server/webhooks/secrets'
import * as v from 'valibot'

import { DAY_MS } from '@open-pencil/std/timing'

const config = parseCloudServerConfig({
  deployment: 'self-hosted',
  publicURL: 'https://cloud.example.com',
  trustedOrigins: ['https://app.example.com'],
  databaseURL: 'postgresql://test:test@localhost/test',
  authSecret: 'integration-test-secret-at-least-32-characters',
  s3Endpoint: 'http://localhost:9000',
  s3Region: 'us-east-1',
  s3Bucket: 'openpencil',
  s3AccessKeyId: 'openpencil',
  s3SecretAccessKey: 'openpencil-secret'
})

const people = {
  alice: { userId: crypto.randomUUID(), email: 'alice@example.com', name: 'Alice' },
  bob: { userId: crypto.randomUUID(), email: 'bob@example.com', name: 'Bob' }
} satisfies Record<string, CloudActor>

const HOOK = 'https://hooks.example.com/openpencil'

async function testApp({ webhookIPAddresses }: { webhookIPAddresses?: boolean } = {}) {
  const runtime = await createCloudTestDatabase()
  await runtime.database
    .insertInto('user')
    .values(
      Object.values(people).map((person) => ({
        id: person.userId,
        name: person.name,
        email: person.email,
        emailVerified: true,
        image: null
      }))
    )
    .execute()
  let actor: CloudActor = people.alice
  let queued = 0
  const app = createCloudApp({
    config,
    database: runtime.database,
    auth: createBetterAuthAdapter(config, runtime.database),
    objects: createMemoryObjectStore().store,
    resolveSession: async () => actor,
    webhookIPAddresses,
    onWebhookQueued: () => {
      queued++
    }
  })
  const as = (person: CloudActor) => {
    actor = person
    return contractClient(app, { Origin: config.publicURL })
  }
  /** The events queued for `endpointId`, oldest first, as their receiver would read them. */
  async function events(endpointId: string): Promise<WebhookEvent[]> {
    const rows = await runtime.database
      .selectFrom('webhookDelivery')
      .select('payloadEncrypted')
      .where('endpointId', '=', endpointId)
      .orderBy('createdAt')
      .execute()
    return Promise.all(
      rows.map(async (row) =>
        v.parse(
          v.pipe(v.string(), v.parseJson(), webhookEventSchema),
          await decryptWebhookValue(config.authSecret, endpointId, 'payload', row.payloadEncrypted)
        )
      )
    )
  }
  return { runtime, as, events, queued: () => queued }
}

async function workspaceWithBob(as: Awaited<ReturnType<typeof testApp>>['as']) {
  const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
  await as(people.alice).workspaces.invite({
    params: { workspaceId: workspace.id },
    body: { email: people.bob.email, role: 'editor' }
  })
  return workspace.id
}

describe('webhook endpoints', () => {
  test('an admin adds one and sees its secret once; editors reach none of them', async () => {
    const { runtime, as } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const params = { workspaceId: workspace.id }
      const created = await as(people.alice).webhooks.create({
        params,
        body: { url: HOOK, events: ['document.created', 'document.created'] }
      })
      expect(created.secret).toStartWith('whsec_')
      expect(created.endpoint).toMatchObject({
        url: HOOK,
        events: ['document.created'],
        includeCommentText: false,
        paused: null
      })
      const listed = await as(people.alice).webhooks.list({ params })
      expect(listed.endpoints).toHaveLength(1)
      expect(JSON.stringify(listed)).not.toContain(created.secret)
      const stored = await runtime.database
        .selectFrom('webhookEndpoint')
        .select('secretEncrypted')
        .executeTakeFirstOrThrow()
      expect(stored.secretEncrypted).not.toContain(created.secret.slice(6))

      await runtime.database
        .insertInto('workspaceMember')
        .values({ workspaceId: workspace.id, userId: people.bob.userId, role: 'editor' })
        .execute()
      expect(await outcome(as(people.bob).webhooks.list({ params }))).toEqual({
        status: 403,
        code: 'forbidden'
      })
    } finally {
      await runtime.close()
    }
  })

  test('refuses addresses that are not public HTTPS, and more than the limit', async () => {
    const { runtime, as } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const params = { workspaceId: workspace.id }
      const add = (url: string) =>
        as(people.alice).webhooks.create({ params, body: { url, events: ['comment.created'] } })
      for (const url of [
        'http://hooks.example.com/',
        'https://127.0.0.1/',
        'https://10.0.0.5/',
        'https://169.254.169.254/latest',
        'https://localhost/',
        'https://user:secret@hooks.example.com/'
      ]) {
        expect(await outcome(add(url))).toEqual({ status: 422, code: 'webhook_address_refused' })
      }
      for (let index = 0; index < MAX_WEBHOOK_ENDPOINTS; index++) await add(`${HOOK}/${index}`)
      expect(await outcome(add(HOOK))).toEqual({ status: 409, code: 'webhook_limit_reached' })
    } finally {
      await runtime.close()
    }
  })

  test('takes a public IP address only where the runtime can send to one', async () => {
    for (const webhookIPAddresses of [true, false]) {
      const { runtime, as } = await testApp({ webhookIPAddresses })
      try {
        const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
        const added = as(people.alice).webhooks.create({
          params: { workspaceId: workspace.id },
          body: { url: 'https://1.1.1.1/hook', events: ['comment.created'] }
        })
        if (webhookIPAddresses) expect((await added).endpoint.url).toBe('https://1.1.1.1/hook')
        else {
          expect(await outcome(added)).toEqual({ status: 422, code: 'webhook_address_refused' })
        }
      } finally {
        await runtime.close()
      }
    }
  })

  test('turning one off pauses it, turning it on resumes it, and rotating keeps both secrets', async () => {
    const { runtime, as } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const { endpoint, secret } = await as(people.alice).webhooks.create({
        params: { workspaceId: workspace.id },
        body: { url: HOOK, events: ['comment.created'] }
      })
      const params = { workspaceId: workspace.id, endpointId: endpoint.id }
      const off = await as(people.alice).webhooks.update({ params, body: { enabled: false } })
      expect(off.endpoint.paused).toBe('disabled')
      const on = await as(people.alice).webhooks.update({ params, body: { enabled: true } })
      expect(on.endpoint.paused).toBeNull()

      const second = await as(people.alice).webhooks.rotateSecret({ params })
      const third = await as(people.alice).webhooks.rotateSecret({ params })
      const row = await runtime.database
        .selectFrom('webhookEndpoint')
        .select(['id', 'secretEncrypted', 'previousSecretsEncrypted'])
        .executeTakeFirstOrThrow()
      // Both replaced secrets sign for a day, so neither rotation cuts a receiver off.
      expect(await signingSecrets(config.authSecret, row, new Date())).toEqual([
        third.secret,
        second.secret,
        secret
      ])
      const tomorrow = new Date(Date.now() + 2 * DAY_MS)
      expect(await signingSecrets(config.authSecret, row, tomorrow)).toEqual([third.secret])
    } finally {
      await runtime.close()
    }
  })

  test('a test queues a ping, and a resend queues the same event again', async () => {
    const { runtime, as, events, queued } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const { endpoint } = await as(people.alice).webhooks.create({
        params: { workspaceId: workspace.id },
        body: { url: HOOK, events: ['comment.created'] }
      })
      const params = { workspaceId: workspace.id, endpointId: endpoint.id }
      const { delivery } = await as(people.alice).webhooks.test({ params })
      expect(delivery).toMatchObject({ type: 'webhook.ping', status: 'pending', attempts: 0 })
      expect(queued()).toBe(1)
      const again = await as(people.alice).webhooks.redeliver({
        params: { ...params, deliveryId: delivery.id }
      })
      expect(again.delivery.eventId).toBe(delivery.eventId)
      const [ping] = await events(endpoint.id)
      expect(ping).toMatchObject({
        type: 'webhook.ping',
        workspace: { id: workspace.id, name: 'Studio' },
        actor: { kind: 'person', id: people.alice.userId, name: 'Alice' },
        data: { endpoint: { id: endpoint.id } }
      })
      const listed = await as(people.alice).webhooks.deliveries({ params })
      expect(listed.deliveries).toHaveLength(2)
    } finally {
      await runtime.close()
    }
  })
})

describe('webhook events', () => {
  test('endpoints hear the events they subscribe to, from the change itself', async () => {
    const { runtime, as, events } = await testApp()
    try {
      const workspaceId = await workspaceWithBob(as)
      const { endpoint } = await as(people.alice).webhooks.create({
        params: { workspaceId },
        body: { url: HOOK, events: ['document.created', 'document.trashed'] }
      })
      const { endpoint: other } = await as(people.alice).webhooks.create({
        params: { workspaceId },
        body: { url: `${HOOK}/members`, events: ['invitation.created'] }
      })
      const { document } = await as(people.alice).documents.create({
        params: { workspaceId },
        body: { name: 'Checkout' }
      })
      await as(people.alice).documents.remove({ params: { documentId: document.id } })

      const heard = await events(endpoint.id)
      expect(heard.map((event) => event.type)).toEqual(['document.created', 'document.trashed'])
      expect(heard[0]).toMatchObject({
        workspace: { id: workspaceId, name: 'Studio' },
        actor: { kind: 'person', id: people.alice.userId, name: 'Alice' },
        data: {
          document: {
            id: document.id,
            name: 'Checkout',
            kind: 'design',
            url: `https://cloud.example.com/documents/${document.id}`
          }
        }
      })
      // The invitation before the endpoint existed is not told after the fact.
      expect(await events(other.id)).toEqual([])
    } finally {
      await runtime.close()
    }
  })

  test('a paused endpoint is told nothing', async () => {
    const { runtime, as, events } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const { endpoint } = await as(people.alice).webhooks.create({
        params: { workspaceId: workspace.id },
        body: { url: HOOK, events: ['document.created'] }
      })
      await as(people.alice).webhooks.update({
        params: { workspaceId: workspace.id, endpointId: endpoint.id },
        body: { enabled: false }
      })
      await as(people.alice).documents.create({
        params: { workspaceId: workspace.id },
        body: { name: 'Checkout' }
      })
      expect(await events(endpoint.id)).toEqual([])
    } finally {
      await runtime.close()
    }
  })

  test('comments are told when written, resolved, and reopened, and not when edited', async () => {
    const { runtime, as, events } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const { endpoint } = await as(people.alice).webhooks.create({
        params: { workspaceId: workspace.id },
        body: { url: HOOK, events: ['comment.created', 'comment.resolved', 'comment.reopened'] }
      })
      const { document } = await as(people.alice).documents.create({
        params: { workspaceId: workspace.id },
        body: { name: 'Checkout' }
      })
      const pin = {
        pageId: '0:1',
        pageName: 'Page 1',
        nodeId: null,
        nodeName: null,
        offsetX: null,
        offsetY: null,
        x: 10,
        y: 20
      }
      const { thread } = await as(people.alice).comments.createThread({
        params: { documentId: document.id },
        body: { ...pin, body: 'Ship it' }
      })
      const params = { documentId: document.id, threadId: thread.id }
      const commentId = thread.comments[0]?.id ?? ''
      await as(people.alice).comments.updateComment({
        params: { ...params, commentId },
        body: { body: 'Ship it today' }
      })
      await as(people.alice).comments.updateThread({ params, body: { resolved: true } })
      await as(people.alice).comments.updateThread({ params, body: { resolved: false } })
      const heard = await events(endpoint.id)
      expect(heard.map((event) => event.type)).toEqual([
        'comment.created',
        'comment.resolved',
        'comment.reopened'
      ])
      expect(heard[0]?.data).toMatchObject({
        comment: { id: commentId, threadId: thread.id, excerpt: 'Ship it' }
      })
    } finally {
      await runtime.close()
    }
  })

  test('a paused endpoint takes no test or resend until it is turned on', async () => {
    const { runtime, as } = await testApp()
    try {
      const { workspace } = await as(people.alice).workspaces.create({ body: { name: 'Studio' } })
      const { endpoint } = await as(people.alice).webhooks.create({
        params: { workspaceId: workspace.id },
        body: { url: HOOK, events: ['comment.created'] }
      })
      const params = { workspaceId: workspace.id, endpointId: endpoint.id }
      const { delivery } = await as(people.alice).webhooks.test({ params })
      await as(people.alice).webhooks.update({ params, body: { enabled: false } })
      expect(await outcome(as(people.alice).webhooks.test({ params }))).toEqual({
        status: 409,
        code: 'webhook_paused'
      })
      expect(
        await outcome(
          as(people.alice).webhooks.redeliver({ params: { ...params, deliveryId: delivery.id } })
        )
      ).toEqual({ status: 409, code: 'webhook_paused' })
    } finally {
      await runtime.close()
    }
  })
})
