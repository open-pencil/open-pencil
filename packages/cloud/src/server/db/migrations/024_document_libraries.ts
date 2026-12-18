import { sql, type Kysely } from 'kysely'

import { replaceChecks } from './schema'

const UPLOAD_KINDS = ['revision', 'image']

/**
 * A document published as a library: each version it was published at holds the library's file,
 * which the editor builds from it, with what its workspace lists of it. Uploads gain the kind
 * that sends that file, which the previous release never writes.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .alterTable('document_version')
    .addColumn('library_id', 'text')
    .addColumn('library_revision_id', 'text')
    .addColumn('library_name', 'text')
    .addColumn('library_asset_count', 'integer')
    .addColumn('library_published_at', 'timestamptz')
    .addColumn('library_object_id', 'uuid', (column) =>
      column.references('storage_object.id').onDelete('restrict')
    )
    .execute()
  await database.schema
    .createIndex('document_version_library_id_idx')
    .on('document_version')
    .columns(['library_id', 'library_published_at desc'])
    .where(sql.ref('library_id'), 'is not', null)
    .execute()
  await replaceChecks(database, 'widen', [['upload', 'kind', [...UPLOAD_KINDS, 'library']]])
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await replaceChecks(database, 'narrow', [['upload', 'kind', UPLOAD_KINDS]])
  await database.schema.dropIndex('document_version_library_id_idx').execute()
  await database.schema
    .alterTable('document_version')
    .dropColumn('library_object_id')
    .dropColumn('library_published_at')
    .dropColumn('library_asset_count')
    .dropColumn('library_name')
    .dropColumn('library_revision_id')
    .dropColumn('library_id')
    .execute()
}
