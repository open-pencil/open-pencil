import type { EmailLocale, TransactionalEmailKind } from '#cloud/email'
import type { Generated } from 'kysely'

import type { TimestampColumn } from './tables'

export type TransactionalEmailStatus = 'pending' | 'sending' | 'accepted' | 'failed' | 'suppressed'

/**
 * Kinds that rows may still hold although nothing sends them now: the beta's invitation letter,
 * which approved the official deployment's waitlist. Delivered ones stay in the outbox as history.
 */
export const RETIRED_TRANSACTIONAL_EMAIL_KINDS = ['enrollment-invited'] as const
export type RetiredTransactionalEmailKind = (typeof RETIRED_TRANSACTIONAL_EMAIL_KINDS)[number]

/** Whether a stored email is one Cloud still sends, rather than a retired kind kept as history. */
export function isSendableEmailKind(
  kind: TransactionalEmailKind | RetiredTransactionalEmailKind
): kind is TransactionalEmailKind {
  return !(RETIRED_TRANSACTIONAL_EMAIL_KINDS as readonly string[]).includes(kind)
}

export interface TransactionalEmailTable {
  id: string
  idempotencyKey: string
  kind: TransactionalEmailKind | RetiredTransactionalEmailKind
  recipientEmailNormalized: string
  payloadEncrypted: string | null
  /** The language the email is written in. */
  locale: Generated<EmailLocale>
  status: TransactionalEmailStatus
  attemptCount: Generated<number>
  nextAttemptAt: TimestampColumn
  claimId: string | null
  claimedAt: TimestampColumn | null
  transport: string | null
  transportMessageId: string | null
  lastErrorCode: string | null
  createdAt: TimestampColumn
  updatedAt: TimestampColumn
  acceptedAt: TimestampColumn | null
}
