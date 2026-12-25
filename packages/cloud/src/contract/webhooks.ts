import * as v from 'valibot'

import { documentKindSchema } from './documents'
import { workspaceRoleSchema } from './workspaces'

/**
 * Outbound webhooks: a workspace's admins name URLs that hear about what happens in it. Each
 * delivery is signed as Standard Webhooks describe (https://www.standardwebhooks.com): the
 * `webhook-id`, `webhook-timestamp`, and `webhook-signature` headers, where the signature is
 * `v1,` and the Base64 HMAC-SHA256 of `<id>.<timestamp>.<body>` under the secret after `whsec_`.
 */

/** Where a webhook's secret starts, as Standard Webhooks spells it. */
export const WEBHOOK_SECRET_PREFIX = 'whsec_'

/** What a workspace's webhooks may hear about; `webhook.ping` comes only from Send test. */
export const WEBHOOK_EVENT_TYPES = [
  'document.created',
  'document.renamed',
  'document.trashed',
  'document.restored',
  'document.deleted',
  'document.changed',
  'version.created',
  'status.changed',
  'comment.created',
  'comment.resolved',
  'comment.reopened',
  'member.added',
  'member.removed',
  'member.role_changed',
  'invitation.created',
  'webhook.ping'
] as const
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number]

/** The events an endpoint may subscribe to: every one but the test ping, which every endpoint gets. */
export const SUBSCRIBABLE_WEBHOOK_EVENTS = WEBHOOK_EVENT_TYPES.filter(
  (type): type is Exclude<WebhookEventType, 'webhook.ping'> => type !== 'webhook.ping'
)
export type SubscribableWebhookEvent = (typeof SUBSCRIBABLE_WEBHOOK_EVENTS)[number]

/**
 * How long after the first save in a burst of edits `document.changed` is sent; later saves in
 * the window only move it to their revision.
 */
export const DOCUMENT_CHANGED_WINDOW_MS = 5 * 60 * 1000

/** The most endpoints one workspace keeps. */
export const MAX_WEBHOOK_ENDPOINTS = 10

