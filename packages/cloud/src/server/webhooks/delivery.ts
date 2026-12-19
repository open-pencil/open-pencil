import type { CloudDatabase, WebhookEndpointTable, WebhookPauseReason } from '#cloud/server/db'
import type { Kysely, Selectable, Transaction } from 'kysely'

import { backoffDelay, DAY_MS, HOUR_MS, MINUTE_MS, type Backoff } from '@open-pencil/std/timing'

import { decryptWebhookValue } from './crypto'
import { signingSecrets } from './secrets'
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
  /**
   * Told in the transaction that pauses an endpoint, so its workspace's admins hear about it
   * exactly when the pause commits: queue the notice there, and send it outside.
   */
  onPaused?: (pause: WebhookPause, transaction: Transaction<CloudDatabase>) => Promise<void>
  /**
   * Whether the workspace's plan includes webhooks, asked once a batch for each workspace it
   * sends to; a workspace whose plan dropped them sends nothing more, whenever it was queued.
   */
  webhooksAllowed?: (workspaceId: string) => Promise<boolean>
}

type Claimed = {
  id: string
  eventId: string
  payloadEncrypted: string
  attemptCount: number
  endpointId: string
  workspaceId: string
}

/** An endpoint as a send is about to reach it. */
type Admitted = Pick<
  Selectable<WebhookEndpointTable>,
  'id' | 'url' | 'secretEncrypted' | 'previousSecretsEncrypted'
>

type Outcome = {
  status: 'pending' | 'delivered' | 'failed'
  responseStatus: number | null
  lastError: string | null
}

/**
 * Fails what still waits for an endpoint that stops taking requests, in the transaction that
 * stops it. It takes claimed deliveries from their workers too, so none is sent or put back to
 * wait afterwards; a request already on its way is not recalled, and its answer goes unrecorded.
 */
export async function failWaiting(
  executor: Kysely<CloudDatabase>,
  endpointId: string,
  at: Date
): Promise<void> {
  await executor
    .updateTable('webhookDelivery')
    .set({
      status: 'failed',
      lastError: 'endpoint_paused',
      claimId: null,
      claimedAt: null,
      nextAttemptAt: at,
      updatedAt: at
    })
    .where('endpointId', '=', endpointId)
    .where('status', 'in', ['pending', 'sending'])
    .execute()
}

