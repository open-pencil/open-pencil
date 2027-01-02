import type { Kysely } from 'kysely'

/**
 * A comment thread can mark a rectangular region as well as a point, so a review note can say
 * which part of a screen it means. The columns are nullable: existing point comments keep nulls.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('comment_thread')
    .addColumn('region_x', 'double precision')
    .addColumn('region_y', 'double precision')
    .addColumn('region_width', 'double precision')
    .addColumn('region_height', 'double precision')
    .execute()
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('comment_thread')
    .dropColumn('region_x')
    .dropColumn('region_y')
    .dropColumn('region_width')
    .dropColumn('region_height')
    .execute()
}
