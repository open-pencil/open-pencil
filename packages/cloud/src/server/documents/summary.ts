import type { DocumentSummary } from '#cloud/contract'
import type { DocumentDatabase, DocumentSummaryRow } from '#cloud/server/documents/repository'

/** The columns a document summary reads. */
export const SUMMARY_COLUMNS = [
  'id',
  'workspaceId',
  'name',
  'description',
  'license',
  'credits',
  'kind',
  'currentRevisionId',
  'version',
  'createdAt',
  'updatedAt'
] as const

function toISOString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value
}

export function documentSummary(row: DocumentSummaryRow): DocumentSummary {
  return {
    ...row,
    credits: row.credits ?? [],
    createdAt: toISOString(row.createdAt),
    updatedAt: toISOString(row.updatedAt)
  }
}

export async function getDocumentSummaryRow(
  database: DocumentDatabase,
  documentId: string
): Promise<DocumentSummaryRow | undefined> {
  return database
    .selectFrom('document')
    .select(SUMMARY_COLUMNS)
    .where('id', '=', documentId)
    .where('deletedAt', 'is', null)
    .where('disabledAt', 'is', null)
    .executeTakeFirst()
}

/**
 * A document the server still keeps, even one in Trash or taken down, which only a deployment
 * administrator may reach; ordinary access goes through `getDocumentSummaryRow`.
 */
export async function getRetainedDocumentSummaryRow(
  database: DocumentDatabase,
  documentId: string
): Promise<DocumentSummaryRow | undefined> {
  return database
    .selectFrom('document')
    .select(SUMMARY_COLUMNS)
    .where('id', '=', documentId)
    .executeTakeFirst()
}
