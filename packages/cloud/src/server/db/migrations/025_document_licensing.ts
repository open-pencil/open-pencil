import type { Kysely } from 'kysely'

/**
 * The license a document is shared under, as an SPDX expression, and the works it is made from,
 * which the community gallery's pages credit: none for every document until someone sets them.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('document')
    .addColumn('license', 'text')
    .addColumn('credits', 'jsonb')
    .execute()
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.alterTable('document').dropColumn('credits').dropColumn('license').execute()
}
