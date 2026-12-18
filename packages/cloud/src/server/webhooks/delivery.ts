import type { CloudDatabase, WebhookPauseReason } from '#cloud/server/db'
import type { Kysely } from 'kysely'

import { backoffDelay, DAY_MS, HOUR_MS, MINUTE_MS, type Backoff } from '@open-pencil/std/timing'

import { decryptWebhookValue } from './crypto'
import { webhookHeaders } from './signing'
import { WebhookTransportError, type WebhookTransport } from './transport'

/** Attempts before a delivery counts as failed: twelve, over about sixteen hours. */
export const WEBHOOK_MAXIMUM_ATTEMPTS = 12
/** Receivers that failed are rarely back at once; waits double from a minute to four hours. */
const WEBHOOK_RETRY: Backoff = { baseMs: MINUTE_MS, capMs: 4 * HOUR_MS, jitter: false }
/** How long an endpoint may fail without a success before it is paused. */
export const WEBHOOK_FAILING_PAUSE_MS = 3 * DAY_MS
/** How long a rotated-out secret keeps signing beside the new one. */
export const WEBHOOK_PREVIOUS_SECRET_MS = DAY_MS

export type WebhookPause = {
  endpointId: string
  workspaceId: string
  url: string
  reason: Exclude<WebhookPauseReason, 'disabled'>
}

export interface WebhookDeliveryOptions {
  batchSize: number
  leaseDurationMs: number
  now?: Date
}

export interface WebhookDeliveryResult {
  claimed: number
  delivered: number
  retrying: number
  failed: number
}

export interface WebhookDeliveryServiceOptions {
  encryptionSecret: string
  transport: WebhookTransport
  /** Told when the server pauses an endpoint, so its workspace's admins hear about it. */
  onPaused?: (pause: WebhookPause) => Promise<void>
}

/** Pauses `endpointId` and fails what still waits for it, since nothing will send it. */
async function pauseEndpoint(
  database: Kysely<CloudDatabase>,
  endpointId: string,
  reason: WebhookPause['reason'],
  now: Date
): Promise<boolean> {
  return database.transaction().execute(async (transaction) => {
    const paused = await transaction
      .updateTable('webhookEndpoint')
      .set({ paused: reason, updatedAt: now })
      .where('id', '=', endpointId)
      .where('paused', 'is', null)
      .executeTakeFirst()
    if (paused.numUpdatedRows === 0n) return false
    await transaction
      .updateTable('webhookDelivery')
      .set({ status: 'failed', lastError: 'endpoint_paused', nextAttemptAt: now, updatedAt: now })
      .where('endpointId', '=', endpointId)
      .where('status', '=', 'pending')
      .execute()
    return true
  })
}

