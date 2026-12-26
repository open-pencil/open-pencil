import {
  MAX_WEBHOOK_ENDPOINTS,
  webhookEventSchema,
  type CreateWebhookEndpointInput,
  type UpdateWebhookEndpointInput,
  type WebhookDelivery,
  type WebhookEndpoint,
  type WebhookEndpointSecret
} from '#cloud/contract'
import { workspaceRoleCan } from '#cloud/server/auth/access-control'
import {
  userIdText,
  type CloudDatabase,
  type WebhookDeliveryTable,
  type WebhookEndpointTable
} from '#cloud/server/db'
import { WorkspaceForbiddenError, WorkspaceNotFoundError } from '#cloud/server/workspaces'
import { findWorkspace } from '#cloud/server/workspaces/repository'
import type { Kysely, Selectable, Updateable } from 'kysely'
import * as v from 'valibot'

import { decryptWebhookValue, encryptWebhookValue } from './crypto'
import { failWaiting, WEBHOOK_PREVIOUS_SECRET_MS } from './delivery'
import { rotatedSecrets } from './secrets'
import { createWebhookSecret } from './signing'
import { webhookAddressRefusal } from './transport'

/** How many recent deliveries an endpoint's list shows. */
const RECENT_DELIVERIES = 50

export class WebhookNotFoundError extends Error {
  override readonly name = 'WebhookNotFoundError'
}

export class WebhookLimitError extends Error {
  override readonly name = 'WebhookLimitError'
}

export class WebhookAddressError extends Error {
  override readonly name = 'WebhookAddressError'
  constructor(readonly reason: string) {
    super(`The webhook address was refused: ${reason}`)
  }
}

/** The endpoint is paused, so nothing is sent to it until it is turned on. */
export class WebhookPausedError extends Error {
  override readonly name = 'WebhookPausedError'
}

/** The workspace's plan has no webhooks. */
export class WebhooksUnavailableError extends Error {
  override readonly name = 'WebhooksUnavailableError'
}

export interface WebhookEndpointServiceOptions {
  encryptionSecret: string
  /** Whether endpoints may be on private networks and plain HTTP, as a server's operator allows. */
  allowPrivateAddresses: boolean
  /** Whether the runtime can send to an address written as an IP; a Worker's `fetch` cannot. */
  allowIPAddresses?: boolean
  /** Whether the workspace's plan includes webhooks; every workspace's does without it. */
  webhooksAllowed?: (workspaceId: string) => Promise<boolean>
  /** Told when a delivery is queued, so a runtime may send it once the request finishes. */
  onQueued?: () => void
  now?: () => Date
}

function endpointView(row: Selectable<WebhookEndpointTable>): WebhookEndpoint {
  return {
    id: row.id,
    url: row.url,
    description: row.description,
    events: row.events,
    includeCommentText: row.includeCommentText,
    paused: row.paused,
    failingSince: row.failingSince?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString()
  }
}

/**
 * What an update changes in an endpoint's row. Turning it on resumes it however it was paused,
 * and forgets its failures, so it starts counting them anew.
 */
function endpointChanges(input: UpdateWebhookEndpointInput): Updateable<WebhookEndpointTable> {
  const changes: Updateable<WebhookEndpointTable> = {}
  if (input.url !== undefined) changes.url = input.url
  if (input.description !== undefined) changes.description = input.description
  if (input.events !== undefined) changes.events = JSON.stringify(input.events)
  if (input.includeCommentText !== undefined) changes.includeCommentText = input.includeCommentText
  if (input.enabled === false) changes.paused = 'disabled'
  if (input.enabled === true) {
    changes.paused = null
    changes.failingSince = null
  }
  return changes
}

function deliveryView(row: Selectable<WebhookDeliveryTable>): WebhookDelivery {
  return {
    id: row.id,
    eventId: row.eventId,
    type: row.type,
    status: row.status === 'sending' ? 'pending' : row.status,
    attempts: row.attemptCount,
    responseStatus: row.responseStatus,
    error: row.lastError,
    createdAt: row.createdAt.toISOString(),
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
    nextAttemptAt: row.status === 'pending' ? row.nextAttemptAt.toISOString() : null
  }
}

