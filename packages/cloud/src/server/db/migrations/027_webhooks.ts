import { sql, type Kysely } from 'kysely'

import { COMMENT_EMAIL_KINDS } from './016_comment_notifications'
import { addChecks, addIndexes, dropTables, now, replaceChecks, required } from './schema'

/** The email kinds once a workspace's admins can hear that a webhook was paused. */
export const WEBHOOK_EMAIL_KINDS = [...COMMENT_EMAIL_KINDS, 'enrollment-invited', 'webhook-paused']

const TABLES = ['webhook_endpoint', 'webhook_delivery']

/**
 * Outbound webhooks: the URLs a workspace's admins name, and an outbox of what to send each, which
 * a worker drains as it does email. A revision keeps the statuses its save reported, which the
 * next one is compared with to tell which statuses changed.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('webhook_endpoint')
    .addColumn('id', 'uuid', (column) => column.primaryKey())
    .addColumn('workspace_id', 'uuid', (column) =>
      column.notNull().references('workspace.id').onDelete('cascade')
    )
    .addColumn('url', 'text', required)
    .addColumn('description', 'text', (column) => column.notNull().defaultTo(''))
    .addColumn('events', 'jsonb', required)
    .addColumn('include_comment_text', 'boolean', (column) => column.notNull().defaultTo(false))
    // Encrypted, since signing needs the secrets themselves: the endpoint's own, and as JSON those
    // rotations replaced, each of which signs a day longer.
    .addColumn('secret_encrypted', 'text', required)
    .addColumn('previous_secrets_encrypted', 'text')
    .addColumn('paused', 'text')
    .addColumn('failing_since', 'timestamptz')
    .addColumn('created_by', 'text', required)
    .addColumn('created_at', 'timestamptz', now)
    .addColumn('updated_at', 'timestamptz', now)
    .execute()
  await database.schema
    .createTable('webhook_delivery')
    .addColumn('id', 'uuid', (column) => column.primaryKey())
    .addColumn('endpoint_id', 'uuid', (column) =>
      column.notNull().references('webhook_endpoint.id').onDelete('cascade')
    )
    .addColumn('event_id', 'uuid', required)
    .addColumn('type', 'text', required)
    // Deliveries with the same key wait as one while pending, such as a document's changes.
    .addColumn('coalesce_key', 'text')
    .addColumn('payload_encrypted', 'text', required)
    .addColumn('status', 'text', (column) => column.notNull().defaultTo('pending'))
    // What the attempts so far got, and when the next is due.
    .addColumn('attempt_count', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('response_status', 'integer')
    .addColumn('last_error', 'text')
    .addColumn('next_attempt_at', 'timestamptz', now)
    // The worker sending it now, which a stale claim gives up after its lease.
    .addColumn('claim_id', 'uuid')
    .addColumn('claimed_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', now)
    .addColumn('updated_at', 'timestamptz', now)
    .addColumn('delivered_at', 'timestamptz')
    .execute()
  await addChecks(database, [
    ['webhook_endpoint', 'paused', ['disabled', 'failing', 'gone']],
    ['webhook_delivery', 'status', ['pending', 'sending', 'delivered', 'failed']]
  ])
  await addIndexes(database, [
    ['webhook_endpoint', ['workspace_id']],
    ['webhook_delivery', ['status', 'next_attempt_at']],
    ['webhook_delivery', ['endpoint_id', 'created_at desc']]
  ])
  await database.schema
    .createIndex('webhook_delivery_endpoint_id_coalesce_key_key')
    .on('webhook_delivery')
    .columns(['endpoint_id', 'coalesce_key'])
    .unique()
    .where(sql.ref('status'), '=', 'pending')
    .execute()
  await database.schema.alterTable('document_revision').addColumn('statuses', 'jsonb').execute()
  await replaceChecks(database, 'widen', [['transactional_email', 'kind', WEBHOOK_EMAIL_KINDS]])
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await replaceChecks(database, 'narrow', [
    ['transactional_email', 'kind', [...COMMENT_EMAIL_KINDS, 'enrollment-invited']]
  ])
  await database.schema.alterTable('document_revision').dropColumn('statuses').execute()
  await dropTables(database, TABLES)
}
