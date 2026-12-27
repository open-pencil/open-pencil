import type { Kysely } from 'kysely'

/**
 * The newest format an editor that may edit a document's room recorded it in, which tickets for
 * builds that record it in an older one only let view: 0 for every room until such an editor
 * joins it.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('document')
    .addColumn('collaboration_format', 'integer', (column) => column.notNull().defaultTo(0))
    .execute()
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.alterTable('document').dropColumn('collaboration_format').execute()
}