/** A workspace's webhook endpoints, which only its admins see and change. */
export function createWebhookEndpointService(
  database: Kysely<CloudDatabase>,
  options: WebhookEndpointServiceOptions
) {
  const now = options.now ?? (() => new Date())

  async function requireAdmin(userId: string, workspaceId: string): Promise<void> {
    const workspace = await findWorkspace(database, userId, workspaceId)
    if (!workspace) throw new WorkspaceNotFoundError()
    if (!workspaceRoleCan(workspace.role, { workspace: ['manage-members'] })) {
      throw new WorkspaceForbiddenError()
    }
  }

  /** Admins may always see and remove endpoints; adding, changing, and sending need the plan. */
  async function requirePlan(workspaceId: string): Promise<void> {
    if (options.webhooksAllowed && !(await options.webhooksAllowed(workspaceId))) {
      throw new WebhooksUnavailableError()
    }
  }

  function checkAddress(url: string): void {
    const refusal = webhookAddressRefusal(url, {
      allowPrivate: options.allowPrivateAddresses,
      allowIP: options.allowIPAddresses ?? true
    })
    if (refusal) throw new WebhookAddressError(refusal)
  }

  async function endpointRow(workspaceId: string, endpointId: string) {
    const row = await database
      .selectFrom('webhookEndpoint')
      .selectAll()
      .where('id', '=', endpointId)
      .where('workspaceId', '=', workspaceId)
      .executeTakeFirst()
    if (!row) throw new WebhookNotFoundError()
    return row
  }

  /**
   * Queues `body` for `endpointId` now, as a delivery of `event`, unless the endpoint is paused.
   * It holds the endpoint meanwhile, so one turned off at the same time finds the delivery.
   */
  async function queue(
    endpointId: string,
    event: { id: string; type: WebhookDeliveryTable['type'] },
    body: string
  ): Promise<WebhookDelivery> {
    const at = now()
    const payloadEncrypted = await encryptWebhookValue(
      options.encryptionSecret,
      endpointId,
      'payload',
      body
    )
    const row = await database.transaction().execute(async (transaction) => {
      const endpoint = await transaction
        .selectFrom('webhookEndpoint')
        .select('paused')
        .where('id', '=', endpointId)
        .forShare()
        .executeTakeFirst()
      if (!endpoint) throw new WebhookNotFoundError()
      if (endpoint.paused) throw new WebhookPausedError()
      return transaction
        .insertInto('webhookDelivery')
        .values({
          id: crypto.randomUUID(),
          endpointId,
          eventId: event.id,
          type: event.type,
          payloadEncrypted,
          nextAttemptAt: at,
          createdAt: at,
          updatedAt: at
        })
        .returningAll()
        .executeTakeFirstOrThrow()
    })
    options.onQueued?.()
    return deliveryView(row)
  }

  return {
    async list(userId: string, workspaceId: string): Promise<WebhookEndpoint[]> {
      await requireAdmin(userId, workspaceId)
      const rows = await database
        .selectFrom('webhookEndpoint')
        .selectAll()
        .where('workspaceId', '=', workspaceId)
        .orderBy('createdAt')
        .execute()
      return rows.map(endpointView)
    },

    async create(
      userId: string,
      workspaceId: string,
      input: CreateWebhookEndpointInput
    ): Promise<WebhookEndpointSecret> {
      await requireAdmin(userId, workspaceId)
      await requirePlan(workspaceId)
      checkAddress(input.url)
      const id = crypto.randomUUID()
      const secret = createWebhookSecret()
      const secretEncrypted = await encryptWebhookValue(
        options.encryptionSecret,
        id,
        'secret',
        secret
      )
      const at = now()
      const row = await database.transaction().execute(async (transaction) => {
        // Counted under the workspace's lock, so two admins adding at once stay within the limit.
        await transaction
          .selectFrom('workspace')
          .select('id')
          .where('id', '=', workspaceId)
          .forUpdate()
          .executeTakeFirst()
        const { count } = await transaction
          .selectFrom('webhookEndpoint')
          .select((expression) => expression.fn.countAll<number>().as('count'))
          .where('workspaceId', '=', workspaceId)
          .executeTakeFirstOrThrow()
        if (Number(count) >= MAX_WEBHOOK_ENDPOINTS) throw new WebhookLimitError()
        return transaction
          .insertInto('webhookEndpoint')
          .values({
            id,
            workspaceId,
            url: input.url,
            description: input.description,
            events: JSON.stringify(input.events),
            includeCommentText: input.includeCommentText,
            secretEncrypted,
            createdBy: userId,
            createdAt: at,
            updatedAt: at
          })
          .returningAll()
          .executeTakeFirstOrThrow()
      })
      return { endpoint: endpointView(row), secret }
    },

    async update(
      userId: string,
      workspaceId: string,
      endpointId: string,
      input: UpdateWebhookEndpointInput
    ): Promise<WebhookEndpoint> {
      await requireAdmin(userId, workspaceId)
      await endpointRow(workspaceId, endpointId)
      // Turning one off needs no plan, so a workspace that lost webhooks can still quiet them;
      // anything else in the same request does.
      const onlyTurningOff =
        input.enabled === false && Object.keys(endpointChanges(input)).length === 1
      if (!onlyTurningOff) await requirePlan(workspaceId)
      if (input.url !== undefined) checkAddress(input.url)
      const at = now()
      const changes = endpointChanges(input)
      const row = await database.transaction().execute(async (transaction) => {
        const current = await transaction
          .selectFrom('webhookEndpoint')
          .select(['id', 'url'])
          .where('id', '=', endpointId)
          .where('workspaceId', '=', workspaceId)
          .forUpdate()
          .executeTakeFirst()
        if (!current) throw new WebhookNotFoundError()
        // A new address starts with none of the old one's failures.
        if (input.url !== undefined && input.url !== current.url) changes.failingSince = null
        const updated = await transaction
          .updateTable('webhookEndpoint')
          .set({ ...changes, updatedAt: at })
          .where('id', '=', current.id)
          .returningAll()
          .executeTakeFirstOrThrow()
        if (input.enabled === false) await failWaiting(transaction, current.id, at)
        return updated
      })
      return endpointView(row)
    },

    async remove(userId: string, workspaceId: string, endpointId: string): Promise<void> {
      await requireAdmin(userId, workspaceId)
      const removed = await database
        .deleteFrom('webhookEndpoint')
        .where('id', '=', endpointId)
        .where('workspaceId', '=', workspaceId)
        .executeTakeFirst()
      if (removed.numDeletedRows === 0n) throw new WebhookNotFoundError()
    },

    /** A new secret; the one it replaces keeps signing beside it for a day. */
    async rotateSecret(
      userId: string,
      workspaceId: string,
      endpointId: string
    ): Promise<WebhookEndpointSecret> {
      await requireAdmin(userId, workspaceId)
      const secret = createWebhookSecret()
      // Read and replaced under the row's lock, so two rotations at once each keep the secrets
      // they replaced signing for a day.
      const row = await database.transaction().execute(async (transaction) => {
        const current = await transaction
          .selectFrom('webhookEndpoint')
          .select(['id', 'secretEncrypted', 'previousSecretsEncrypted'])
          .where('id', '=', endpointId)
          .where('workspaceId', '=', workspaceId)
          .forUpdate()
          .executeTakeFirst()
        if (!current) throw new WebhookNotFoundError()
        const at = now()
        const expiresAt = new Date(at.getTime() + WEBHOOK_PREVIOUS_SECRET_MS)
        return transaction
          .updateTable('webhookEndpoint')
          .set({
            ...(await rotatedSecrets(options.encryptionSecret, current, secret, at, expiresAt)),
            updatedAt: at
          })
          .where('id', '=', current.id)
          .returningAll()
          .executeTakeFirstOrThrow()
      })
      return { endpoint: endpointView(row), secret }
    },

    /** Sends `webhook.ping` now, whatever the endpoint subscribes to. */
    async test(userId: string, workspaceId: string, endpointId: string): Promise<WebhookDelivery> {
      await requireAdmin(userId, workspaceId)
      await requirePlan(workspaceId)
      const endpoint = await endpointRow(workspaceId, endpointId)
      const workspace = await database
        .selectFrom('workspace')
        .select(['id', 'name'])
        .where('id', '=', workspaceId)
        .executeTakeFirstOrThrow()
      const person = await database
        .selectFrom('user')
        .select('user.name')
        .where(userIdText, '=', userId)
        .executeTakeFirst()
      const event = v.parse(webhookEventSchema, {
        id: crypto.randomUUID(),
        type: 'webhook.ping',
        timestamp: now().toISOString(),
        workspace,
        actor: { kind: 'person', id: userId, name: person?.name ?? '' },
        data: { endpoint: { id: endpoint.id } }
      })
      return queue(endpoint.id, event, JSON.stringify(event))
    },

    async deliveries(
      userId: string,
      workspaceId: string,
      endpointId: string
    ): Promise<WebhookDelivery[]> {
      await requireAdmin(userId, workspaceId)
      const endpoint = await endpointRow(workspaceId, endpointId)
      const rows = await database
        .selectFrom('webhookDelivery')
        .selectAll()
        .where('endpointId', '=', endpoint.id)
        .orderBy('createdAt', 'desc')
        .limit(RECENT_DELIVERIES)
        .execute()
      return rows.map(deliveryView)
    },

    /** Sends a delivery's event again, as a new delivery with the same event ID. */
    async redeliver(
      userId: string,
      workspaceId: string,
      endpointId: string,
      deliveryId: string
    ): Promise<WebhookDelivery> {
      await requireAdmin(userId, workspaceId)
      await requirePlan(workspaceId)
      const endpoint = await endpointRow(workspaceId, endpointId)
      const delivery = await database
        .selectFrom('webhookDelivery')
        .select(['eventId', 'type', 'payloadEncrypted'])
        .where('id', '=', deliveryId)
        .where('endpointId', '=', endpoint.id)
        .executeTakeFirst()
      if (!delivery) throw new WebhookNotFoundError()
      const body = await decryptWebhookValue(
        options.encryptionSecret,
        endpoint.id,
        'payload',
        delivery.payloadEncrypted
      )
      return queue(endpoint.id, { id: delivery.eventId, type: delivery.type }, body)
    }
  }
}

export type WebhookEndpointService = ReturnType<typeof createWebhookEndpointService>