const idSchema = v.pipe(v.string(), v.minLength(1))
const timestampSchema = v.pipe(v.string(), v.isoTimestamp())
const webURLSchema = v.pipe(v.string(), v.url(), v.regex(/^https?:\/\//i))

/** Who did it: a person, an app acting for one, or the server itself, such as a cleanup. */
export const webhookActorSchema = v.nullable(
  v.variant('kind', [
    v.object({ kind: v.literal('person'), id: idSchema, name: v.string() }),
    v.object({
      kind: v.literal('app'),
      clientId: idSchema,
      name: v.string(),
      person: v.object({ id: idSchema, name: v.string() })
    })
  ])
)
export type WebhookActor = v.InferOutput<typeof webhookActorSchema>

/** A document as an event names it, with the address people open it at. */
const webhookDocumentSchema = v.object({
  id: idSchema,
  name: v.string(),
  kind: documentKindSchema,
  url: webURLSchema
})

const webhookCommentSchema = v.object({
  id: idSchema,
  /** The comment that starts the thread: this one's own ID when it starts one. */
  threadId: idSchema,
  /** Who wrote it; `id` is null for a comment brought in from a file, by its name alone. */
  author: v.object({ id: v.nullable(idSchema), name: v.string() }),
  /** The start of what it says, as plain text on one line, as comment emails show it. */
  excerpt: v.string(),
  /** Its whole Markdown text, for endpoints that asked for it; absent otherwise. */
  body: v.optional(v.string()),
  url: webURLSchema
})

const webhookStatusSchema = v.nullable(v.object({ id: idSchema, name: v.string() }))

const documentDataSchema = v.object({ document: webhookDocumentSchema })

/** What each event says, by its type. */
const eventDataSchemas = {
  'document.created': documentDataSchema,
  'document.renamed': v.object({ document: webhookDocumentSchema, previousName: v.string() }),
  'document.trashed': documentDataSchema,
  'document.restored': documentDataSchema,
  'document.deleted': v.object({ document: v.omit(webhookDocumentSchema, ['url']) }),
  'document.changed': v.object({
    document: webhookDocumentSchema,
    /** The latest revision of the burst of edits this event stands for. */
    revision: v.object({ id: idSchema, savedAt: timestampSchema })
  }),
  'version.created': v.object({
    document: webhookDocumentSchema,
    version: v.object({ id: idSchema, title: v.string(), description: v.string() })
  }),
  'status.changed': v.object({
    document: webhookDocumentSchema,
    revision: v.object({ id: idSchema }),
    /** The layers whose status the save changed. */
    layers: v.array(
      v.object({
        id: idSchema,
        name: v.string(),
        status: webhookStatusSchema,
        previousStatus: webhookStatusSchema
      })
    )
  }),
  'comment.created': v.object({ document: webhookDocumentSchema, comment: webhookCommentSchema }),
  'comment.resolved': v.object({ document: webhookDocumentSchema, comment: webhookCommentSchema }),
  'comment.reopened': v.object({ document: webhookDocumentSchema, comment: webhookCommentSchema }),
  'member.added': v.object({
    member: v.object({ id: idSchema, name: v.string(), role: workspaceRoleSchema })
  }),
  'member.removed': v.object({ member: v.object({ id: idSchema, name: v.string() }) }),
  'member.role_changed': v.object({
    member: v.object({ id: idSchema, name: v.string(), role: workspaceRoleSchema }),
    previousRole: workspaceRoleSchema
  }),
  'invitation.created': v.object({
    invitation: v.object({ id: idSchema, email: v.string(), role: workspaceRoleSchema })
  }),
  'webhook.ping': v.object({ endpoint: v.object({ id: idSchema }) })
} satisfies Record<WebhookEventType, v.GenericSchema>

export type WebhookEventData<Type extends WebhookEventType> = v.InferOutput<
  (typeof eventDataSchemas)[Type]
>

const envelopeEntries = {
  /** The event's ID, the same as the `webhook-id` header and the same on every retry. */
  id: idSchema,
  /** When it happened; `webhook-timestamp` says when this attempt was sent. */
  timestamp: timestampSchema,
  workspace: v.object({ id: idSchema, name: v.string() }),
  actor: webhookActorSchema
}

function eventSchema<Type extends WebhookEventType>(type: Type) {
  return v.object({ ...envelopeEntries, type: v.literal(type), data: eventDataSchemas[type] })
}

/** The JSON body of a delivery, typed by `type`, which receivers may validate with. */
export const webhookEventSchema = v.variant('type', [
  eventSchema('document.created'),
  eventSchema('document.renamed'),
  eventSchema('document.trashed'),
  eventSchema('document.restored'),
  eventSchema('document.deleted'),
  eventSchema('document.changed'),
  eventSchema('version.created'),
  eventSchema('status.changed'),
  eventSchema('comment.created'),
  eventSchema('comment.resolved'),
  eventSchema('comment.reopened'),
  eventSchema('member.added'),
  eventSchema('member.removed'),
  eventSchema('member.role_changed'),
  eventSchema('invitation.created'),
  eventSchema('webhook.ping')
])
export type WebhookEvent = v.InferOutput<typeof webhookEventSchema>

/** Why the server stopped delivering to an endpoint by itself; `null` while it delivers. */
export const webhookPauseReasonSchema = v.nullable(
  v.picklist([
    /** Its admins turned it off. */
    'disabled',
    /** It kept failing for days. */
    'failing',
    /** It answered 410 Gone, which asks for no more deliveries. */
    'gone'
  ])
)

export const webhookEndpointSchema = v.object({
  id: idSchema,
  url: webURLSchema,
  description: v.string(),
  events: v.array(v.picklist(SUBSCRIBABLE_WEBHOOK_EVENTS)),
  /** Whether comment events carry the whole comment, not only its start. */
  includeCommentText: v.boolean(),
  /** Why it receives nothing now; `null` while it does. */
  paused: webhookPauseReasonSchema,
  /** When deliveries started failing without a success since; `null` while they succeed. */
  failingSince: v.nullable(timestampSchema),
  createdAt: timestampSchema
})
export type WebhookEndpoint = v.InferOutput<typeof webhookEndpointSchema>

export const webhookEndpointListSchema = v.object({ endpoints: v.array(webhookEndpointSchema) })

/**
 * An endpoint's address. The server takes HTTPS only, unless its operator allows private addresses,
 * which may also take `http:`; it checks that, not the contract.
 */
const endpointURLSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(2048),
  v.url(),
  v.regex(/^https?:\/\//i)
)
const descriptionSchema = v.pipe(v.string(), v.trim(), v.maxLength(200))
const eventsSchema = v.pipe(
  v.array(v.picklist(SUBSCRIBABLE_WEBHOOK_EVENTS)),
  v.minLength(1),
  v.transform((events) => [...new Set(events)])
)

export const createWebhookEndpointSchema = v.object({
  url: endpointURLSchema,
  description: v.optional(descriptionSchema, ''),
  events: eventsSchema,
  includeCommentText: v.optional(v.boolean(), false)
})
export type CreateWebhookEndpointInput = v.InferOutput<typeof createWebhookEndpointSchema>

export const updateWebhookEndpointSchema = v.object({
  url: v.optional(endpointURLSchema),
  description: v.optional(descriptionSchema),
  events: v.optional(eventsSchema),
  includeCommentText: v.optional(v.boolean()),
  /** Turns it on, which also resumes one the server paused, or off. */
  enabled: v.optional(v.boolean())
})
export type UpdateWebhookEndpointInput = v.InferOutput<typeof updateWebhookEndpointSchema>

/** An endpoint with its signing secret, which only creating it or rotating its secret shows. */
export const webhookEndpointSecretSchema = v.object({
  endpoint: webhookEndpointSchema,
  secret: v.pipe(v.string(), v.startsWith(WEBHOOK_SECRET_PREFIX))
})
export type WebhookEndpointSecret = v.InferOutput<typeof webhookEndpointSecretSchema>

export const webhookDeliveryStatusSchema = v.picklist(['pending', 'delivered', 'failed'])

/** One event sent, or still to be sent, to one endpoint. */
export const webhookDeliverySchema = v.object({
  id: idSchema,
  eventId: idSchema,
  type: v.picklist(WEBHOOK_EVENT_TYPES),
  status: webhookDeliveryStatusSchema,
  attempts: v.pipe(v.number(), v.integer(), v.minValue(0)),
  /** The HTTP status of the last attempt; `null` when it got no answer. */
  responseStatus: v.nullable(v.number()),
  /** Why the last attempt failed, such as `timeout` or `private_address`; `null` when it did not. */
  error: v.nullable(v.string()),
  createdAt: timestampSchema,
  deliveredAt: v.nullable(timestampSchema),
  nextAttemptAt: v.nullable(timestampSchema)
})
export type WebhookDelivery = v.InferOutput<typeof webhookDeliverySchema>

export const webhookDeliveryListSchema = v.object({ deliveries: v.array(webhookDeliverySchema) })
