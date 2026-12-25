import {
  cloudCommentURL,
  cloudDocumentURL,
  DOCUMENT_CHANGED_WINDOW_MS,
  type CloudDocumentKind,
  type SubscribableWebhookEvent,
  type WebhookActor,
  type WebhookEvent,
  type WebhookEventData,
  type WebhookEventType,
  webhookEventSchema
} from '#cloud/contract'
import { userIdText, type CloudDatabase } from '#cloud/server/db'
import type { Kysely } from 'kysely'
import * as v from 'valibot'

import { encryptWebhookValue } from './crypto'

/** Who did it, as a domain knows: an account, and the app it acted through, if any. */
export type WebhookActorInput = { userId: string; name?: string; clientId?: string } | null

export interface WebhookEventInput<Type extends WebhookEventType> {
  workspaceId: string
  type: Type
  actor: WebhookActorInput
  data: WebhookEventData<Type>
}

export interface WebhookRecorder {
  /**
   * Queues `event` for every endpoint of its workspace that subscribes to it, in `executor`, which
   * should be the transaction that made the change, so a change that rolls back sends nothing.
   */
  record<Type extends SubscribableWebhookEvent>(
    executor: Kysely<CloudDatabase>,
    event: WebhookEventInput<Type>
  ): Promise<void>
  /** A document as events name it, with the address people open it at. */
  document(document: { id: string; name: string; kind: CloudDocumentKind }): {
    id: string
    name: string
    kind: CloudDocumentKind
    url: string
  }
  /** Where people open a comment thread. */
  commentLink(documentId: string, threadId: string): string
}

export interface WebhookRecorderOptions {
  /** The server's secret, which the bodies waiting in the outbox are encrypted with. */
  encryptionSecret: string
  /** Where people open this server's documents. */
  publicURL: string
  /** Told when a delivery is queued, so a runtime may send it once the request finishes. */
  onQueued?: () => void
  now?: () => Date
}

/** Nothing listens: for servers and tests that send no webhooks. */
export const noWebhooks: WebhookRecorder = {
  record: async () => undefined,
  document: (document) => ({ ...document, url: '' }),
  commentLink: () => ''
}

async function resolveActor(
  executor: Kysely<CloudDatabase>,
  actor: WebhookActorInput
): Promise<WebhookActor> {
  if (!actor) return null
  const name =
    actor.name ??
    (
      await executor
        .selectFrom('user')
        .select('user.name')
        .where(userIdText, '=', actor.userId)
        .executeTakeFirst()
    )?.name ??
    ''
  const person = { id: actor.userId, name }
  if (!actor.clientId) return { kind: 'person', ...person }
  const client = await executor
    .selectFrom('oauthClient')
    .select('name')
    .where('clientId', '=', actor.clientId)
    .executeTakeFirst()
  return { kind: 'app', clientId: actor.clientId, name: client?.name ?? '', person }
}

/** `event` without a comment's whole text, for an endpoint that asked only for its start. */
function withoutCommentText(event: WebhookEvent): WebhookEvent {
  if (!('comment' in event.data)) return event
  const { body: _body, ...comment } = event.data.comment
  return v.parse(webhookEventSchema, { ...event, data: { ...event.data, comment } })
}

export function createWebhookRecorder(options: WebhookRecorderOptions): WebhookRecorder {
  const now = options.now ?? (() => new Date())

  return {
    document: (document) => ({
      ...document,
      url: cloudDocumentURL(options.publicURL, document.id)
    }),
    commentLink: (documentId, threadId) => cloudCommentURL(options.publicURL, documentId, threadId),

    async record(executor, input) {
      const endpoints = (
        await executor
          .selectFrom('webhookEndpoint')
          .select(['id', 'events', 'includeCommentText'])
          .where('workspaceId', '=', input.workspaceId)
          .where('paused', 'is', null)
          // Holds the endpoints until the change commits, so one deleted meanwhile waits rather
          // than failing the change its deliveries are recorded with, and one paused or turned
          // off meanwhile finds these deliveries and fails them.
          .forShare()
          .execute()
      ).filter((endpoint) => endpoint.events.includes(input.type))
      if (endpoints.length === 0) return

      const workspace = await executor
        .selectFrom('workspace')
        .select(['id', 'name'])
        .where('id', '=', input.workspaceId)
        .executeTakeFirstOrThrow()
      const at = now()
      // Parsed, so what leaves the server is what the contract promises receivers.
      const event = v.parse(webhookEventSchema, {
        id: crypto.randomUUID(),
        type: input.type,
        timestamp: at.toISOString(),
        workspace,
        actor: await resolveActor(executor, input.actor),
        data: input.data
      })
      const coalesce = documentChangeKey(event)

      for (const endpoint of endpoints) {
        const body = JSON.stringify(endpoint.includeCommentText ? event : withoutCommentText(event))
        const payloadEncrypted = await encryptWebhookValue(
          options.encryptionSecret,
          endpoint.id,
          'payload',
          body
        )
        const row = {
          id: crypto.randomUUID(),
          endpointId: endpoint.id,
          eventId: event.id,
          type: event.type,
          payloadEncrypted,
          nextAttemptAt: at,
          createdAt: at,
          updatedAt: at
        }
        if (!coalesce) {
          await executor.insertInto('webhookDelivery').values(row).execute()
          continue
        }
        // A window that ran out keeps its event, which goes out as it is; this change opens the
        // next window rather than replacing what is due.
        await executor
          .updateTable('webhookDelivery')
          .set({ coalesceKey: null })
          .where('endpointId', '=', endpoint.id)
          .where('coalesceKey', '=', coalesce)
          .where('status', '=', 'pending')
          .where('nextAttemptAt', '<=', at)
          .execute()
        // The first change of a burst waits out the window; later ones only replace what it
        // says, so the receiver hears once, about the latest revision.
        await executor
          .insertInto('webhookDelivery')
          .values({
            ...row,
            coalesceKey: coalesce,
            nextAttemptAt: new Date(at.getTime() + DOCUMENT_CHANGED_WINDOW_MS)
          })
          .onConflict((conflict) =>
            conflict
              .columns(['endpointId', 'coalesceKey'])
              .where('status', '=', 'pending')
              .doUpdateSet({ eventId: event.id, payloadEncrypted, updatedAt: at })
          )
          .execute()
      }
      options.onQueued?.()
    }
  }
}

/** The key that makes a document's changes wait as one delivery; none for other events. */
function documentChangeKey(event: WebhookEvent): string | null {
  return event.type === 'document.changed' ? `document.changed:${event.data.document.id}` : null
}