export function createWebhookDeliveryService(
  database: Kysely<CloudDatabase>,
  options: WebhookDeliveryServiceOptions
) {
  async function claim(deliveryOptions: WebhookDeliveryOptions, now: Date, claimId: string) {
    const staleBefore = new Date(now.getTime() - deliveryOptions.leaseDurationMs)
    return database.transaction().execute(async (transaction) => {
      const candidates = await transaction
        .selectFrom('webhookDelivery')
        .innerJoin('webhookEndpoint', 'webhookEndpoint.id', 'webhookDelivery.endpointId')
        .select([
          'webhookDelivery.id',
          'webhookDelivery.eventId',
          'webhookDelivery.payloadEncrypted',
          'webhookDelivery.attemptCount',
          'webhookEndpoint.id as endpointId',
          'webhookEndpoint.workspaceId',
          'webhookEndpoint.url',
          'webhookEndpoint.secretEncrypted',
          'webhookEndpoint.previousSecretEncrypted',
          'webhookEndpoint.previousSecretExpiresAt',
          'webhookEndpoint.failingSince'
        ])
        .where('webhookEndpoint.paused', 'is', null)
        .where((expression) =>
          expression.or([
            expression.and([
              expression('webhookDelivery.status', '=', 'pending'),
              expression('webhookDelivery.nextAttemptAt', '<=', now)
            ]),
            expression.and([
              expression('webhookDelivery.status', '=', 'sending'),
              expression('webhookDelivery.claimedAt', '<=', staleBefore)
            ])
          ])
        )
        .orderBy('webhookDelivery.nextAttemptAt')
        .limit(deliveryOptions.batchSize)
        .forUpdate('webhookDelivery')
        .skipLocked()
        .execute()
      if (candidates.length === 0) return []
      await transaction
        .updateTable('webhookDelivery')
        .set({ status: 'sending', claimId, claimedAt: now, updatedAt: now })
        .where(
          'id',
          'in',
          candidates.map((candidate) => candidate.id)
        )
        .execute()
      return candidates
    })
  }

  async function secrets(
    candidate: Awaited<ReturnType<typeof claim>>[number],
    now: Date
  ): Promise<string[]> {
    const current = await decryptWebhookValue(
      options.encryptionSecret,
      candidate.endpointId,
      'secret',
      candidate.secretEncrypted
    )
    const previousExpires = candidate.previousSecretExpiresAt
    if (!candidate.previousSecretEncrypted || !previousExpires || previousExpires <= now) {
      return [current]
    }
    const previous = await decryptWebhookValue(
      options.encryptionSecret,
      candidate.endpointId,
      'secret',
      candidate.previousSecretEncrypted
    )
    return [current, previous]
  }

  async function pause(
    candidate: { endpointId: string; workspaceId: string; url: string },
    reason: WebhookPause['reason'],
    now: Date
  ): Promise<void> {
    if (await pauseEndpoint(database, candidate.endpointId, reason, now)) {
      const { endpointId, workspaceId, url } = candidate
      await options.onPaused?.({ endpointId, workspaceId, url, reason })
    }
  }

  return {
    /**
     * Sends a batch of what is due, each signed with its endpoint's secrets: claimed in one
     * transaction, as email is, so several workers never send the same delivery at once.
     */
    async deliverPending(deliveryOptions: WebhookDeliveryOptions): Promise<WebhookDeliveryResult> {
      const now = deliveryOptions.now ?? new Date()
      const claimId = crypto.randomUUID()
      const claimed = await claim(deliveryOptions, now, claimId)
      const result: WebhookDeliveryResult = {
        claimed: claimed.length,
        delivered: 0,
        retrying: 0,
        failed: 0
      }
      const paused = new Set<string>()

      for (const candidate of claimed) {
        const attemptCount = candidate.attemptCount + 1
        const settle = (values: {
          status: 'pending' | 'delivered' | 'failed'
          responseStatus: number | null
          lastError: string | null
        }) =>
          database
            .updateTable('webhookDelivery')
            .set({
              ...values,
              attemptCount,
              nextAttemptAt:
                values.status === 'pending'
                  ? new Date(now.getTime() + backoffDelay(attemptCount - 1, WEBHOOK_RETRY))
                  : now,
              deliveredAt: values.status === 'delivered' ? now : null,
              claimId: null,
              claimedAt: null,
              updatedAt: now
            })
            .where('id', '=', candidate.id)
            .where('claimId', '=', claimId)
            .execute()

        // An endpoint this batch paused takes nothing more from it.
        if (paused.has(candidate.endpointId)) {
          await settle({ status: 'failed', responseStatus: null, lastError: 'endpoint_paused' })
          result.failed++
          continue
        }

        let responseStatus: number | null = null
        let error: string | null = null
        try {
          const body = await decryptWebhookValue(
            options.encryptionSecret,
            candidate.endpointId,
            'payload',
            candidate.payloadEncrypted
          )
          const headers = webhookHeaders(
            { id: candidate.eventId, timestamp: Math.floor(now.getTime() / 1000), body },
            await secrets(candidate, now)
          )
          responseStatus = (await options.transport.send({ url: candidate.url, headers, body }))
            .status
        } catch (cause) {
          error = cause instanceof WebhookTransportError ? cause.code : 'send_failed'
        }

        if (responseStatus !== null && responseStatus >= 200 && responseStatus < 300) {
          await settle({ status: 'delivered', responseStatus, lastError: null })
          if (candidate.failingSince) {
            await database
              .updateTable('webhookEndpoint')
              .set({ failingSince: null })
              .where('id', '=', candidate.endpointId)
              .execute()
          }
          result.delivered++
          continue
        }

        // 410 Gone asks for no more deliveries.
        if (responseStatus === 410) {
          await settle({ status: 'failed', responseStatus, lastError: 'gone' })
          await pause(candidate, 'gone', now)
          paused.add(candidate.endpointId)
          result.failed++
          continue
        }

        const terminal = attemptCount >= WEBHOOK_MAXIMUM_ATTEMPTS
        await settle({
          status: terminal ? 'failed' : 'pending',
          responseStatus,
          lastError: error ?? `http_${responseStatus}`
        })
        if (terminal) result.failed++
        else result.retrying++

        const failingSince = candidate.failingSince ?? now
        if (!candidate.failingSince) {
          await database
            .updateTable('webhookEndpoint')
            .set({ failingSince: now })
            .where('id', '=', candidate.endpointId)
            .where('failingSince', 'is', null)
            .execute()
        }
        if (now.getTime() - failingSince.getTime() >= WEBHOOK_FAILING_PAUSE_MS) {
          await pause(candidate, 'failing', now)
          paused.add(candidate.endpointId)
        }
      }
      return result
    }
  }
}

export type WebhookDeliveryService = ReturnType<typeof createWebhookDeliveryService>

/** How long an endpoint's deliveries stay listed, and resendable, after they settle. */
export const WEBHOOK_DELIVERY_RETENTION_MS = 30 * DAY_MS

/** Deletes deliveries that settled before `before`, which nothing lists or sends any more. */
export async function pruneWebhookDeliveries(
  database: Kysely<CloudDatabase>,
  before: Date
): Promise<number> {
  const deleted = await database
    .deleteFrom('webhookDelivery')
    .where('status', 'in', ['delivered', 'failed'])
    .where('updatedAt', '<', before)
    .executeTakeFirst()
  return Number(deleted.numDeletedRows)
}
