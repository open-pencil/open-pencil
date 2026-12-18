import type { SubscribableWebhookEvent, WebhookEventType } from '#cloud/contract'
import type { ColumnType, Generated } from 'kysely'

import type { TimestampColumn } from './tables'

export type WebhookDeliveryStatus = 'pending' | 'sending' | 'delivered' | 'failed'
export type WebhookPauseReason = 'disabled' | 'failing' | 'gone'

export interface WebhookEndpointTable {
  id: string
  workspaceId: string
  url: string
  description: Generated<string>
  /** The event types it subscribes to, written as JSON text. */
  events: ColumnType<SubscribableWebhookEvent[], string, string>
  includeCommentText: Generated<boolean>
  secretEncrypted: string
  previousSecretEncrypted: string | null
  previousSecretExpiresAt: TimestampColumn | null
  paused: WebhookPauseReason | null
  failingSince: TimestampColumn | null
  createdBy: string
  createdAt: TimestampColumn
  updatedAt: TimestampColumn
}

export interface WebhookDeliveryTable {
  id: string
  endpointId: string
  eventId: string
  type: WebhookEventType
  coalesceKey: string | null
  payloadEncrypted: string
  status: Generated<WebhookDeliveryStatus>
  attemptCount: Generated<number>
  nextAttemptAt: TimestampColumn
  claimId: string | null
  claimedAt: TimestampColumn | null
  responseStatus: number | null
  lastError: string | null
  createdAt: TimestampColumn
  updatedAt: TimestampColumn
  deliveredAt: TimestampColumn | null
}