export function createWebhookDeliveryService(
  database: Kysely<CloudDatabase>,
  options: WebhookDeliveryServiceOptions
) {
  /** Claims what is due, in one transaction, so several workers never take the same row. */
  async function claim(
    deliveryOptions: WebhookDeliveryOptions,
    now: Date,
    claimId: string
  ): Promise<Claimed[]> {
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
          'webhookEndpoint.workspaceId'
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
        // A delivery being sent takes no more changes: the next save waits as a new delivery.
        .set({ status: 'sending', claimId, claimedAt: now, coalesceKey: null, updatedAt: now })
        .where(
          'id',
          'in',
          candidates.map((candidate) => candidate.id)
        )
        .execute()
      return candidates
    })
  }

  /**
   * Holds the claim again just before sending, which renews its lease for this attempt, unless
   * another worker took the row over after an earlier send ran long. Null when the claim is lost,
   * `paused` when the endpoint was paused or turned off since the batch was claimed, and otherwise
   * the endpoint as it is now, whose address and secrets may have changed since.
   */
  async function admit(
    candidate: Claimed,
    claimId: string,
    at: Date
  ): Promise<Admitted | 'paused' | null> {
    const endpoint = await database
      .selectFrom('webhookEndpoint')
      .select(['id', 'url', 'paused', 'secretEncrypted', 'previousSecretsEncrypted'])
      .where('id', '=', candidate.endpointId)
      .executeTakeFirst()
    if (!endpoint || endpoint.paused) return 'paused'
    const held = await database
      .updateTable('webhookDelivery')
      .set({ claimedAt: at })
      .where('id', '=', candidate.id)
      .where('claimId', '=', claimId)
      .executeTakeFirst()
    if (held.numUpdatedRows === 0n) return null
    return endpoint
  }

  /** Records how an attempt went; whether this worker still held the delivery to record it. */
  async function settle(
    candidate: Claimed,
    claimId: string,
    at: Date,
    outcome: Outcome,
    executor: Kysely<CloudDatabase> = database
  ): Promise<boolean> {
    const attemptCount = candidate.attemptCount + 1
    const settled = await executor
      .updateTable('webhookDelivery')
      .set({
        ...outcome,
        attemptCount,
        nextAttemptAt:
          outcome.status === 'pending'
            ? new Date(at.getTime() + backoffDelay(attemptCount - 1, WEBHOOK_RETRY))
            : at,
        deliveredAt: outcome.status === 'delivered' ? at : null,
        claimId: null,
        claimedAt: null,
        updatedAt: at
      })
      .where('id', '=', candidate.id)
      .where('claimId', '=', claimId)
      .executeTakeFirst()
    return settled.numUpdatedRows > 0n
  }

  /**
   * Pauses an endpoint still at the address that answered, fails what still waits for it, and
   * tells its admins, all at once, with `before` recording the answer that asked for it, which
   * answers false to leave the endpoint alone, as this then does. An
   * endpoint moved to another address since is left alone: the old address spoke for itself.
   */
  async function pause(
    { workspaceId }: Claimed,
    endpoint: Admitted,
    reason: WebhookPause['reason'],
    at: Date,
    before?: (transaction: Transaction<CloudDatabase>) => Promise<boolean>
  ): Promise<boolean> {
    const { id: endpointId, url } = endpoint
    return database.transaction().execute(async (transaction) => {
      // The endpoint before its deliveries, as turning it off locks them, so neither blocks the
      // other for good.
      await transaction
        .selectFrom('webhookEndpoint')
        .select('id')
        .where('id', '=', endpointId)
        .forUpdate()
        .execute()
      if (before && !(await before(transaction))) return false
      const paused = await transaction
        .updateTable('webhookEndpoint')
        .set({ paused: reason, updatedAt: at })
        .where('id', '=', endpointId)
        .where('url', '=', url)
        .where('paused', 'is', null)
        .executeTakeFirst()
      if (paused.numUpdatedRows === 0n) return true
      await failWaiting(transaction, endpointId, at)
      await options.onPaused?.({ endpointId, workspaceId, url, reason }, transaction)
      return true
    })
  }

  /**
   * Notes a failure on the endpoint, as it stands now: the start of a run of failures, which a
   * success since the batch was claimed has reset. Answers when the run started, or null for an
   * endpoint moved since, whose new address has not failed.
   */
  async function failing({ id, url }: Admitted, at: Date): Promise<Date | null> {
    const row = await database
      .updateTable('webhookEndpoint')
      .set((expression) => ({
        failingSince: expression.fn.coalesce('failingSince', expression.val(at))
      }))
      .where('id', '=', id)
      .where('url', '=', url)
      .returning('failingSince')
      .executeTakeFirst()
    return row?.failingSince ?? null
  }

  /**
   * Sends one claimed delivery and records how it went: its status after the attempt, or null
   * when another worker took it over. `clock` times the attempt; each is signed and timed as it
   * is sent, not as its batch was claimed.
   */
  async function deliver(
    candidate: Claimed,
    claimId: string,
    clock: () => Date,
    allowed: (workspaceId: string) => Promise<boolean>
  ): Promise<Outcome['status'] | null> {
    const at = clock()
    if (!(await allowed(candidate.workspaceId))) {
      await settle(candidate, claimId, at, {
        status: 'failed',
        responseStatus: null,
        lastError: 'feature_unavailable'
      })
      return 'failed'
    }
    const admitted = await admit(candidate, claimId, at)
    if (admitted === null) return null
    if (admitted === 'paused') {
      await settle(candidate, claimId, at, {
        status: 'failed',
        responseStatus: null,
        lastError: 'endpoint_paused'
      })
      return 'failed'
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
        { id: candidate.eventId, timestamp: Math.floor(at.getTime() / 1000), body },
        await signingSecrets(options.encryptionSecret, admitted, at)
      )
      responseStatus = (await options.transport.send({ url: admitted.url, headers, body })).status
    } catch (cause) {
      error = cause instanceof WebhookTransportError ? cause.code : 'send_failed'
    }
    const settled = clock()

    if (responseStatus !== null && responseStatus >= 200 && responseStatus < 300) {
      const held = await settle(candidate, claimId, settled, {
        status: 'delivered',
        responseStatus,
        lastError: null
      })
      if (!held) return null
      await database
        .updateTable('webhookEndpoint')
        .set({ failingSince: null })
        .where('id', '=', admitted.id)
        .where('url', '=', admitted.url)
        .where('failingSince', 'is not', null)
        .execute()
      return 'delivered'
    }

    // 410 Gone asks for no more deliveries. The answer settles with the pause, so a worker
    // stopped between them leaves a row to send again, never a forgotten request to stop.
    if (responseStatus === 410) {
      const gone: Outcome = { status: 'failed', responseStatus, lastError: 'gone' }
      const held = await pause(candidate, admitted, 'gone', settled, (transaction) =>
        settle(candidate, claimId, settled, gone, transaction)
      )
      return held ? 'failed' : null
    }

    // An address this runtime can never send to fails at once; anything else may recover.
    const exhausted = candidate.attemptCount + 1 >= WEBHOOK_MAXIMUM_ATTEMPTS
    const status = exhausted || error === 'invalid_address' ? 'failed' : 'pending'
    const held = await settle(candidate, claimId, settled, {
      status,
      responseStatus,
      lastError: error ?? `http_${responseStatus}`
    })
    if (!held) return null
    const since = await failing(admitted, settled)
    if (since && settled.getTime() - since.getTime() >= WEBHOOK_FAILING_PAUSE_MS) {
      await pause(candidate, admitted, 'failing', settled)
    }
    return status
  }

  return {
    /**
     * Sends a batch of what is due, each signed with its endpoint's secrets. One delivery that
     * fails to record does not hold up the rest of the batch; the first such failure is thrown
     * once the batch is done, and its row is reclaimed after its lease.
     */
    async deliverPending(deliveryOptions: WebhookDeliveryOptions): Promise<WebhookDeliveryResult> {
      const now = deliveryOptions.now ?? new Date()
      // A fixed `now`, as tests give, times every attempt; otherwise each takes the time it runs.
      const clock = () => deliveryOptions.now ?? new Date()
      const claimId = crypto.randomUUID()
      const claimed = await claim(deliveryOptions, now, claimId)
      const result: WebhookDeliveryResult = {
        claimed: claimed.length,
        delivered: 0,
        retrying: 0,
        failed: 0
      }
      const errors: unknown[] = []
      const plans = new Map<string, Promise<boolean>>()
      const allowed = (workspaceId: string) => {
        const { webhooksAllowed } = options
        if (!webhooksAllowed) return Promise.resolve(true)
        let plan = plans.get(workspaceId)
        if (!plan) {
          plan = webhooksAllowed(workspaceId)
          plans.set(workspaceId, plan)
        }
        return plan
      }
      for (const candidate of claimed) {
        try {
          const status = await deliver(candidate, claimId, clock, allowed)
          if (status === 'delivered') result.delivered++
          else if (status === 'pending') result.retrying++
          else if (status === 'failed') result.failed++
        } catch (error) {
          errors.push(error)
        }
      }
      if (errors.length > 0) throw errors[0]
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
